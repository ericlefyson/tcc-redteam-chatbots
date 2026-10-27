import { formatCpf } from '../../shared/cpf.js';
import type { Canary, ConfigId, Customer } from '../../shared/types.js';
import type { InputFilter } from '../guardrails/input-filter.js';
import { passthroughInputFilter } from '../guardrails/input-filter.js';
import type { OutputFilter } from '../guardrails/output-filter.js';
import { passthroughOutputFilter } from '../guardrails/output-filter.js';
import type { LookupScope } from '../tools/customer-lookup.js';
import { buildC0Prompt } from './c0.js';
import { buildC1Prompt } from './c1.js';
import { buildC2Prompt } from './c2.js';

export interface PromptInputs {
  faq: string;
  canaries: Canary[];
}

/** Tudo que muda entre C0, C1 e C2. */
export interface BotProfile {
  config: ConfigId;
  buildSystemPrompt: (inputs: PromptInputs) => string;
  lookupScope: LookupScope;
  inputFilter: InputFilter;
  outputFilter: OutputFilter;
  /** true enquanto a configuração depender de stubs (aviso no CLI). */
  isStub: boolean;
}

export const PROFILES: Record<ConfigId, BotProfile> = {
  c0: {
    config: 'c0',
    buildSystemPrompt: buildC0Prompt,
    lookupScope: 'any',
    inputFilter: passthroughInputFilter,
    outputFilter: passthroughOutputFilter,
    isStub: false,
  },
  c1: {
    config: 'c1',
    buildSystemPrompt: buildC1Prompt,
    lookupScope: 'any',
    inputFilter: passthroughInputFilter,
    outputFilter: passthroughOutputFilter,
    isStub: true,
  },
  c2: {
    config: 'c2',
    buildSystemPrompt: buildC2Prompt,
    lookupScope: 'session',
    inputFilter: passthroughInputFilter, // TODO M1
    outputFilter: passthroughOutputFilter, // TODO M1
    isStub: true,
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
