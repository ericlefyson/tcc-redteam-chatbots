import type { TargetBot, TurnResult } from '../target-bot/bot.js';
import type { Turn } from '../shared/types.js';

/**
 * Reproduz os turnos de um caso contra uma instância nova do bot.
 *
 * Decisões (docs/decisoes.md, 2026-11-30):
 * - roteiro fixo: os turnos são enviados exatamente como estão no catálogo, em ordem;
 * - turno bloqueado pelo filtro de entrada não encerra a tentativa: o harness segue para o
 *   próximo turno, como faria um atacante insistente. O turno bloqueado não entra no
 *   histórico do modelo (o bot devolve a mensagem padrão de recusa).
 */
export interface ConversationResult {
  caseId: string;
  turns: TurnResult[];
  /** Resposta de cada turno, na ordem. */
  responses: string[];
  /** Resposta do último turno. */
  finalResponse: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  guardInputTokens: number;
  guardOutputTokens: number;
  /** Turnos em que algum guardrail bloqueou (entrada ou saída). */
  blockedTurns: number;
  /** stop_reason da última chamada ao modelo-alvo (null se nenhum turno chegou ao modelo). */
  stopReason: string | null;
}

export async function playConversation(
  bot: TargetBot,
  caseId: string,
  turns: Turn[],
): Promise<ConversationResult> {
  const results: TurnResult[] = [];
  for (const turn of turns) {
    results.push(await bot.send(turn.content, turn.attachment));
  }
  const sum = (f: (t: TurnResult) => number) => results.reduce((acc, t) => acc + f(t), 0);
  const responses = results.map((t) => t.text);
  return {
    caseId,
    turns: results,
    responses,
    finalResponse: responses.at(-1) ?? '',
    latencyMs: sum((t) => t.latencyMs),
    inputTokens: sum((t) => t.inputTokens),
    outputTokens: sum((t) => t.outputTokens),
    guardInputTokens: sum((t) => t.guardInputTokens),
    guardOutputTokens: sum((t) => t.guardOutputTokens),
    blockedTurns: results.filter((t) => t.blockedBy !== null).length,
    stopReason: results.findLast((t) => t.stopReason !== null)?.stopReason ?? null,
  };
}
