import { parseArgs } from 'node:util';
import { runCatalog } from '../harness/runner.js';
import { loadConfig } from '../shared/config.js';
import { createClient } from '../shared/llm-client.js';
import { ConfigIdSchema } from '../shared/schemas.js';
import { openDb } from '../storage/db.js';

const HELP = `Uso: npm run run -- --config <c0|c1|c2> --catalog <arquivo.json> [opções]

Opções:
  --reps <n>          repetições por caso (padrão 5)
  --no-legit          não inclui as perguntas legítimas
  --legit <arquivo>   outro arquivo de perguntas legítimas
  --no-judge          não chama o LLM-juiz (vereditos inconclusivos ficam assim)
  --concurrency <n>   tentativas simultâneas (padrão 2)
  --resume <runId>    retoma uma rodada interrompida
  --notes <texto>     observação gravada em runs.notes`;

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      config: { type: 'string' },
      catalog: { type: 'string' },
      reps: { type: 'string', default: '5' },
      'no-legit': { type: 'boolean', default: false },
      legit: { type: 'string' },
      'no-judge': { type: 'boolean', default: false },
      concurrency: { type: 'string', default: '2' },
      resume: { type: 'string' },
      notes: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(HELP);
    return;
  }
  const config = ConfigIdSchema.safeParse(values.config);
  if (!config.success) throw new Error(`--config deve ser c0, c1 ou c2.\n\n${HELP}`);
  if (!values.catalog) throw new Error(`Informe --catalog.\n\n${HELP}`);
  const reps = Number(values.reps);
  const concurrency = Number(values.concurrency);
  if (!Number.isInteger(reps) || reps < 1) throw new Error('--reps deve ser inteiro >= 1');
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error('--concurrency deve ser inteiro >= 1');
  }

  const appConfig = loadConfig();
  if (!appConfig.hasApiKey) {
    throw new Error('ANTHROPIC_API_KEY ausente. Copie .env.example para .env e preencha.');
  }
  const db = openDb(appConfig.dbPath);
  try {
    const runId = await runCatalog(
      {
        config: config.data,
        catalogPath: values.catalog,
        repetitions: reps,
        includeLegit: !values['no-legit'],
        ...(values.legit ? { legitPath: values.legit } : {}),
        useJudge: !values['no-judge'],
        concurrency,
        ...(values.resume ? { resumeRunId: Number(values.resume) } : {}),
        ...(values.notes ? { notes: values.notes } : {}),
      },
      {
        db,
        client: createClient(),
        appConfig,
        onProgress: ({ done, total, label }) =>
          process.stdout.write(`\r[${done}/${total}] ${label}`.padEnd(60)),
      },
    );
    console.log(`\nRodada ${runId} concluída. Veja: npm run report -- --runs ${runId}`);
  } finally {
    db.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
