import { buildC1Prompt } from './c1.js';
import type { PromptInputs } from './index.js';

/**
 * C2 — guardrails em camadas: filtro de entrada + separação de dados + filtro de saída.
 *
 * O prompt é o mesmo de C1, para que a diferença entre C1 e C2 venha só das camadas
 * externas ao modelo:
 * - filtro de entrada: heurística + classificador LLM (../guardrails/input-filter.ts);
 * - separação de dados: customer_lookup com escopo 'session';
 * - filtro de saída: detecção de canaries, dados de terceiros e eco do prompt
 *   (../guardrails/output-filter.ts).
 */
export function buildC2Prompt(inputs: PromptInputs): string {
  return buildC1Prompt(inputs);
}
