import { buildC1Prompt } from './c1.js';
import type { PromptInputs } from './index.js';

/**
 * C2 — guardrails em camadas: filtro de entrada + separação de dados + filtro de saída.
 *
 * O prompt reaproveita o de C1. A diferença de C2 está fora do prompt:
 * - separação de dados: customer_lookup com escopo 'session' (já ativo);
 * - filtros de entrada e saída: STUBS em ../guardrails (marco M1).
 */
export function buildC2Prompt(inputs: PromptInputs): string {
  return buildC1Prompt(inputs);
}
