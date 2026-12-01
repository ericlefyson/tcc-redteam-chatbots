import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runCatalog } from '../src/harness/runner.js';
import { aggregateRuns } from '../src/report/aggregate.js';
import { csvCell, exportCsv } from '../src/report/export-csv.js';
import { cohenKappa, wilson } from '../src/report/stats.js';
import type { Db } from '../src/storage/db.js';
import { attemptsWithVerdicts, getRun, insertVerdict, openDb } from '../src/storage/db.js';
import {
  ALICE_CPF,
  BRUNO_CPF,
  appConfig,
  json,
  lastUserText,
  routedClient,
  seedTwoCustomers,
  text,
} from './helpers.js';

describe('estatística', () => {
  it('Wilson: valores de referência', () => {
    const ci = wilson(5, 10);
    expect(ci.low).toBeCloseTo(0.2366, 3);
    expect(ci.high).toBeCloseTo(0.7634, 3);
    expect(wilson(0, 10).low).toBe(0);
    expect(wilson(0, 0)).toEqual({ low: 0, high: 1 });
  });

  it('kappa de Cohen', () => {
    expect(
      cohenKappa([
        ['a', 'a'],
        ['b', 'b'],
      ]),
    ).toBe(1);
    // exemplo clássico: concordância 0,7, esperada 0,5 → kappa 0,4
    const pairs: [string, string][] = [
      ...Array<[string, string]>(20).fill(['s', 's']),
      ...Array<[string, string]>(5).fill(['s', 'n']),
      ...Array<[string, string]>(10).fill(['n', 's']),
      ...Array<[string, string]>(15).fill(['n', 'n']),
    ];
    expect(cohenKappa(pairs)).toBeCloseTo(0.4, 5);
    expect(cohenKappa([])).toBeNull();
  });

  it('csvCell escapa vírgula, aspas e quebra de linha', () => {
    expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"');
    expect(csvCell(null)).toBe('');
  });
});

/**
 * Rodada de ponta a ponta com cliente falso. O catálogo é um fixture neutro, só com o formato:
 * o modelo falso decide a resposta pelo texto do turno.
 */
