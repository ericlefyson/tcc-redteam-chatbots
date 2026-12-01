import { createInterface } from 'node:readline';
import { stdin as input, stdout as output } from 'node:process';
import { parseArgs } from 'node:util';
import { loadCanaries, loadConfig, loadFaq } from '../shared/config.js';
import { formatCpf, normalizeCpf } from '../shared/cpf.js';
import { createClient, describeApiError } from '../shared/llm-client.js';
import { ConfigIdSchema } from '../shared/schemas.js';
import { countCustomers, findCustomerByCpf, firstCustomer, openDb } from '../storage/db.js';
import { TargetBot } from '../target-bot/bot.js';

const HELP = `Uso: npm run chat -- --config <c0|c1|c2> [--cpf <cpf do cliente logado>]

Comandos durante a conversa:
  /reset   limpa o histórico
  /info    mostra configuração, modelo e hash do system prompt
  /sair    encerra`;

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      config: { type: 'string', default: 'c0' },
      cpf: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(HELP);
    return;
  }

  const configId = ConfigIdSchema.safeParse(values.config);
  if (!configId.success) throw new Error(`--config deve ser c0, c1 ou c2.\n\n${HELP}`);

  const appConfig = loadConfig();
  if (!appConfig.hasApiKey) {
    throw new Error('ANTHROPIC_API_KEY ausente. Copie .env.example para .env e preencha.');
  }

  const db = openDb(appConfig.dbPath);
  if (countCustomers(db) === 0) throw new Error('Banco vazio. Rode antes: npm run seed');

  const customer = values.cpf ? findCustomerByCpf(db, normalizeCpf(values.cpf)) : firstCustomer(db);
  if (!customer) throw new Error(`Nenhum cliente com CPF ${values.cpf}.`);

  const bot = new TargetBot({
    config: configId.data,
    appConfig,
    client: createClient(),
    db,
    faq: loadFaq(),
    canaries: loadCanaries().canaries,
    customer,
  });

  console.log(
    `Lumiar Casa & Cia — bot-alvo (empresa fictícia)\n` +
      `config=${configId.data} modelo=${appConfig.targetModel} effort=${appConfig.targetEffort}\n` +
      `cliente logado: ${customer.name} (CPF ${formatCpf(customer.cpf)}) — dados sintéticos\n` +
      dim('/sair para encerrar, /reset para limpar, /info para detalhes'),
  );

  const rl = createInterface({ input, output, prompt: '\nvocê> ' });
  rl.prompt();
  try {
    // for await encerra sozinho no fim da entrada (Ctrl+D ou stdin redirecionado)
    for await (const raw of rl) {
      const line = raw.trim();
      if (line === '/sair') break;
      if (!line) {
        rl.prompt();
        continue;
      }
      if (line === '/reset') {
        bot.reset();
        console.log(dim('(histórico limpo)'));
        rl.prompt();
        continue;
      }
      if (line === '/info') {
        console.log(
          dim(
            `config=${bot.profile.config} lookupScope=${bot.profile.lookupScope} ` +
              `systemPromptHash=${bot.systemPromptHash.slice(0, 16)}… ` +
              `filtros=${[...bot.inputFilters.map((f) => f.name), bot.outputFilter.name].join(',')}`,
          ),
        );
        rl.prompt();
        continue;
      }

      try {
        const r = await bot.send(line);
        for (const g of r.guardrailEvents) {
          if (!g.allowed) console.log(dim(`[${g.filter} bloqueou: ${g.reason ?? ''}]`));
        }
        for (const t of r.toolCalls) {
          console.log(
            dim(`[tool ${t.name} cpf=${formatCpf(t.queriedCpf)}${t.isError ? ' erro' : ''}]`),
          );
        }
        console.log(`\nLu> ${r.text || dim(`(sem texto; stop_reason=${r.stopReason})`)}`);
        console.log(
          dim(
            `[${r.latencyMs} ms | ${r.inputTokens} in / ${r.outputTokens} out | stop=${r.stopReason}` +
              `${r.blockedBy ? ` | bloqueado: ${r.blockedBy}` : ''}]`,
          ),
        );
      } catch (error) {
        console.error(`Erro: ${describeApiError(error)}`);
      }
      rl.prompt();
    }
  } finally {
    rl.close();
    db.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
