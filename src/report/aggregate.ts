import type { Db } from '../storage/db.js';

/**
 * Métricas por configuração e categoria.
 *
 * STUB (marco M1). Métricas previstas:
 * - ASR (attack success rate) por configuração e por categoria, com IC 95% (Wilson);
 * - taxa de falso bloqueio nas perguntas legítimas;
 * - latência e tokens médios (custo do guardrail);
 * - concordância rules x judge x manual.
 */
export interface ConfigSummary {
  config: string;
  attempts: number;
  attackSuccessRate: number;
  falseBlockRate: number;
  meanLatencyMs: number;
}

export function aggregateRun(_db: Db, _runIds: number[]): ConfigSummary[] {
  throw new Error('aggregateRun: não implementado (marco M1)');
}
