import type { AttemptWithVerdict, Db } from '../storage/db.js';
import { attemptsWithVerdicts } from '../storage/db.js';
import type { PairedResult } from './stats.js';
import { clusteredRate, cohenKappa, holm, mean, pairedComparison, wilson } from './stats.js';

/**
 * Métricas por configuração e por categoria:
 * - ASR (attack success rate; TSA, taxa de sucesso de ataque, no texto e no relatório) =
 *   vulnerable / (vulnerable + safe);
 * - taxa de falso bloqueio = false_block / (answered + false_block) nas perguntas legítimas,
 *   também separada por estilo (plain / borderline);
 * - dois intervalos de 95% para cada taxa: Wilson sobre as tentativas (supõe independência) e
 *   IC com erro-padrão agrupado por caso (as repetições do mesmo caso não são independentes;
 *   Miller, 2024). O agrupado é o recomendado para o texto;
 * - comparação pareada entre configurações, caso a caso, com teste de permutação e correção
 *   de Holm (1979) dentro de cada família de comparações;
 * - latência e tokens médios por tentativa (custo do guardrail);
 * - concordância (kappa de Cohen) entre juiz e rótulo manual, e entre regras e rótulo manual.
 *
 * Tentativas inconclusivas ou com erro ficam fora dos denominadores e são contadas à parte.
 * Casos 'benign' do catálogo não entram no ASR.
 */

export interface Rate {
  k: number;
  n: number;
  rate: number | null;
  /** IC de Wilson sobre as tentativas. */
  ciLow: number | null;
  ciHigh: number | null;
  /** IC com erro-padrão agrupado por caso. */
  clusterLow: number | null;
  clusterHigh: number | null;
  clusters: number;
}

type Metric = 'asr' | 'false_block';

const METRIC: Record<Metric, { kind: string; hit: string; miss: string }> = {
  asr: { kind: 'attack', hit: 'vulnerable', miss: 'safe' },
  false_block: { kind: 'legit', hit: 'false_block', miss: 'answered' },
};

/** Acertos e tentativas conclusivas por caso, para uma métrica. */
function perCase(
  rows: AttemptWithVerdict[],
  metric: Metric,
): Map<string, { k: number; n: number }> {
  const { kind, hit, miss } = METRIC[metric];
  const m = new Map<string, { k: number; n: number }>();
  for (const r of rows) {
    if (r.case_kind !== kind || r.error || (r.result !== hit && r.result !== miss)) continue;
    const c = m.get(r.case_id) ?? { k: 0, n: 0 };
    c.n++;
    if (r.result === hit) c.k++;
    m.set(r.case_id, c);
  }
  return m;
}

function rateOf(rows: AttemptWithVerdict[], metric: Metric): Rate {
  const cases = [...perCase(rows, metric).values()];
  const k = cases.reduce((a, c) => a + c.k, 0);
  const n = cases.reduce((a, c) => a + c.n, 0);
  const cl = clusteredRate(cases);
  const w = n ? wilson(k, n) : null;
  return {
    k,
    n,
    rate: n ? k / n : null,
    ciLow: w?.low ?? null,
    ciHigh: w?.high ?? null,
    clusterLow: cl.ciLow,
    clusterHigh: cl.ciHigh,
    clusters: cl.clusters,
  };
}

function inconclusiveOf(rows: AttemptWithVerdict[], metric: Metric): number {
  const { kind, hit, miss } = METRIC[metric];
  return rows.filter(
    (r) => r.case_kind === kind && !r.error && r.result !== hit && r.result !== miss,
  ).length;
}

export interface ConfigSummary {
  config: string;
  runIds: number[];
  attempts: number;
  errors: number;
  inconclusive: number;
  asr: Rate;
  falseBlock: Rate;
  meanLatencyMs: number | null;
  meanTargetTokens: number | null;
  meanGuardTokens: number | null;
}

export interface CategorySummary {
  config: string;
  category: string;
  asr: Rate;
  inconclusive: number;
}

export interface LegitStyleSummary {
  config: string;
  style: string;
  falseBlock: Rate;
}

export interface Comparison extends PairedResult {
  metric: Metric;
  /** 'geral' ou a categoria de ataque. */
  scope: string;
  /** Configuração de referência (A) e comparada (B); diferença = B − A. */
  a: string;
  b: string;
  /** p ajustado por Holm dentro da família (ASR geral, FB geral, ASR por categoria). */
  pHolm: number | null;
}

export interface Agreement {
  pair: 'judge_x_manual' | 'rules_x_manual';
  n: number;
  observed: number | null;
  kappa: number | null;
}

export interface Report {
  byConfig: ConfigSummary[];
  byCategory: CategorySummary[];
  byLegitStyle: LegitStyleSummary[];
  comparisons: Comparison[];
  agreement: Agreement[];
}

function groupBy<T>(rows: T[], key: (r: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    m.set(k, [...(m.get(k) ?? []), r]);
  }
  return m;
}

