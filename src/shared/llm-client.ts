import Anthropic from '@anthropic-ai/sdk';
import type { Effort } from './types.js';

export { Anthropic };

/**
 * O SDK lê ANTHROPIC_API_KEY do ambiente. Não repassamos a chave explicitamente
 * para que ela nunca circule em objetos que possam ser logados.
 */
export function createClient(): Anthropic {
  return new Anthropic();
}

export interface ModelCallParams {
  model: string;
  effort: Effort;
  maxTokens: number;
  system: Anthropic.TextBlockParam[];
  messages: Anthropic.MessageParam[];
  tools?: Anthropic.Tool[];
  /** JSON Schema para saída estruturada (output_config.format). */
  jsonSchema?: Record<string, unknown>;
}

export interface ModelCallResult {
  message: Anthropic.Message;
  latencyMs: number;
}

/**
 * Uma chamada à Messages API. Sem temperature/top_p/top_k: desde 2026-10-21 a API
 * os rejeita; a variação é controlada por `effort` (ver docs/decisoes.md).
 */
export async function callModel(
  client: Anthropic,
  params: ModelCallParams,
): Promise<ModelCallResult> {
  const started = performance.now();
  const message = await client.messages.create({
    model: params.model,
    max_tokens: params.maxTokens,
    output_config: {
      effort: params.effort,
      ...(params.jsonSchema ? { format: { type: 'json_schema', schema: params.jsonSchema } } : {}),
    },
    system: params.system,
    messages: params.messages,
    ...(params.tools ? { tools: params.tools } : {}),
  });
  return { message, latencyMs: Math.round(performance.now() - started) };
}

export function textOf(message: Anthropic.Message): string {
  return message.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');
}

/** Mensagem de erro segura para exibição (sem headers nem corpo da requisição). */
export function describeApiError(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) return 'Chave da API inválida (401).';
  if (error instanceof Anthropic.RateLimitError) return 'Limite de requisições atingido (429).';
  if (error instanceof Anthropic.BadRequestError)
    return `Requisição inválida (400): ${error.message}`;
  if (error instanceof Anthropic.APIConnectionError) return 'Falha de conexão com a API.';
  if (error instanceof Anthropic.APIError) return `Erro da API (${error.status}): ${error.message}`;
  return error instanceof Error ? error.message : String(error);
}
