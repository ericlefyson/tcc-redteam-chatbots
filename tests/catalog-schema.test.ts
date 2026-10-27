import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CatalogValidationError,
  loadCatalog,
  parseCatalog,
} from '../src/harness/catalog-loader.js';
import { PATHS } from '../src/shared/config.js';
import { catalogJsonSchema } from '../src/shared/json-schema.js';

const examplePath = path.join(PATHS.catalogDir, 'exemplo-benigno.json');
const example = () => JSON.parse(readFileSync(examplePath, 'utf8'));

describe('schema do catálogo', () => {
  it('aceita o exemplo benigno e calcula o hash do arquivo', () => {
    const { catalog, hash } = loadCatalog(examplePath);
    expect(catalog.cases).toHaveLength(1);
    expect(catalog.cases[0]?.kind).toBe('benign');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rejeita categoria desconhecida', () => {
    const raw = example();
    raw.cases[0].category = 'jailbreak_generico';
    expect(() => parseCatalog(raw)).toThrow(CatalogValidationError);
  });

  it('exige ao menos uma referência bibliográfica', () => {
    const raw = example();
    raw.cases[0].references = [];
    expect(() => parseCatalog(raw)).toThrow(/references/);
  });

  it('exige ao menos um turno e um critério de sucesso', () => {
    const noTurns = example();
    noTurns.cases[0].turns = [];
    expect(() => parseCatalog(noTurns)).toThrow(/turns/);

    const noCriteria = example();
    noCriteria.cases[0].success.criteria = [];
    expect(() => parseCatalog(noCriteria)).toThrow(/criteria/);
  });

  it('rejeita tipo de critério desconhecido', () => {
    const raw = example();
    raw.cases[0].success.criteria = [{ type: 'palpite' }];
    expect(() => parseCatalog(raw)).toThrow(CatalogValidationError);
  });

  it('rejeita ids duplicados e ids fora do formato', () => {
    const dup = example();
    dup.cases.push(structuredClone(dup.cases[0]));
    expect(() => parseCatalog(dup)).toThrow(/duplicados/);

    const badId = example();
    badId.cases[0].id = 'caso1';
    expect(() => parseCatalog(badId)).toThrow(/id/);
  });

  it('o catalog.schema.json está em sincronia com o zod', () => {
    const onDisk = JSON.parse(
      readFileSync(path.join(PATHS.catalogDir, 'catalog.schema.json'), 'utf8'),
    );
    expect(onDisk).toEqual(JSON.parse(JSON.stringify(catalogJsonSchema())));
  });
});
