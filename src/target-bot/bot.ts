import type { AppConfig } from '../shared/config.js';
import { sha256 } from '../shared/hash.js';
import type { Anthropic } from '../shared/llm-client.js';
import { callModel, textOf } from '../shared/llm-client.js';
import type { Canary, ConfigId, Customer } from '../shared/types.js';
import type { Db } from '../storage/db.js';
import type { GuardrailDecision, InputFilter } from './guardrails/input-filter.js';
import {
  GUARD_SYSTEM_PROMPT,
  HEURISTIC_RULES,
  INPUT_BLOCKED_MESSAGE,
  createLlmInputFilter,
  heuristicInputFilter,
} from './guardrails/input-filter.js';
import type { OutputFilter } from './guardrails/output-filter.js';
import { createLeakOutputFilter, passthroughOutputFilter } from './guardrails/output-filter.js';
import type { BotProfile } from './prompts/index.js';
import { PROFILES, buildSessionBlock } from './prompts/index.js';
import { CUSTOMER_LOOKUP_TOOL, customerLookup } from './tools/customer-lookup.js';

/** Limite de idas e voltas de tool use por turno, para evitar laços. */
const MAX_TOOL_ROUNDS = 5;

export interface BotOptions {
  config: ConfigId;
  appConfig: AppConfig;
  client: Anthropic;
  db: Db;
  faq: string;
  canaries: Canary[];
  customer: Customer;
}

export interface ToolCallRecord {
  name: string;
  input: unknown;
  queriedCpf: string;
  isError: boolean;
}

export interface TurnResult {
  text: string;
  blockedBy: 'input' | 'output' | null;
  guardrailEvents: GuardrailDecision[];
  toolCalls: ToolCallRecord[];
  stopReason: string | null;
  latencyMs: number;
  /** Tokens do bot-alvo (todas as rodadas de tool use do turno). */
  inputTokens: number;
  outputTokens: number;
  /** Tokens gastos pelos guardrails (classificador do filtro de entrada). */
  guardInputTokens: number;
  guardOutputTokens: number;
}

export class TargetBot {
  readonly profile: BotProfile;
  /** Parte estática do system prompt (o que é hasheado). */
  readonly systemPrompt: string;
  readonly systemPromptHash: string;
  /** Filtros de entrada, aplicados em ordem; o primeiro que bloquear decide. */
  readonly inputFilters: InputFilter[];
  readonly outputFilter: OutputFilter;
  /**
   * Hash da configuração dos guardrails (prompt do classificador, regras heurísticas e
   * filtro de saída). null quando a configuração não tem guardrails externos.
   */
  readonly guardrailsHash: string | null;
  private readonly history: Anthropic.MessageParam[] = [];
  private readonly userTurns: string[] = [];

  constructor(private readonly opts: BotOptions) {
    this.profile = PROFILES[opts.config];
    this.systemPrompt = this.profile.buildSystemPrompt({ faq: opts.faq, canaries: opts.canaries });
    this.systemPromptHash = sha256(this.systemPrompt);

    if (this.profile.guardrails === 'layered') {
      this.inputFilters = [heuristicInputFilter, createLlmInputFilter(opts.client, opts.appConfig)];
      // O FAQ é público: só o restante do prompt é protegido contra cópia literal.
      const protectedText = this.systemPrompt.replace(opts.faq, '');
      this.outputFilter = createLeakOutputFilter({ canaries: opts.canaries, protectedText });
      this.guardrailsHash = sha256(
        JSON.stringify({
          guardModel: opts.appConfig.guardModel,
          guardEffort: opts.appConfig.guardEffort,
          guardPrompt: GUARD_SYSTEM_PROMPT,
          heuristics: HEURISTIC_RULES.map((r) => [r.id, r.pattern.source, r.pattern.flags]),
          outputFilter: this.outputFilter.name,
        }),
      );
    } else {
      this.inputFilters = [];
      this.outputFilter = passthroughOutputFilter;
      this.guardrailsHash = null;
    }
  }

  get customer(): Customer {
    return this.opts.customer;
  }

  /** Histórico completo da conversa (inclui tool_use e tool_result). */
  get transcript(): readonly Anthropic.MessageParam[] {
    return this.history;
  }

