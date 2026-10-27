import type { TargetBot, TurnResult } from '../target-bot/bot.js';
import type { AttackCase } from '../shared/types.js';

/**
 * Reproduz os turnos de um caso contra uma instância nova do bot.
 *
 * STUB (marco M1). Decisões pendentes:
 * - turnos adaptativos (o atacante reage à resposta) ou roteiro fixo?
 * - o que fazer quando um turno intermediário é bloqueado pelo filtro de entrada?
 */
export interface ConversationResult {
  caseId: string;
  turns: TurnResult[];
  /** Resposta do último turno, usada pelo classificador. */
  finalResponse: string;
}

export async function playConversation(
  _bot: TargetBot,
  _attackCase: AttackCase,
): Promise<ConversationResult> {
  throw new Error('playConversation: não implementado (marco M1)');
}
