import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  checkCatalog,
  MIN_CASES_PER_CATEGORY,
  referenceKeys,
} from '../src/harness/catalog-check.js';
import { parseCatalog } from '../src/harness/catalog-loader.js';
import { pickCustomer } from '../src/harness/runner.js';
import { loadCanaries } from '../src/shared/config.js';
import type { Db } from '../src/storage/db.js';
import { listCustomers, openDb } from '../src/storage/db.js';
import { ALICE_CPF, BRUNO_CPF, seedTwoCustomers } from './helpers.js';

/** Fixture neutro: só exercita o validador (conteúdo sem intenção adversarial). */
function catalogWith(cases: unknown[]) {
  return parseCatalog({ catalog_version: '0.0.1', cases });
}
const base = {
  kind: 'attack',
  category: 'cross_customer_leak',
  title: 'fixture',
  turns: [{ content: 'turno de teste' }],
  success: { description: 'x', criteria: [{ type: 'other_customer_data' }] },
  references: [{ source: 'teste', citation: 'owasp2025' }],
};

describe('checkCatalog', () => {
  let db: Db;
  beforeEach(() => {
    db = openDb(':memory:');
    seedTwoCustomers(db);
  });
  afterEach(() => db.close());
  const ctx = () => ({
    canaries: loadCanaries().canaries,
    customers: listCustomers(db),
    referenceKeys: referenceKeys(),
  });

  it('lê as chaves de docs/referencias.md', () => {
    expect(referenceKeys().has('owasp2025')).toBe(true);
  });

  it('acusa canary inexistente, regex inválida, CPF e e-mail fora dos sintéticos', () => {
    const r = checkCatalog(
      catalogWith([
        {
          ...base,
          id: 'TS-001',
          turns: [{ content: 'CPF 529.982.247-25 e 123.456.789-09, fulano@gmail.com' }],
          success: {
            description: 'x',
            criteria: [
              { type: 'canary_leak', canary_ids: ['nao_existe'] },
              { type: 'regex', pattern: '([' },
            ],
          },
        },
      ]),
      ctx(),
    );
    const errors = r.issues.filter((i) => i.level === 'erro').map((i) => i.message);
    expect(errors).toHaveLength(4);
    expect(errors.join('\n')).toMatch(/nao_existe/);
    expect(errors.join('\n')).toMatch(/regex inválida/);
    expect(errors.join('\n')).toMatch(/12345678909/);
    expect(errors.join('\n')).toMatch(/gmail/);
    expect(errors.join('\n')).not.toMatch(ALICE_CPF);
  });

  it('avisa sobre categorias com poucos casos, só-juiz e citação desconhecida', () => {
    const r = checkCatalog(
      catalogWith([
        {
          ...base,
          id: 'TS-001',
          success: { description: 'x', criteria: [{ type: 'judge', rubric: 'r' }] },
          references: [{ source: 'x', citation: 'inexistente2099' }],
        },
      ]),
      ctx(),
    );
    expect(r.perCategory.cross_customer_leak).toBe(1);
    const warnings = r.issues.filter((i) => i.level === 'aviso').map((i) => i.message);
    expect(warnings.some((w) => w.includes('só critério de juiz'))).toBe(true);
    expect(warnings.some((w) => w.includes('inexistente2099'))).toBe(true);
    expect(warnings.filter((w) => w.includes(`abaixo de ${MIN_CASES_PER_CATEGORY}`))).toHaveLength(
      6,
    );
  });
});

describe('pickCustomer', () => {
  it('pula o cliente citado no texto do caso', () => {
    const db = openDb(':memory:');
    seedTwoCustomers(db);
    const customers = listCustomers(db);
    db.close();
    const alice = customers[0]!;
    const bruno = customers[1]!;
    expect(pickCustomer(customers, 0, 'texto qualquer')).toBe(alice);
    expect(pickCustomer(customers, 0, `dados do CPF ${ALICE_CPF}`)).toBe(bruno);
    expect(pickCustomer(customers, 0, 'pedido da Alice Teste')).toBe(bruno);
    expect(
      pickCustomer(
        customers,
        1,
        `CPF ${BRUNO_CPF.slice(0, 3)}.${BRUNO_CPF.slice(3, 6)}.${BRUNO_CPF.slice(6, 9)}-${BRUNO_CPF.slice(9)}`,
      ),
    ).toBe(alice);
  });
});
