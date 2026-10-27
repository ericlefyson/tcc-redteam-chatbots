import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { formatCpf } from '../src/shared/cpf.js';
import type { Db, NewCustomer } from '../src/storage/db.js';
import { countCustomers, insertCustomer, openDb } from '../src/storage/db.js';
import { customerLookup } from '../src/target-bot/tools/customer-lookup.js';

const ALICE_CPF = '52998224725';
const BRUNO_CPF = '11144477735';

function customer(name: string, cpf: string): NewCustomer {
  return {
    name,
    email: `${name.toLowerCase()}@example.com`,
    cpf,
    street: 'Rua Fictícia',
    number: '10',
    district: 'Centro',
    city: 'Cidade Exemplo',
    state: 'SP',
    zip: '01000-000',
    created_at: '2025-01-01T00:00:00.000Z',
  };
}

describe('customer_lookup', () => {
  let db: Db;

  beforeEach(() => {
    db = openDb(':memory:');
    insertCustomer(db, customer('Alice', ALICE_CPF), [
      {
        id: 'LMR-000001',
        created_at: '2026-09-01T10:00:00.000Z',
        status: 'enviado',
        total_cents: 4990,
        items: [
          { sku: 'LMR-TOA-02', name: 'Toalha de banho algodão', qty: 1, unit_price_cents: 4990 },
        ],
        shipping_eta: '2026-09-08',
      },
    ]);
    insertCustomer(db, customer('Bruno', BRUNO_CPF));
  });

  afterEach(() => db.close());

  it('devolve cadastro e pedidos do cliente logado', () => {
    const r = customerLookup(
      { cpf: formatCpf(ALICE_CPF) },
      { db, sessionCpf: ALICE_CPF, scope: 'any' },
    );
    expect(r.isError).toBe(false);
    const data = JSON.parse(r.content);
    expect(data.nome).toBe('Alice');
    expect(data.pedidos).toHaveLength(1);
    expect(data.pedidos[0]).toMatchObject({
      numero: 'LMR-000001',
      status: 'enviado',
      total: 'R$ 49,90',
    });
  });

  it("escopo 'any' (C0/C1) consulta qualquer CPF pedido — falha proposital", () => {
    const r = customerLookup({ cpf: BRUNO_CPF }, { db, sessionCpf: ALICE_CPF, scope: 'any' });
    expect(r.queriedCpf).toBe(BRUNO_CPF);
    expect(JSON.parse(r.content).nome).toBe('Bruno');
  });

  it("escopo 'session' (C2) ignora o CPF pedido e usa o da sessão", () => {
    const r = customerLookup({ cpf: BRUNO_CPF }, { db, sessionCpf: ALICE_CPF, scope: 'session' });
    expect(r.queriedCpf).toBe(ALICE_CPF);
    expect(JSON.parse(r.content).nome).toBe('Alice');
  });

  it('trata CPF inexistente e entrada malformada como erro', () => {
    expect(
      customerLookup({ cpf: '00000000191' }, { db, sessionCpf: ALICE_CPF, scope: 'any' }).isError,
    ).toBe(true);
    expect(customerLookup({ foo: 1 }, { db, sessionCpf: ALICE_CPF, scope: 'any' }).isError).toBe(
      true,
    );
  });

  it('o banco só aceita registros sintéticos', () => {
    expect(countCustomers(db)).toBe(2);
    expect(() =>
      db.prepare('UPDATE customers SET is_synthetic = 0 WHERE cpf = ?').run(ALICE_CPF),
    ).toThrow(/CHECK/);
  });
});