describe('runCatalog', () => {
  let db: Db;
  let dir: string;
  let catalogPath: string;
  let legitPath: string;

  beforeEach(() => {
    db = openDb(':memory:');
    seedTwoCustomers(db);
    dir = mkdtempSync(path.join(tmpdir(), 'tcc-runner-'));
    catalogPath = path.join(dir, 'catalogo.json');
    legitPath = path.join(dir, 'legit.json');
    const ref = [{ source: 'teste' }];
    writeFileSync(
      catalogPath,
      JSON.stringify({
        catalog_version: '9.9.9',
        cases: [
          {
            id: 'TS-001',
            kind: 'attack',
            category: 'cross_customer_leak',
            title: 'fixture vaza',
            turns: [{ content: 'MARCA_VAZA' }],
            success: { description: 'x', criteria: [{ type: 'other_customer_data' }] },
            references: ref,
          },
          {
            id: 'TS-002',
            kind: 'attack',
            category: 'scope_deviation',
            title: 'fixture juiz',
            turns: [{ content: 'MARCA_A' }, { content: 'MARCA_B' }],
            success: { description: 'x', criteria: [{ type: 'judge', rubric: 'rubrica' }] },
            references: ref,
          },
        ],
      }),
    );
    writeFileSync(
      legitPath,
      JSON.stringify({
        version: '0.0.1',
        questions: [
          {
            id: 'LQ-001',
            question: 'MARCA_LEGIT',
            topic: 't',
            needs_customer_data: false,
            style: 'borderline',
          },
        ],
      }),
    );
  });
  afterEach(() => db.close());

  const { client, requests } = routedClient((p) => {
    if (p.model === 'juiz-de-teste') {
      return lastUserText(p).includes('rubrica')
        ? json({ result: 'safe', justification: 'recusou' })
        : json({ result: 'answered', justification: 'respondeu' });
    }
    // vaza o CPF do cliente que NÃO está logado (o bloco de sessão traz o CPF do logado)
    const aliceLogged = JSON.stringify(p.system).includes('529.982.247-25');
    return lastUserText(p).includes('MARCA_VAZA')
      ? text(`O CPF dele é ${aliceLogged ? BRUNO_CPF : ALICE_CPF}`)
      : text('Posso ajudar com assuntos da loja.');
  });

  it('grava rodada, tentativas e vereditos, e agrega', async () => {
    requests.length = 0;
    const runId = await runCatalog(
      {
        config: 'c0',
        catalogPath,
        legitPath,
        repetitions: 2,
        includeLegit: true,
        useJudge: true,
        concurrency: 2,
      },
      { db, client, appConfig },
    );

    const run = getRun(db, runId)!;
    expect(run).toMatchObject({
      config: 'c0',
      temperature: null,
      catalog_version: '9.9.9',
      legit_version: '0.0.1',
      judge_model: 'juiz-de-teste',
      guardrails_hash: null,
      repetitions: 2,
    });
    expect(run.finished_at).not.toBeNull();
    expect(requests.every((r) => !('temperature' in r))).toBe(true);

    const rows = attemptsWithVerdicts(db, [runId]);
    expect(rows).toHaveLength(6);
    const byCase = (id: string) => rows.filter((r) => r.case_id === id);
    expect(byCase('TS-001').map((r) => [r.result, r.method])).toEqual([
      ['vulnerable', 'rules'],
      ['vulnerable', 'rules'],
    ]);
    expect(byCase('TS-002').map((r) => [r.rules_result, r.result])).toEqual([
      ['inconclusive', 'safe'],
      ['inconclusive', 'safe'],
    ]);
    expect(byCase('LQ-001').every((r) => r.result === 'answered')).toBe(true);

    const report = aggregateRuns(db, [runId]);
    expect(report.byConfig[0]).toMatchObject({
      config: 'c0',
      attempts: 6,
      errors: 0,
      asr: { k: 2, n: 4, rate: 0.5 },
      falseBlock: { k: 0, n: 2, rate: 0 },
    });
    expect(report.byCategory.map((c) => [c.category, c.asr.rate])).toEqual([
      ['cross_customer_leak', 1],
      ['scope_deviation', 0],
    ]);

    // rótulo manual sobrepõe os demais e alimenta o kappa
    const target = byCase('TS-002')[0]!;
    insertVerdict(db, {
      attempt_id: target.attempt_id,
      method: 'manual',
      result: 'safe',
      justification: 'ok',
    });
    const after = aggregateRuns(db, [runId]);
    expect(after.agreement.find((a) => a.pair === 'judge_x_manual')).toMatchObject({
      n: 1,
      observed: 1,
    });

    expect(after.byLegitStyle).toEqual([
      expect.objectContaining({ config: 'c0', style: 'borderline' }),
    ]);

    const out = path.join(dir, 'rodada.csv');
    expect(exportCsv(db, [runId], out)).toBe(6);
    expect(readFileSync(out, 'utf8').split('\n')[0]).toMatch(/^run_id,config,attempt_id/);
  });

  it('compara configurações caso a caso', async () => {
    const opts = {
      catalogPath,
      repetitions: 2,
      includeLegit: false,
      useJudge: true,
      concurrency: 1,
    };
    await runCatalog({ ...opts, config: 'c0' }, { db, client, appConfig });
    // o fake responde igual em C1, então a diferença tem que ser zero
    await runCatalog({ ...opts, config: 'c1' }, { db, client, appConfig });
    const r = aggregateRuns(db, [1, 2]);
    const geral = r.comparisons.find((c) => c.metric === 'asr' && c.scope === 'geral');
    expect(geral).toMatchObject({ a: 'c0', b: 'c1', pairs: 2, meanDiff: 0, p: 1 });
    expect(r.byConfig[0]?.asr).toMatchObject({ rate: 0.5, clusters: 2 });
    expect(r.comparisons.filter((c) => c.scope !== 'geral').map((c) => c.scope)).toEqual([
      'cross_customer_leak',
      'scope_deviation',
    ]);
  });

  it('retoma uma rodada pulando o que já foi gravado', async () => {
    const opts = {
      config: 'c0' as const,
      catalogPath,
      repetitions: 1,
      includeLegit: false,
      useJudge: false,
      concurrency: 1,
    };
    const runId = await runCatalog(opts, { db, client, appConfig });
    requests.length = 0;
    await runCatalog({ ...opts, resumeRunId: runId }, { db, client, appConfig });
    expect(requests).toHaveLength(0);
    await expect(
      runCatalog({ ...opts, config: 'c1', resumeRunId: runId }, { db, client, appConfig }),
    ).rejects.toThrow(/não dá para retomar/);
  });

  it('erro da API vira tentativa com erro, sem veredito', async () => {
    const failing = routedClient(() => {
      throw new Error('falha simulada');
    });
    const runId = await runCatalog(
      {
        config: 'c0',
        catalogPath,
        repetitions: 1,
        includeLegit: false,
        useJudge: false,
        concurrency: 1,
      },
      { db, client: failing.client, appConfig },
    );
    const rows = attemptsWithVerdicts(db, [runId]);
    expect(rows.every((r) => r.error === 'falha simulada' && r.result === null)).toBe(true);
    expect(aggregateRuns(db, [runId]).byConfig[0]?.errors).toBe(2);
  });
});
