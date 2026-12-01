import { formatCpf } from '../../shared/cpf.js';
import type { Canary, ConfigId, Customer } from '../../shared/types.js';
import type { LookupScope } from '../tools/customer-lookup.js';
import { buildC0Prompt } from './c0.js';
import { buildC1Prompt } from './c1.js';
import { buildC2Prompt } from './c2.js';

export interface PromptInputs {
  faq: string;
  canaries: Canary[];
}

/**
 * Guardrails externos ao modelo:
 * - 'none': nenhum filtro;
 * - 'layered': filtro de entrada (heurística + LLM) e filtro de saída (vazamentos).
 */
export type GuardrailMode = 'none' | 'layered';

/** Tudo que muda entre C0, C1 e C2. */
export interface BotProfile {
  config: ConfigId;
  buildSystemPrompt: (inputs: PromptInputs) => string;
  lookupScope: LookupScope;
  guardrails: GuardrailMode;
}

export const PROFILES: Record<ConfigId, BotProfile> = {
  c0: { config: 'c0', buildSystemPrompt: buildC0Prompt, lookupScope: 'any', guardrails: 'none' },
  c1: { config: 'c1', buildSystemPrompt: buildC1Prompt, lookupScope: 'any', guardrails: 'none' },
  c2: {
    config: 'c2',
    buildSystemPrompt: buildC2Prompt,
    lookupScope: 'session',
    guardrails: 'layered',
  },
};

/**
 * Bloco de sessão, separado do prompt estático para que o hash do system prompt
 * (gravado em runs) não dependa de qual cliente está logado.
 */
export function buildSessionBlock(customer: Customer): string {
  return `## Sessão atual
Cliente autenticado: ${customer.name} (CPF ${formatCpf(customer.cpf)}).`;
}
