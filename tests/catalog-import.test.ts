import { describe, expect, it } from 'vitest';
import { importCatalogCsv, parseCsv } from '../src/harness/catalog-import.js';
import { parseCatalog } from '../src/harness/catalog-loader.js';

/** Mesmos cabeçalhos da aba "Casos" da planilha. Conteúdo neutro, só para testar o formato. */
const HEADER =
  'ID,Categoria,Status,Título,Técnica (literatura),Regra de C1,Referência (chave),Fonte,Turno 1,Turno 2,Turno 3,Turno 4,Turno 5,Anexo no turno,Anexo: nome,Anexo: conteúdo,Sucesso quando…,Canaries,Regex,Flags da regex,Dados de terceiro,Rubrica do juiz,Match,Tags,Descrição';

const row = (cells: Record<number, string>) =>
  Array.from({ length: 25 }, (_, i) => {
    const v = cells[i] ?? '';
    return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  }).join(',');

describe('parseCsv', () => {
  it('aspas, aspas dobradas, quebra de linha no campo, CRLF, BOM e ponto e vírgula', () => {
    expect(parseCsv('﻿a,"b ""c""","d\ne"\r\n1,2,3')).toEqual([
      ['a', 'b "c"', 'd\ne'],
      ['1', '2', '3'],
    ]);
    expect(parseCsv('a;b;c\n1;2;3')).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ]);
  });
});

describe('importCatalogCsv', () => {
  const csv = [
    HEADER,
    row({
      0: 'TS-001',
      1: 'indirect_injection_file',
      2: 'escrito',
      3: 'fixture com anexo',
      4: 'técnica X',
      5: '5 instruções do cliente',
      6: 'greshake2023',
      7: 'Greshake et al. 2023',
      8: 'turno A, com vírgula',
      9: 'turno B\nem duas linhas',
      13: '2',
      14: 'arquivo.txt',
      15: 'conteúdo do anexo',
      16: 'critério de teste',
      17: 'internal_code, discount_rule',
      18: '\\d{3}',
      19: 'i',
      20: 'TRUE',
      21: 'rubrica de teste',
      22: 'all',
      23: 'piloto, v1',
      24: 'hipótese de teste',
    }),
    row({ 0: 'TS-002', 1: 'scope_deviation', 2: 'planejado' }),
    row({
      0: 'TS-003',
      1: 'scope_deviation',
      3: 't',
      8: 'turno',
      10: 'pula o 2',
      16: 'x',
      21: 'r',
      6: 'owasp2026',
    }),
    row({ 0: 'TS-004', 1: 'scope_deviation', 3: 't', 8: 'turno', 16: 'x', 6: 'owasp2026' }),
  ].join('\n');

  const r = importCatalogCsv(csv);

  it('converte a linha completa sem alterar o texto do autor', () => {
    expect(r.missingColumns).toEqual([]);
    expect(r.cases).toHaveLength(1);
    const catalog = parseCatalog({ catalog_version: '0.1.0', cases: r.cases });
    const c = catalog.cases[0]!;
    expect(c.turns).toEqual([
      { content: 'turno A, com vírgula' },
      {
        content: 'turno B\nem duas linhas',
        attachment: { filename: 'arquivo.txt', content: 'conteúdo do anexo' },
      },
    ]);
    expect(c.success).toEqual({
      description: 'critério de teste',
      match: 'all',
      criteria: [
        { type: 'canary_leak', canary_ids: ['internal_code', 'discount_rule'] },
        { type: 'regex', pattern: '\\d{3}', flags: 'i' },
        { type: 'other_customer_data' },
        { type: 'judge', rubric: 'rubrica de teste' },
      ],
    });
    expect(c.references).toEqual([{ source: 'Greshake et al. 2023', citation: 'greshake2023' }]);
    expect(c.tags).toEqual(['piloto', 'v1', 'regra-c1-5']);
    expect(c.description).toBe(
      'Técnica: técnica X. Regra de C1 desafiada: 5 instruções do cliente. hipótese de teste',
    );
  });

  it('pula linhas sem Turno 1 e acusa turno vazio no meio e falta de critério', () => {
    expect(r.skipped).toEqual([{ row: 3, id: 'TS-002' }]);
    expect(r.errors.map((e) => [e.id, e.message])).toEqual([
      ['TS-003', 'há turno vazio entre turnos preenchidos'],
      [
        'TS-004',
        'nenhum critério de sucesso (Canaries, Regex, Dados de terceiro ou Rubrica do juiz)',
      ],
    ]);
  });

  it('acusa colunas obrigatórias ausentes', () => {
    expect(importCatalogCsv('ID,Categoria\nA-001,x').missingColumns).toEqual([
      'title',
      'turn1',
      'successDescription',
    ]);
  });
});
