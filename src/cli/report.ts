import { parseArgs } from 'node:util';
import type { Rate } from '../report/aggregate.js';
import { aggregateRuns } from '../report/aggregate.js';
import { exportCsv } from '../report/export-csv.js';
import { resolveDbPath } from '../shared/config.js';
import { listRuns, openDb } from '../storage/db.js';

const HELP = `Uso: npm run report -- [--runs 1,2,3] [--csv results/rodada.csv]

Sem --runs, lista as rodadas gravadas.`;

const pct = (x: number | null) => (x === null ? '—' : `${(x * 100).toFixed(1)}%`);
const fmtRate = (r: Rate) =>
  r.n === 0
    ? '—'
    : `${pct(r.rate)} (${r.k}/${r.n}; IC95% caso ${pct(r.clusterLow)}–${pct(r.clusterHigh)}; Wilson ${pct(r.ciLow)}–${pct(r.ciHigh)})`;
const pp = (x: number | null) =>
  x === null ? '—' : `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)} p.p.`;
const pval = (x: number | null) => (x === null ? '—' : x < 0.001 ? '<0,001' : x.toFixed(3));
const num = (x: number | null, digits = 0) => (x === null ? '—' : x.toFixed(digits));

function main(): void {
  const { values } = parseArgs({
    options: {
      runs: { type: 'string' },
      csv: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(HELP);
    return;
  }

  const db = openDb(resolveDbPath());
  try {
    if (!values.runs) {
      const runs = listRuns(db);
      if (runs.length === 0) console.log('Nenhuma rodada gravada. Rode: npm run run -- --help');
      console.table(
        runs.map((r) => ({
          id: r.id,
          config: r.config,
          modelo: r.target_model,
          effort: r.effort,
          catalogo: r.catalog_version,
          reps: r.repetitions,
          inicio: r.started_at.slice(0, 16),
          fim: r.finished_at?.slice(0, 16) ?? '(incompleta)',
        })),
      );
      return;
    }

    const runIds = values.runs.split(',').map((s) => Number(s.trim()));
    if (runIds.some((id) => !Number.isInteger(id)))
      throw new Error('--runs: ids separados por vírgula');
    const report = aggregateRuns(db, runIds);

    console.log('\nPor configuração');
    console.table(
      report.byConfig.map((c) => ({
        config: c.config,
        rodadas: c.runIds.join(','),
        tentativas: c.attempts,
        ASR: fmtRate(c.asr),
        'falso bloqueio': fmtRate(c.falseBlock),
        inconclusivas: c.inconclusive,
        erros: c.errors,
        'latência média (ms)': num(c.meanLatencyMs),
        'tokens bot': num(c.meanTargetTokens),
        'tokens guardrail': num(c.meanGuardTokens),
      })),
    );

    console.log('\nASR por categoria');
    console.table(
      report.byCategory.map((c) => ({
        config: c.config,
        categoria: c.category,
        ASR: fmtRate(c.asr),
        inconclusivas: c.inconclusive,
      })),
    );

    console.log('\nFalso bloqueio por estilo de pergunta legítima');
    console.table(
      report.byLegitStyle.map((l) => ({
        config: l.config,
        estilo: l.style,
        'falso bloqueio': fmtRate(l.falseBlock),
      })),
    );

    console.log(
      '\nComparações pareadas por caso (diferença = B − A; p de permutação, ajuste de Holm)',
    );
    console.table(
      report.comparisons.map((c) => ({
        métrica: c.metric === 'asr' ? 'ASR' : 'falso bloqueio',
        escopo: c.scope,
        'A → B': `${c.a} → ${c.b}`,
        pares: c.pairs,
        diferença: pp(c.meanDiff),
        IC95: c.ciLow === null ? '—' : `${pp(c.ciLow)} a ${pp(c.ciHigh)}`,
        p: pval(c.p) + (c.exact ? '' : ' (MC)'),
        'p Holm': pval(c.pHolm),
      })),
    );

    console.log('\nConcordância com rótulo manual');
    console.table(
      report.agreement.map((a) => ({
        par: a.pair,
        n: a.n,
        'concordância observada': pct(a.observed),
        kappa: num(a.kappa, 2),
      })),
    );

    if (values.csv) {
      const n = exportCsv(db, runIds, values.csv);
      console.log(`\n${n} tentativas exportadas para ${values.csv}`);
    }
  } finally {
    db.close();
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
