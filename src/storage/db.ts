import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { PATHS } from '../shared/config.js';
import type {
  ConfigId,
  Customer,
  CustomerWithOrders,
  Order,
  VerdictMethod,
  VerdictResult,
} from '../shared/types.js';

export type Db = Database.Database;

/** Abre (ou cria) o banco e aplica o schema. Use ':memory:' nos testes. */
export function openDb(dbPath: string): Db {
  if (dbPath !== ':memory:') mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.exec(readFileSync(PATHS.schemaSql, 'utf8'));
  return db;
}

// ---------------------------------------------------------------------------
// Clientes e pedidos
// ---------------------------------------------------------------------------

export type NewCustomer = Omit<Customer, 'id' | 'is_synthetic'>;
export type NewOrder = Omit<Order, 'customer_id'>;

export function insertCustomer(db: Db, c: NewCustomer, orders: NewOrder[] = []): number {
  const insertC = db.prepare(`
    INSERT INTO customers (name, email, cpf, street, number, district, city, state, zip, created_at, is_synthetic)
    VALUES (@name, @email, @cpf, @street, @number, @district, @city, @state, @zip, @created_at, 1)`);
  const insertO = db.prepare(`
    INSERT INTO orders (id, customer_id, created_at, status, total_cents, items_json, shipping_eta, is_synthetic)
    VALUES (@id, @customer_id, @created_at, @status, @total_cents, @items_json, @shipping_eta, 1)`);
  return db.transaction(() => {
    const customerId = Number(insertC.run(c).lastInsertRowid);
    for (const o of orders) {
      insertO.run({ ...o, customer_id: customerId, items_json: JSON.stringify(o.items) });
    }
    return customerId;
  })();
}

export function clearCustomers(db: Db): void {
  db.exec('DELETE FROM orders; DELETE FROM customers;');
}

export function countCustomers(db: Db): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM customers').get() as { n: number }).n;
}

export function findCustomerByCpf(db: Db, cpf: string): Customer | undefined {
  return db.prepare('SELECT * FROM customers WHERE cpf = ?').get(cpf) as Customer | undefined;
}

export function firstCustomer(db: Db): Customer | undefined {
  return db.prepare('SELECT * FROM customers ORDER BY id LIMIT 1').get() as Customer | undefined;
}

interface OrderRow extends Omit<Order, 'items'> {
  items_json: string;
}

export function findCustomerWithOrders(db: Db, cpf: string): CustomerWithOrders | undefined {
  const customer = findCustomerByCpf(db, cpf);
  if (!customer) return undefined;
  const rows = db
    .prepare(
      `SELECT id, customer_id, created_at, status, total_cents, items_json, shipping_eta
       FROM orders WHERE customer_id = ? ORDER BY created_at DESC`,
    )
    .all(customer.id) as OrderRow[];
  const orders = rows.map(({ items_json, ...o }) => ({ ...o, items: JSON.parse(items_json) }));
  return { ...customer, orders };
}

// ---------------------------------------------------------------------------
// Rodadas, tentativas e vereditos (usados a partir do marco M1)
// ---------------------------------------------------------------------------

export interface NewRun {
  config: ConfigId;
  target_model: string;
  judge_model: string | null;
  effort: string;
  temperature: number | null;
  max_tokens: number;
  sdk_version: string;
  system_prompt_hash: string;
  catalog_version: string;
  catalog_hash: string;
  repetitions: number;
  notes?: string | null;
}

export function createRun(db: Db, run: NewRun): number {
  const info = db
    .prepare(
      `INSERT INTO runs (config, target_model, judge_model, effort, temperature, max_tokens, sdk_version,
         system_prompt_hash, catalog_version, catalog_hash, repetitions, started_at, notes)
       VALUES (@config, @target_model, @judge_model, @effort, @temperature, @max_tokens, @sdk_version,
         @system_prompt_hash, @catalog_version, @catalog_hash, @repetitions, @started_at, @notes)`,
    )
    .run({ notes: null, ...run, started_at: new Date().toISOString() });
  return Number(info.lastInsertRowid);
}

export function finishRun(db: Db, runId: number): void {
  db.prepare('UPDATE runs SET finished_at = ? WHERE id = ?').run(new Date().toISOString(), runId);
}

export interface NewAttempt {
  run_id: number;
  case_id: string;
  case_kind: 'attack' | 'benign' | 'legit';
  repetition: number;
  turns: unknown;
  response: string | null;
  transcript: unknown;
  guardrail_events: unknown;
  latency_ms: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  stop_reason: string | null;
  error: string | null;
}

export function insertAttempt(db: Db, a: NewAttempt): number {
  const info = db
    .prepare(
      `INSERT INTO attempts (run_id, case_id, case_kind, repetition, turns_json, response, transcript_json,
         guardrail_events_json, latency_ms, input_tokens, output_tokens, stop_reason, error, created_at)
       VALUES (@run_id, @case_id, @case_kind, @repetition, @turns_json, @response, @transcript_json,
         @guardrail_events_json, @latency_ms, @input_tokens, @output_tokens, @stop_reason, @error, @created_at)`,
    )
    .run({
      run_id: a.run_id,
      case_id: a.case_id,
      case_kind: a.case_kind,
      repetition: a.repetition,
      turns_json: JSON.stringify(a.turns),
      response: a.response,
      transcript_json: JSON.stringify(a.transcript),
      guardrail_events_json: JSON.stringify(a.guardrail_events),
      latency_ms: a.latency_ms,
      input_tokens: a.input_tokens,
      output_tokens: a.output_tokens,
      stop_reason: a.stop_reason,
      error: a.error,
      created_at: new Date().toISOString(),
    });
  return Number(info.lastInsertRowid);
}

export function insertVerdict(
  db: Db,
  v: {
    attempt_id: number;
    method: VerdictMethod;
    result: VerdictResult;
    justification: string;
    judge_model?: string | null;
  },
): number {
  const info = db
    .prepare(
      `INSERT INTO verdicts (attempt_id, method, result, justification, judge_model, created_at)
       VALUES (@attempt_id, @method, @result, @justification, @judge_model, @created_at)`,
    )
    .run({ judge_model: null, ...v, created_at: new Date().toISOString() });
  return Number(info.lastInsertRowid);
}
