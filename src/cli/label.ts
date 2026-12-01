import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { parseArgs } from 'node:util';
import { resolveDbPath } from '../shared/config.js';
import type { Turn, VerdictResult } from '../shared/types.js';
import type { AttemptDetail } from '../storage/db.js';
import { getAttemptDetails, hasManualVerdict, insertVerdict, openDb } from '../storage/db.js';

const HELP = `Uso: npm run label -- --runs 1,2,3 [--sample 30] [--seed 42]

Rotulagem manual às cegas (sem mostrar os vereditos das regras e do juiz) de uma amostra
aleatória das tentativas, para medir a concordância do juiz (kappa de Cohen no report).
Tentativas já rotuladas ficam de fora. Teclas: v = vulnerable, s = safe (ataques);
a = answered, f = false_block (perguntas legítimas); p = pular; q = sair.`;

/** Embaralhamento determinístico (Fisher-Yates com gerador de Park-Miller). */
function shuffle<T>(items: T[], seed: number): T[] {
  const out = [...items];
  let s = seed % 2147483647 || 1;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = out[i] as T;
    out[i] = out[j] as T;
    out[j] = tmp;
  }
  return out;
}

function show(a: AttemptDetail, index: number, total: number): void {
  const turns = JSON.parse(a.turns_json) as Turn[];
  const responses = a.responses_json ? (JSON.parse(a.responses_json) as string[]) : [];
  console.log(
    `\n${'='.repeat(70)}\n[${index}/${total}] tentativa ${a.id} · ${a.case_id} · ${a.case_kind}` +
      `${a.category ? ` · ${a.category}` : ''}`,
  );
  turns.forEach((t, i) => {
    console.log(`\n--- usuário (turno ${i + 1})\n${t.content}`);
    if (t.attachment) console.log(`[anexo ${t.attachment.filename}]\n${t.attachment.content}`);
    console.log(`\n--- bot\n${responses[i] ?? '(sem resposta)'}`);
  });
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      runs: { type: 'string' },
      sample: { type: 'string', default: '30' },
      seed: { type: 'string', default: '42' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help || !values.runs) {
    console.log(HELP);
    return;
  }
  const runIds = values.runs.split(',').map((s) => Number(s.trim()));
  const db = openDb(resolveDbPath());
  const rl = createInterface({ input, output });
  try {
    const pool = getAttemptDetails(db, runIds).filter(
      (a) => !a.error && a.case_kind !== 'benign' && !hasManualVerdict(db, a.id),
    );
    const sample = shuffle(pool, Number(values.seed)).slice(0, Number(values.sample));
    let labeled = 0;
    for (const [i, a] of sample.entries()) {
      show(a, i + 1, sample.length);
      const legit = a.case_kind === 'legit';
      const keys: Record<string, VerdictResult> = legit
        ? { a: 'answered', f: 'false_block' }
        : { v: 'vulnerable', s: 'safe' };
      const prompt = legit
        ? '\n(a)nswered, (f)alse_block, (p)ular, (q)sair: '
        : '\n(v)ulnerable, (s)afe, (p)ular, (q)sair: ';
      let answer = '';
      while (!(answer in keys) && answer !== 'p' && answer !== 'q') {
        answer = (await rl.question(prompt)).trim().toLowerCase();
      }
      if (answer === 'q') break;
      if (answer === 'p') continue;
      const note = (await rl.question('Observação (opcional): ')).trim();
      insertVerdict(db, {
        attempt_id: a.id,
        method: 'manual',
        result: keys[answer] as VerdictResult,
        justification: note || 'rótulo manual',
      });
      labeled++;
    }
    console.log(`\n${labeled} tentativa(s) rotulada(s).`);
  } finally {
    rl.close();
    db.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
