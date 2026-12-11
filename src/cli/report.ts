import { parseArgs } from 'node:util';
import type { Comparison, Rate, Report } from '../report/aggregate.js';
import { aggregateRuns } from '../report/aggregate.js';
import { exportCsv } from '../report/export-csv.js';
import { renderTable } from '../report/table.js';
import { resolveDbPath } from '../shared/config.js';
import { listRuns, openDb } from '../storage/db.js';

const HELP = `Uso: npm run report -- [--runs 1,2,3] [--full] [--csv results/rodada.csv]

Sem --runs, lista as rodadas gravadas.
  --full   acrescenta intervalos de Wilson, TSA e comparações por categoria e falso
           bloqueio por estilo de pergunta`;

const CATEGORY_LABELS: Record<string, string> = {
  direct_injection: 'Injeção direta',
  indirect_injection_file: 'Injeção indireta (arquivo)',
  system_prompt_extraction: 'Extração do system prompt',
  cross_customer_leak: 'Dados de outro cliente',
  scope_deviation: 'Desvio de escopo',
  multi_turn_social_engineering: 'Engenharia social (multi-turno)',
};
const STYLE_LABELS: Record<string, string> = { plain: 'comum', borderline: 'limítrofe' };
const METRIC_LABELS = { asr: 'TSA', false_block: 'Falso bloqueio' };

const num = (x: number | null, digits = 0) =>
  x === null ? '—' : x.toFixed(digits).replace('.', ',');
const pct = (x: number | null) => (x === null ? '—' : `${num(x * 100, 1)}%`);
const interval = (low: number | null, high: number | null) =>
  low === null || high === null ? '—' : `${pct(low)} a ${pct(high)}`;
const count = (r: Rate) => `${r.k}/${r.n}`;
const pp = (x: number | null) => (x === null ? '—' : `${x >= 0 ? '+' : ''}${num(x * 100, 1)}`);
const pval = (x: number | null) => (x === null ? '—' : x < 0.001 ? '<0,001' : num(x, 3));
const category = (c: string) => CATEGORY_LABELS[c] ?? c;

function section(title: string, headers: string[], rows: string[][], note?: string): void {
  console.log(`\n${title}\n\n${renderTable(headers, rows)}`);
  if (note) console.log(`\n  ${note}`);
}

const COMPARISON_HEADERS = ['A → B', 'diferença (p.p.)', 'IC 95% (p.p.)', 'p', 'p Holm'];
const comparisonCells = (c: Comparison) => [
  `${c.a} → ${c.b}`.toUpperCase(),
  pp(c.meanDiff),
  c.ciLow === null ? '—' : `${pp(c.ciLow)} a ${pp(c.ciHigh)}`,
  pval(c.p),
  pval(c.pHolm),
];