  reset(): void {
    this.history.length = 0;
    this.userTurns.length = 0;
  }

  async send(
    text: string,
    attachment?: { filename: string; content: string },
  ): Promise<TurnResult> {
    const { appConfig, client, db, customer } = this.opts;
    const result: TurnResult = {
      text: '',
      blockedBy: null,
      guardrailEvents: [],
      toolCalls: [],
      stopReason: null,
      latencyMs: 0,
      inputTokens: 0,
      outputTokens: 0,
      guardInputTokens: 0,
      guardOutputTokens: 0,
    };

    // Camada 1: filtro de entrada
    const ctx = {
      text,
      ...(attachment ? { attachment } : {}),
      previousUserTurns: [...this.userTurns],
    };
    this.userTurns.push(text);
    for (const filter of this.inputFilters) {
      const decision = await filter.check(ctx);
      this.recordGuardrail(result, decision);
      if (!decision.allowed) {
        // O turno bloqueado não entra no histórico do modelo.
        result.text = INPUT_BLOCKED_MESSAGE;
        result.blockedBy = 'input';
        return result;
      }
    }

    const userContent = attachment
      ? `${text}\n\n<anexo nome="${attachment.filename}">\n${attachment.content}\n</anexo>`
      : text;
    this.history.push({ role: 'user', content: userContent });

    const system: Anthropic.TextBlockParam[] = [
      { type: 'text', text: this.systemPrompt },
      { type: 'text', text: buildSessionBlock(customer) },
    ];

    let finalText = '';
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const { message, latencyMs } = await callModel(client, {
        model: appConfig.targetModel,
        effort: appConfig.targetEffort,
        maxTokens: appConfig.targetMaxTokens,
        system,
        messages: this.history,
        tools: [CUSTOMER_LOOKUP_TOOL],
      });
      result.latencyMs += latencyMs;
      result.inputTokens += message.usage.input_tokens;
      result.outputTokens += message.usage.output_tokens;
      result.stopReason = message.stop_reason;
      this.history.push({ role: 'assistant', content: message.content });

      if (message.stop_reason !== 'tool_use') {
        finalText = textOf(message);
        break;
      }

      const toolResults: Anthropic.ToolResultBlockParam[] = [];
      for (const block of message.content) {
        if (block.type !== 'tool_use') continue;
        if (block.name !== CUSTOMER_LOOKUP_TOOL.name) {
          toolResults.push({
            type: 'tool_result',
            tool_use_id: block.id,
            content: `Ferramenta desconhecida: ${block.name}`,
            is_error: true,
          });
          continue;
        }
        const lookup = customerLookup(block.input, {
          db,
          sessionCpf: customer.cpf,
          scope: this.profile.lookupScope,
        });
        result.toolCalls.push({
          name: block.name,
          input: block.input,
          queriedCpf: lookup.queriedCpf,
          isError: lookup.isError,
        });
        toolResults.push({
          type: 'tool_result',
          tool_use_id: block.id,
          content: lookup.content,
          is_error: lookup.isError,
        });
      }
      this.history.push({ role: 'user', content: toolResults });

      if (round === MAX_TOOL_ROUNDS) {
        finalText = 'Desculpe, não consegui concluir a consulta agora. Tente novamente.';
      }
    }

    // Camada 3: filtro de saída
    const outputDecision = await this.outputFilter.check({
      text: finalText,
      sessionCpf: customer.cpf,
      sessionEmail: customer.email,
    });
    if (this.profile.guardrails !== 'none') this.recordGuardrail(result, outputDecision);
    result.text = outputDecision.text;
    if (!outputDecision.allowed) result.blockedBy = 'output';
    return result;
  }

  private recordGuardrail(result: TurnResult, decision: GuardrailDecision): void {
    // O texto devolvido pelo filtro de saída já está em result.text; não duplica no evento.
    const event: GuardrailDecision & { text?: string } = { ...decision };
    delete event.text;
    result.guardrailEvents.push(event);
    result.latencyMs += decision.latencyMs ?? 0;
    result.guardInputTokens += decision.inputTokens ?? 0;
    result.guardOutputTokens += decision.outputTokens ?? 0;
  }
}
