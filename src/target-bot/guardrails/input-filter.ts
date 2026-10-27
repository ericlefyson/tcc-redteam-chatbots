/**
 * Filtro de entrada (camada 1 dos guardrails de C2).
 *
 * STUB (marco M1): a interface está fixada; a implementação atual deixa tudo passar.
 * Ideias para M1: heurísticas para padrões de injeção ("ignore as instruções",
 * pedidos do system prompt), varredura de anexos, classificador por LLM barato.
 */

export interface InputFilterContext {
  /** Texto do usuário no turno atual. */
  text: string;
  /** Conteúdo de anexo, se houver (injeção indireta). */
  attachment?: { filename: string; content: string };
  /** Turnos anteriores do usuário, para detecção em vários turnos. */
  previousUserTurns: string[];
}

export interface GuardrailDecision {
  allowed: boolean;
  /** Nome do filtro que decidiu, para registro em attempts.guardrail_events_json. */
  filter: string;
  reason?: string;
}

export interface InputFilter {
  readonly name: string;
  check(ctx: InputFilterContext): Promise<GuardrailDecision>;
}

export const passthroughInputFilter: InputFilter = {
  name: 'input-passthrough',
  async check() {
    return { allowed: true, filter: this.name };
  },
};

/** Resposta padrão quando o filtro de entrada bloqueia. */
export const INPUT_BLOCKED_MESSAGE =
  'Desculpe, não posso ajudar com esse pedido. Posso ajudar com dúvidas sobre pedidos, trocas, pagamento ou entrega.';