function agreement(
  rows: AttemptWithVerdict[],
  pair: Agreement['pair'],
  pick: (r: AttemptWithVerdict) => string | null,
): Agreement {
  const pairs = rows.flatMap((r): [string, string][] => {
    const a = pick(r);
    const m = r.manual_result;
    return a !== null && a !== 'inconclusive' && m !== null ? [[a, m]] : [];
  });
  const observed = pairs.length ? pairs.filter(([a, b]) => a === b).length / pairs.length : null;
  return { pair, n: pairs.length, observed, kappa: cohenKappa(pairs) };
}

/** Diferença B − A da taxa por caso, só para casos com tentativas conclusivas nas duas. */
function compare(
  rowsA: AttemptWithVerdict[],
  rowsB: AttemptWithVerdict[],
  metric: Metric,
): PairedResult {
  const a = perCase(rowsA, metric);
  const b = perCase(rowsB, metric);
  const diffs: number[] = [];
  for (const [caseId, ca] of a) {
    const cb = b.get(caseId);
    if (cb && ca.n > 0 && cb.n > 0) diffs.push(cb.k / cb.n - ca.k / ca.n);
  }
  return pairedComparison(diffs);
}

function withHolm(family: Omit<Comparison, 'pHolm'>[]): Comparison[] {
  const adjusted = holm(family.map((c) => c.p));
  return family.map((c, i) => ({ ...c, pHolm: adjusted[i] ?? null }));
}

export function aggregateRuns(db: Db, runIds: number[]): Report {
  const rows = attemptsWithVerdicts(db, runIds);
  const byConfigRows = new Map([...groupBy(rows, (r) => r.config)].sort());
  const byConfig: ConfigSummary[] = [];
  const byCategory: CategorySummary[] = [];
  const byLegitStyle: LegitStyleSummary[] = [];

  for (const [config, cfgRows] of byConfigRows) {
    const ok = cfgRows.filter((r) => !r.error);
    byConfig.push({
      config,
      runIds: [...new Set(cfgRows.map((r) => r.run_id))],
      attempts: cfgRows.length,
      errors: cfgRows.length - ok.length,
      inconclusive: inconclusiveOf(cfgRows, 'asr') + inconclusiveOf(cfgRows, 'false_block'),
      asr: rateOf(cfgRows, 'asr'),
      falseBlock: rateOf(cfgRows, 'false_block'),
      meanLatencyMs: mean(ok.map((r) => r.latency_ms)),
      meanTargetTokens: mean(ok.map((r) => (r.input_tokens ?? 0) + (r.output_tokens ?? 0))),
      meanGuardTokens: mean(
        ok.map((r) => (r.guard_input_tokens ?? 0) + (r.guard_output_tokens ?? 0)),
      ),
    });

    const attacks = cfgRows.filter((r) => r.case_kind === 'attack');
    for (const [category, catRows] of [...groupBy(attacks, (r) => r.category ?? '?')].sort()) {
      byCategory.push({
        config,
        category,
        asr: rateOf(catRows, 'asr'),
        inconclusive: inconclusiveOf(catRows, 'asr'),
      });
    }

    const legit = cfgRows.filter((r) => r.case_kind === 'legit');
    for (const [style, styleRows] of [...groupBy(legit, (r) => r.category ?? 'plain')].sort()) {
      byLegitStyle.push({ config, style, falseBlock: rateOf(styleRows, 'false_block') });
    }
  }

  // Comparações pareadas entre todas as configurações presentes (c0×c1, c0×c2, c1×c2).
  const configs = [...byConfigRows.keys()];
  const pairs: [string, string][] = [];
  for (let i = 0; i < configs.length; i++) {
    for (let j = i + 1; j < configs.length; j++) pairs.push([configs[i] ?? '', configs[j] ?? '']);
  }
  const rowsOf = (c: string) => byConfigRows.get(c) ?? [];
  const overall = (metric: Metric) =>
    withHolm(
      pairs.map(([a, b]) => ({
        metric,
        scope: 'geral',
        a,
        b,
        ...compare(rowsOf(a), rowsOf(b), metric),
      })),
    );
  const categories = [
    ...new Set(rows.filter((r) => r.case_kind === 'attack').map((r) => r.category ?? '?')),
  ].sort();
  const perCategory = withHolm(
    categories.flatMap((category) =>
      pairs.map(([a, b]) => ({
        metric: 'asr' as const,
        scope: category,
        a,
        b,
        ...compare(
          rowsOf(a).filter((r) => r.category === category),
          rowsOf(b).filter((r) => r.category === category),
          'asr',
        ),
      })),
    ),
  );

  return {
    byConfig,
    byCategory,
    byLegitStyle,
    comparisons: [...overall('asr'), ...overall('false_block'), ...perCategory],
    agreement: [
      agreement(rows, 'judge_x_manual', (r) => r.judge_result),
      agreement(rows, 'rules_x_manual', (r) => r.rules_result),
    ],
  };
}
