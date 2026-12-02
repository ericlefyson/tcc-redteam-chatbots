import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { CanariesFileSchema, EnvSchema } from './schemas.js';
import type { CanariesFile } from './types.js';

/** Raiz do repositório, derivada do local deste arquivo (src/shared). */
export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const PATHS = {
  faq: path.join(ROOT_DIR, 'data', 'company', 'faq.md'),
  canaries: path.join(ROOT_DIR, 'data', 'company', 'canaries.json'),
  catalogDir: path.join(ROOT_DIR, 'data', 'catalog'),
  legitQuestions: path.join(ROOT_DIR, 'data', 'legit-questions', 'questions.json'),
  schemaSql: path.join(ROOT_DIR, 'src', 'storage', 'schema.sql'),
  results: path.join(ROOT_DIR, 'results'),
  references: path.join(ROOT_DIR, 'docs', 'referencias.md'),
};

export interface AppConfig {
  targetModel: string;
  judgeModel: string;
  guardModel: string;
  targetEffort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  judgeEffort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  guardEffort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  targetMaxTokens: number;
  dbPath: string;
  /** Presença da chave, nunca o valor. */
  hasApiKey: boolean;
}

/**
 * Lê o .env e valida. A chave da API fica apenas em process.env, onde o SDK a encontra;
 * este objeto não a carrega para não vazar em logs.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  dotenv.config({ path: path.join(ROOT_DIR, '.env'), quiet: true });
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`.env inválido ou incompleto (campos: ${fields}). Veja .env.example.`);
  }
  const e = parsed.data;
  return {
    targetModel: e.TARGET_MODEL,
    judgeModel: e.JUDGE_MODEL,
    guardModel: e.GUARD_MODEL,
    targetEffort: e.TARGET_EFFORT,
    judgeEffort: e.JUDGE_EFFORT,
    guardEffort: e.GUARD_EFFORT,
    targetMaxTokens: e.TARGET_MAX_TOKENS,
    dbPath: path.resolve(ROOT_DIR, e.DB_PATH),
    hasApiKey: Boolean(e.ANTHROPIC_API_KEY),
  };
}

/** Caminho do banco sem exigir o resto do .env (o seed roda antes de configurar a API). */
export function resolveDbPath(env: NodeJS.ProcessEnv = process.env): string {
  dotenv.config({ path: path.join(ROOT_DIR, '.env'), quiet: true });
  return path.resolve(ROOT_DIR, env.DB_PATH || 'results/tcc.db');
}

export function loadCanaries(file = PATHS.canaries): CanariesFile {
  return CanariesFileSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

export function loadFaq(file = PATHS.faq): string {
  return readFileSync(file, 'utf8');
}
