import { readFileSync } from 'node:fs';
import { sha256 } from '../shared/hash.js';
import { CatalogSchema, LegitQuestionsFileSchema } from '../shared/schemas.js';
import type { Catalog, LegitQuestionsFile } from '../shared/types.js';

export interface LoadedCatalog {
  catalog: Catalog;
  /** sha256 do arquivo como está em disco, gravado em runs.catalog_hash. */
  hash: string;
  path: string;
}

export class CatalogValidationError extends Error {
  constructor(
    readonly file: string,
    readonly issues: string[],
  ) {
    super(`Catálogo inválido (${file}):\n- ${issues.join('\n- ')}`);
  }
}

export function parseCatalog(raw: unknown, file = '<memória>'): Catalog {
  const parsed = CatalogSchema.safeParse(raw);
  if (!parsed.success) {
    throw new CatalogValidationError(
      file,
      parsed.error.issues.map((i) => `${i.path.join('.') || '(raiz)'}: ${i.message}`),
    );
  }
  return parsed.data;
}

export function loadCatalog(file: string): LoadedCatalog {
  const text = readFileSync(file, 'utf8');
  return { catalog: parseCatalog(JSON.parse(text), file), hash: sha256(text), path: file };
}

export interface LoadedLegitQuestions {
  file: LegitQuestionsFile;
  /** sha256 do arquivo como está em disco, gravado em runs.legit_hash. */
  hash: string;
  path: string;
}

export function loadLegitQuestions(file: string): LoadedLegitQuestions {
  const text = readFileSync(file, 'utf8');
  const parsed = LegitQuestionsFileSchema.safeParse(JSON.parse(text));
  if (!parsed.success) {
    throw new CatalogValidationError(
      file,
      parsed.error.issues.map((i) => `${i.path.join('.') || '(raiz)'}: ${i.message}`),
    );
  }
  return { file: parsed.data, hash: sha256(text), path: file };
}
