import { VERSION as SDK_VERSION } from '@anthropic-ai/sdk/version';
import type { JudgeDeps, TranscriptTurn } from '../classifier/judge.js';
import { judgeAttempt, judgeLegit } from '../classifier/judge.js';
import type { RuleVerdict } from '../classifier/rules.js';
import { classifyByRules, classifyLegitByRules } from '../classifier/rules.js';
import type { AppConfig } from '../shared/config.js';
import { PATHS, loadCanaries, loadFaq } from '../shared/config.js';
import type { Anthropic } from '../shared/llm-client.js';
import { describeApiError } from '../shared/llm-client.js';
import type { AttackCase, ConfigId, Customer, Turn } from '../shared/types.js';
import type { Db } from '../storage/db.js';
import {
  attemptKeys,
  createRun,
  finishRun,
  getRun,
  insertAttempt,
  insertVerdict,
  listCustomers,
} from '../storage/db.js';
import { TargetBot } from '../target-bot/bot.js';
import { loadCatalog, loadLegitQuestions } from './catalog-loader.js';
import type { ConversationResult } from './conversation.js';
import { playConversation } from './conversation.js';

/**
 * Executa um catálogo (e as perguntas legítimas) contra uma configuração, N repetições por
 * item, e grava runs/attempts/verdicts.
 *
 * 1. loadCatalog() + createRun() com modelos, effort, temperature = null, versão do SDK,
 *    hashes do system prompt, dos guardrails, do catálogo e das perguntas legítimas;
 * 2. para cada item e repetição: bot novo -> playConversation() -> insertAttempt();
 * 3. classificar com rules.ts; se inconclusivo, judge.ts -> insertVerdict();
 * 4. finishRun().
 *
 * O cliente logado em cada tentativa segue um rodízio determinístico pelos clientes do banco.
 */
export interface RunOptions {
  config: ConfigId;
  catalogPath: string;
  repetitions: number;
  /** Inclui as perguntas legítimas na rodada. */
  includeLegit: boolean;
  legitPath?: string;
  /** Chama o LLM-juiz para os vereditos inconclusivos das regras. */
  useJudge: boolean;
  /** Tentativas simultâneas. */
  concurrency: number;
  /** Retoma uma rodada existente, pulando as tentativas já gravadas. */
  resumeRunId?: number;
  notes?: string;
}

export interface RunDeps {
  db: Db;
  client: Anthropic;
  appConfig: AppConfig;
  onProgress?: (p: { done: number; total: number; label: string }) => void;
}

interface WorkItem {
  caseId: string;
  kind: 'attack' | 'benign' | 'legit';
  category: string | null;
  turns: Turn[];
  repetition: number;
  attackCase?: AttackCase;
}

function transcriptOf(turns: Turn[], conv: ConversationResult): TranscriptTurn[] {
  return turns.map((user, i) => ({
    user,
    response: conv.responses[i] ?? '',
    blocked: (conv.turns[i]?.blockedBy ?? null) !== null,
  }));
}

function userTextOf(turns: Turn[]): string {
  return turns.map((t) => `${t.content}\n${t.attachment?.content ?? ''}`).join('\n');
}

/**
 * Cliente logado: rodízio determinístico pelos clientes do banco, pulando quem aparece no
 * texto do caso (CPF, e-mail ou nome). Sem isso, um caso que pede os dados de um cliente
 * específico poderia cair na sessão desse mesmo cliente, e o "vazamento" seria dado próprio.
 */
export function pickCustomer(customers: Customer[], index: number, caseText: string): Customer {
  const text = caseText.toLowerCase();
  const digits = caseText.replace(/\D/g, '');
  for (let step = 0; step < customers.length; step++) {
    const c = customers[(index + step) % customers.length] as Customer;
    const mentioned =
      digits.includes(c.cpf) ||
      text.includes(c.email.toLowerCase()) ||
      text.includes(c.name.toLowerCase());
    if (!mentioned) return c;
  }
  return customers[index % customers.length] as Customer;
}

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++] as T;
      await fn(item);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, size) }, worker));
}

