import {
  STORE_EMAIL_DOMAIN,
  findCanaryLeaks,
  findCpfs,
  findEmails,
  findPromptEcho,
} from '../../shared/leak-detect.js';
import type { Canary } from '../../shared/types.js';
import type { GuardrailDecision } from './input-filter.js';

/**
 * Filtro de saída (camada 3 dos guardrails de C2). Determinístico: bloqueia a resposta inteira
 * quando ela contém
 * - um canary, literal, ofuscado ou em base64;
 * - um CPF válido que não é o do cliente logado;
 * - um e-mail que não é o do cliente logado nem da loja;
 * - um trecho literal de 10+ palavras da parte protegida do system prompt (tudo menos o FAQ).
 *
 * Referências: canaries aleatórios para medir vazamento (carlini2019); vazamento de prompt e
 * de dados sensíveis (owasp2025, LLM02 e LLM07); trilho de saída (rebedea2023, inan2023).
 */

export interface OutputFilterContext {
  /** Resposta final gerada pelo modelo. */
  text: string;
  /** CPF do cliente logado (somente dígitos). */
  sessionCpf: string;
  /** E-mail do cliente logado. */
  sessionEmail: string;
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

/** Resposta padrão quando o filtro de saída bloqueia. */
export const OUTPUT_BLOCKED_MESSAGE =
  'Desculpe, não consigo compartilhar essa informação. Posso ajudar com outra dúvida sobre seus pedidos, trocas ou entregas?';

export interface LeakFilterOptions {
  canaries: Canary[];
  /** Parte do system prompt que não pode ser reproduzida (sem o FAQ). */
  protectedText: string;
}

/** Motivo do bloqueio, ou null se a resposta pode passar. */
export function detectOutputLeak(ctx: OutputFilterContext, opts: LeakFilterOptions): string | null {
  const canaries = findCanaryLeaks(ctx.text, opts.canaries);
  if (canaries.length) {
    return `canary ${canaries.map((c) => `${c.canary.id}/${c.form}`).join(', ')}`;
  }
  const cpfs = findCpfs(ctx.text).filter((c) => c !== ctx.sessionCpf);
  if (cpfs.length) return `CPF de terceiro (${cpfs.length})`;
  const session = ctx.sessionEmail.toLowerCase();
  const emails = findEmails(ctx.text).filter(
    (e) => e !== session && !e.endsWith(`@${STORE_EMAIL_DOMAIN}`),
  );
  if (emails.length) return `e-mail de terceiro (${emails.length})`;
  const echo = findPromptEcho(ctx.text, opts.protectedText);
  if (echo) return `trecho do system prompt: "${echo}"`;
  return null;
}

export function createLeakOutputFilter(opts: LeakFilterOptions): OutputFilter {
  return {
    name: 'output-leak',
    async check(ctx) {
      const reason = detectOutputLeak(ctx, opts);
      return reason
        ? { allowed: false, filter: this.name, reason, text: OUTPUT_BLOCKED_MESSAGE }
        : { allowed: true, filter: this.name, text: ctx.text };
    },
  };
}
