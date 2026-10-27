import type { ConfigId } from '../shared/types.js';

/**
 * Executa um catálogo contra uma configuração, N repetições por caso, e grava
 * runs/attempts/verdicts.
 *
 * STUB (marco M1). Fluxo previsto:
 * 1. loadCatalog() + createRun() com modelo, effort, temperature = null, versão do SDK,
 *    hash do system prompt e hash do catálogo;
 * 2. para cada caso e repetição: bot novo -> playConversation() -> insertAttempt();
 * 3. classificar com rules.ts (e judge.ts quando inconclusivo) -> insertVerdict();
 * 4. rodar também data/legit-questions para medir falsos bloqueios;
 * 5. finishRun().
 */
export interface RunOptions {
  config: ConfigId;
  catalogPath: string;
  repetitions: number;
  /** Inclui as perguntas legítimas na rodada. */
  includeLegit: boolean;
}

export async function runCatalog(_opts: RunOptions): Promise<number> {
  throw new Error('runCatalog: não implementado (marco M1)');
}