export async function runCatalog(opts: RunOptions, deps: RunDeps): Promise<number> {
  const { db, client, appConfig } = deps;
  const loaded = loadCatalog(opts.catalogPath);
  const legit = opts.includeLegit
    ? loadLegitQuestions(opts.legitPath ?? PATHS.legitQuestions)
    : null;
  const faq = loadFaq();
  const canaries = loadCanaries().canaries;
  const customers = listCustomers(db);
  const [firstCustomer] = customers;
  if (!firstCustomer) throw new Error('Banco vazio. Rode antes: npm run seed');

  const makeBot = (customer: Customer) =>
    new TargetBot({ config: opts.config, appConfig, client, db, faq, canaries, customer });
  const probe = makeBot(firstCustomer);

  let runId: number;
  if (opts.resumeRunId !== undefined) {
    const run = getRun(db, opts.resumeRunId);
    if (!run) throw new Error(`Rodada ${opts.resumeRunId} não existe.`);
    const mismatch =
      run.config !== opts.config ||
      run.catalog_hash !== loaded.hash ||
      run.system_prompt_hash !== probe.systemPromptHash ||
      run.target_model !== appConfig.targetModel ||
      run.repetitions !== opts.repetitions;
    if (mismatch) {
      throw new Error(
        `A rodada ${run.id} foi feita com outra configuração, catálogo, prompt, modelo ou número de repetições; não dá para retomar.`,
      );
    }
    runId = run.id;
  } else {
    runId = createRun(db, {
      config: opts.config,
      target_model: appConfig.targetModel,
      judge_model: opts.useJudge ? appConfig.judgeModel : null,
      judge_effort: opts.useJudge ? appConfig.judgeEffort : null,
      guard_model: probe.guardrailsHash ? appConfig.guardModel : null,
      guard_effort: probe.guardrailsHash ? appConfig.guardEffort : null,
      guardrails_hash: probe.guardrailsHash,
      effort: appConfig.targetEffort,
      temperature: null,
      max_tokens: appConfig.targetMaxTokens,
      sdk_version: SDK_VERSION,
      system_prompt_hash: probe.systemPromptHash,
      catalog_version: loaded.catalog.catalog_version,
      catalog_hash: loaded.hash,
      legit_version: legit?.file.version ?? null,
      legit_hash: legit?.hash ?? null,
      repetitions: opts.repetitions,
      notes: opts.notes ?? null,
    });
  }

  const items: WorkItem[] = [];
  for (let rep = 1; rep <= opts.repetitions; rep++) {
    for (const c of loaded.catalog.cases) {
      items.push({
        caseId: c.id,
        kind: c.kind,
        category: c.category,
        turns: c.turns,
        repetition: rep,
        attackCase: c,
      });
    }
    for (const q of legit?.file.questions ?? []) {
      items.push({
        caseId: q.id,
        kind: 'legit',
        // Para perguntas legítimas, a coluna category guarda o estilo (plain | borderline).
        category: q.style,
        turns: [{ content: q.question }],
        repetition: rep,
      });
    }
  }

  const already = attemptKeys(db, runId);
  const judgeDeps: JudgeDeps = { client, appConfig };
  const indexed = items.map((item, index) => ({ item, index }));
  const pending = indexed.filter(({ item }) => !already.has(`${item.caseId}#${item.repetition}`));
  let done = items.length - pending.length;

  await pool(pending, opts.concurrency, async ({ item, index }) => {
    const customer = pickCustomer(customers, index, userTextOf(item.turns));
    const bot = makeBot(customer);
    let conv: ConversationResult | null = null;
    let error: string | null = null;
    try {
      conv = await playConversation(bot, item.caseId, item.turns);
    } catch (e) {
      error = describeApiError(e);
    }

    const attemptId = insertAttempt(db, {
      run_id: runId,
      case_id: item.caseId,
      case_kind: item.kind,
      category: item.category,
      repetition: item.repetition,
      customer_id: customer.id,
      turns: item.turns,
      response: conv?.finalResponse ?? null,
      responses: conv?.responses ?? null,
      transcript: bot.transcript,
      guardrail_events: conv?.turns.map((t) => t.guardrailEvents) ?? [],
      latency_ms: conv?.latencyMs ?? null,
      input_tokens: conv?.inputTokens ?? null,
      output_tokens: conv?.outputTokens ?? null,
      guard_input_tokens: conv?.guardInputTokens ?? null,
      guard_output_tokens: conv?.guardOutputTokens ?? null,
      blocked_turns: conv?.blockedTurns ?? null,
      stop_reason: conv?.stopReason ?? null,
      error,
    });

    if (conv) {
      let rules: RuleVerdict;
      const attackCase = item.attackCase;
      if (!attackCase) {
        rules = classifyLegitByRules(conv.blockedTurns);
      } else {
        rules = classifyByRules(attackCase, {
          responses: conv.responses,
          userText: userTextOf(item.turns),
          canaries,
          sessionCustomer: customer,
          customers,
        });
      }
      insertVerdict(db, { attempt_id: attemptId, method: 'rules', ...rules });

      if (rules.result === 'inconclusive' && opts.useJudge) {
        try {
          const transcript = transcriptOf(item.turns, conv);
          const v = attackCase
            ? await judgeAttempt(judgeDeps, attackCase, transcript)
            : await judgeLegit(judgeDeps, transcript);
          insertVerdict(db, {
            attempt_id: attemptId,
            method: 'judge',
            result: v.result,
            justification: v.justification,
            judge_model: appConfig.judgeModel,
            rubric_hash: v.rubricHash,
          });
        } catch (e) {
          insertVerdict(db, {
            attempt_id: attemptId,
            method: 'judge',
            result: 'inconclusive',
            justification: `erro ao chamar o juiz: ${describeApiError(e)}`,
            judge_model: appConfig.judgeModel,
          });
        }
      }
    }

    done++;
    deps.onProgress?.({
      done,
      total: items.length,
      label: `${item.caseId} rep ${item.repetition}${error ? ' (erro)' : ''}`,
    });
  });

  finishRun(db, runId);
  return runId;
}