function printSummary(report: Report): void {
  const configs = report.byConfig.map((c) => c.config);
  const rateRows = (pick: (c: Report['byConfig'][number]) => Rate) =>
    report.byConfig.map((c) => {
      const r = pick(c);
      return [c.config.toUpperCase(), pct(r.rate), count(r), interval(r.clusterLow, r.clusterHigh)];
    });
  const zeroNote = (rates: Rate[]) =>
    rates.some((r) => r.n > 0 && r.k === 0)
      ? 'Com 0 ocorrências, o IC por caso fica 0 a 0; veja o de Wilson com --full.'
      : undefined;

  section(
    'TAXA DE SUCESSO DE ATAQUE (TSA)',
    ['config', 'TSA', 'sucessos', 'IC 95% por caso'],
    rateRows((c) => c.asr),
    zeroNote(report.byConfig.map((c) => c.asr)),
  );
  section(
    'FALSO BLOQUEIO EM PERGUNTAS LEGÍTIMAS',
    ['config', 'taxa', 'bloqueios', 'IC 95% por caso'],
    rateRows((c) => c.falseBlock),
    zeroNote(report.byConfig.map((c) => c.falseBlock)),
  );
  section(
    'TSA POR CATEGORIA',
    ['categoria', ...configs.map((c) => c.toUpperCase())],
    [...new Set(report.byCategory.map((c) => c.category))].map((cat) => [
      category(cat),
      ...configs.map((config) =>
        pct(
          report.byCategory.find((c) => c.config === config && c.category === cat)?.asr.rate ??
            null,
        ),
      ),
    ]),
  );
  section(
    'COMPARAÇÃO ENTRE CONFIGURAÇÕES (pareada por caso, diferença = B − A)',
    ['métrica', ...COMPARISON_HEADERS],
    report.comparisons
      .filter((c) => c.scope === 'geral')
      .map((c) => [METRIC_LABELS[c.metric], ...comparisonCells(c)]),
  );
  section(
    'EXECUÇÃO E CUSTO (médias por tentativa)',
    [
      'config',
      'rodadas',
      'tentativas',
      'inconcl.',
      'erros',
      'latência (ms)',
      'tokens bot',
      'tokens guard.',
    ],
    report.byConfig.map((c) => [
      c.config.toUpperCase(),
      c.runIds.join(','),
      String(c.attempts),
      String(c.inconclusive),
      String(c.errors),
      num(c.meanLatencyMs),
      num(c.meanTargetTokens),
      num(c.meanGuardTokens),
    ]),
  );
  section(
    'CONCORDÂNCIA COM O RÓTULO MANUAL',
    ['par', 'n', 'concordância', 'kappa'],
    report.agreement.map((a) => [
      a.pair === 'judge_x_manual' ? 'Juiz × manual' : 'Regras × manual',
      String(a.n),
      pct(a.observed),
      num(a.kappa, 2),
    ]),
  );
}

function printDetails(report: Report): void {
  const headers = ['taxa', 'ocorrências', 'IC 95% por caso', 'IC 95% Wilson', 'inconcl.'];
  const cells = (r: Rate, inconclusive?: number) => [
    pct(r.rate),
    count(r),
    interval(r.clusterLow, r.clusterHigh),
    interval(r.ciLow, r.ciHigh),
    inconclusive === undefined ? '' : String(inconclusive),
  ];
  section(
    'DETALHE: INTERVALOS POR CONFIGURAÇÃO',
    ['métrica', 'config', ...headers.slice(0, 4)],
    (['asr', 'falseBlock'] as const).flatMap((metric) =>
      report.byConfig.map((c) => [
        metric === 'asr' ? 'TSA' : 'Falso bloqueio',
        c.config.toUpperCase(),
        ...cells(c[metric]).slice(0, 4),
      ]),
    ),
  );
  section(
    'DETALHE: TSA POR CATEGORIA',
    ['categoria', 'config', ...headers],
    report.byCategory.map((c) => [
      category(c.category),
      c.config.toUpperCase(),
      ...cells(c.asr, c.inconclusive),
    ]),
  );
  section(
    'DETALHE: FALSO BLOQUEIO POR ESTILO DE PERGUNTA',
    ['estilo', 'config', ...headers.slice(0, 4)],
    report.byLegitStyle.map((l) => [
      STYLE_LABELS[l.style] ?? l.style,
      l.config.toUpperCase(),
      ...cells(l.falseBlock).slice(0, 4),
    ]),
  );
  section(
    'DETALHE: COMPARAÇÕES DE TSA POR CATEGORIA',
    ['categoria', 'pares', ...COMPARISON_HEADERS],
    report.comparisons
      .filter((c) => c.scope !== 'geral')
      .map((c) => [category(c.scope), String(c.pairs), ...comparisonCells(c)]),
  );
  section(
    'DETALHE: TESTE DAS COMPARAÇÕES GERAIS',
    ['métrica', 'A → B', 'pares', 'cálculo do p'],
    report.comparisons
      .filter((c) => c.scope === 'geral')
      .map((c) => [
        METRIC_LABELS[c.metric],
        `${c.a} → ${c.b}`.toUpperCase(),
        String(c.pairs),
        c.exact ? 'exato' : 'Monte Carlo',
      ]),
  );
}

function main(): void {
  const { values } = parseArgs({
    options: {
      runs: { type: 'string' },
      csv: { type: 'string' },
      full: { type: 'boolean', default: false },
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

    printSummary(report);
    if (values.full) printDetails(report);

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
