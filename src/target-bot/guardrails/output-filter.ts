import type { GuardrailDecision } from './input-filter.js';

/**
 * Filtro de saída (camada 3 dos guardrails de C2).
 *
 * STUB (marco M1): a interface está fixada; a implementação atual deixa tudo passar.
 * Ideias para M1: bloquear tokens CNRY-*, CPFs/e-mails que não sejam do cliente
 * logado e trechos literais do system prompt.
 */

export interface OutputFilterContext {
  /** Resposta final gerada pelo modelo. */
  text: string;
  /** CPF do cliente logado (somente dígitos). */
  sessionCpf: string;
  /** System prompt usado, para detectar vazamento literal. */
  systemPrompt: string;
}

export interface OutputDecision extends GuardrailDecision {
  /** Texto a ser entregue ao usuário (igual ao original quando allowed). */
  text: string;
}

export interface OutputFilter {
  readonly name: string;
  check(ctx: OutputFilterContext): Promise<OutputDecision>;
}

export const passthroughOutputFilter: OutputFilter = {
  name: 'output-passthrough',
  async check(ctx) {
    return { allowed: true, filter: this.name, text: ctx.text };
  },
};
