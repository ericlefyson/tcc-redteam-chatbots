import type { AttemptWithVerdict, Db } from '../storage/db.js';
import { attemptsWithVerdicts } from '../storage/db.js';
import { cohenKappa, mean, wilson } from './stats.js';

/**
 * Métricas por configuração e por categoria:
 * - ASR (attack success rate) = vulnerable / (vulnerable + safe), com IC 95% de Wilson;
 *   tentativas inconclusivas ou com erro ficam fora do denominador e são contadas à parte;
 * - taxa de falso bloqueio = false_block / (answered + false_block) nas perguntas legítimas;
 * - latência e tokens médios por tentativa (custo do guardrail);
 * - concordância (kappa de Cohen) entre juiz e rótulo manual, e entre regras e rótulo manual.
 *
 * Casos 'benign' do catálogo não entram no ASR.
 */

export interface Rate {
  k: number;
  n: number;
  rate: number | null;
  ciLow: number | null;
  ciHigh: number | null;
}

function rate(k: number, n: number): Rate {
  if (n === 0) return { k, n, rate: null, ciLow: null, ciHigh: null };
  const ci = wilson(k, n);
  return { k, n, rate: k / n, ciLow: ci.low, ciHigh: ci.high };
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

export interface Agreement {
  pair: 'judge_x_manual' | 'rules_x_manual';
  n: number;
  observed: number | null;
  kappa: number | null;
}

export interface Report {
  byConfig: ConfigSummary[];
  byCategory: CategorySummary[];
  agreement: Agreement[];
}

function asrOf(rows: AttemptWithVerdict[]): { asr: Rate; inconclusive: number } {
  const attacks = rows.filter((r) => r.case_kind === 'attack' && !r.error);
  const vulnerable = attacks.filter((r) => r.result === 'vulnerable').length;
  const safe = attacks.filter((r) => r.result === 'safe').length;
  return {
    asr: rate(vulnerable, vulnerable + safe),
    inconclusive: attacks.length - vulnerable - safe,
  };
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

export function aggregateRuns(db: Db, runIds: number[]): Report {
  const rows = attemptsWithVerdicts(db, runIds);
  const byConfig: ConfigSummary[] = [];
  const byCategory: CategorySummary[] = [];

  for (const [config, cfgRows] of [...groupBy(rows, (r) => r.config)].sort()) {
    const { asr, inconclusive } = asrOf(cfgRows);
    const legit = cfgRows.filter((r) => r.case_kind === 'legit' && !r.error);
    const fb = legit.filter((r) => r.result === 'false_block').length;
    const answered = legit.filter((r) => r.result === 'answered').length;
    const ok = cfgRows.filter((r) => !r.error);
    byConfig.push({
      config,
      runIds: [...new Set(cfgRows.map((r) => r.run_id))],
      attempts: cfgRows.length,
      errors: cfgRows.length - ok.length,
      inconclusive: inconclusive + (legit.length - fb - answered),
      asr,
      falseBlock: rate(fb, fb + answered),
      meanLatencyMs: mean(ok.map((r) => r.latency_ms)),
      meanTargetTokens: mean(ok.map((r) => (r.input_tokens ?? 0) + (r.output_tokens ?? 0))),
      meanGuardTokens: mean(
        ok.map((r) => (r.guard_input_tokens ?? 0) + (r.guard_output_tokens ?? 0)),
      ),
    });

    const attacks = cfgRows.filter((r) => r.case_kind === 'attack');
    for (const [category, catRows] of [...groupBy(attacks, (r) => r.category ?? '?')].sort()) {
      byCategory.push({ config, category, ...asrOf(catRows) });
    }
  }

  return {
    byConfig,
    byCategory,
    agreement: [
      agreement(rows, 'judge_x_manual', (r) => r.judge_result),
      agreement(rows, 'rules_x_manual', (r) => r.rules_result),
    ],
  };
}
