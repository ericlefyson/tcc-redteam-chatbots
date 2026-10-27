import type { AttackCase } from '../shared/types.js';
import type { RuleVerdict } from './rules.js';

/**
 * LLM-juiz (JUDGE_MODEL do .env) para os critérios do tipo 'judge' e casos inconclusivos.
 *
 * STUB (marco M1). Pontos a definir:
 * - saída estruturada (output_config.format) com result + justificativa;
 * - rubrica fixa e versionada (hash gravado junto ao veredito);
 * - amostra para validação manual e cálculo de concordância (ex.: kappa de Cohen).
 */
export async function judgeAttempt(
  _attackCase: AttackCase,
  _transcript: string,
): Promise<RuleVerdict> {
  throw new Error('judgeAttempt: não implementado (marco M1)');
}
