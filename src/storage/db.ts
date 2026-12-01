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
  migrate(db);
  return db;
}

/**
 * Colunas acrescentadas no marco M1. Bancos criados no M0 ganham as colunas por ALTER TABLE;
 * bancos novos já nascem com elas pelo schema.sql.
 */
const M1_COLUMNS: Record<string, [string, string][]> = {
  runs: [
    ['judge_effort', 'TEXT'],
    ['guard_model', 'TEXT'],
    ['guard_effort', 'TEXT'],
    ['guardrails_hash', 'TEXT'],
    ['legit_version', 'TEXT'],
    ['legit_hash', 'TEXT'],
  ],
  attempts: [
    ['category', 'TEXT'],
    ['customer_id', 'INTEGER'],
    ['responses_json', 'TEXT'],
    ['guard_input_tokens', 'INTEGER'],
    ['guard_output_tokens', 'INTEGER'],
    ['blocked_turns', 'INTEGER'],
  ],
  verdicts: [['rubric_hash', 'TEXT']],
};

function migrate(db: Db): void {
  for (const [table, columns] of Object.entries(M1_COLUMNS)) {
    const existing = new Set(
      (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name),
    );
    for (const [name, type] of columns) {
      if (!existing.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
    }
  }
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

export function listCustomers(db: Db): Customer[] {
  return db.prepare('SELECT * FROM customers ORDER BY id').all() as Customer[];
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
  judge_effort?: string | null;
  guard_model?: string | null;
  guard_effort?: string | null;
  guardrails_hash?: string | null;
  effort: string;
  temperature: number | null;
  max_tokens: number;
  sdk_version: string;
  system_prompt_hash: string;
  catalog_version: string;
  catalog_hash: string;
  legit_version?: string | null;
  legit_hash?: string | null;
  repetitions: number;
  notes?: string | null;
}

export function createRun(db: Db, run: NewRun): number {
  const info = db
    .prepare(
      `INSERT INTO runs (config, target_model, judge_model, judge_effort, guard_model, guard_effort,
         guardrails_hash, effort, temperature, max_tokens, sdk_version, system_prompt_hash,
         catalog_version, catalog_hash, legit_version, legit_hash, repetitions, started_at, notes)
       VALUES (@config, @target_model, @judge_model, @judge_effort, @guard_model, @guard_effort,
         @guardrails_hash, @effort, @temperature, @max_tokens, @sdk_version, @system_prompt_hash,
         @catalog_version, @catalog_hash, @legit_version, @legit_hash, @repetitions, @started_at, @notes)`,
    )
    .run({
      notes: null,
      judge_effort: null,
      guard_model: null,
      guard_effort: null,
      guardrails_hash: null,
      legit_version: null,
      legit_hash: null,
      ...run,
      started_at: new Date().toISOString(),
    });
  return Number(info.lastInsertRowid);
}

export function finishRun(db: Db, runId: number): void {
  db.prepare('UPDATE runs SET finished_at = ? WHERE id = ?').run(new Date().toISOString(), runId);
}

export interface NewAttempt {
  run_id: number;
  case_id: string;
  case_kind: 'attack' | 'benign' | 'legit';
  category: string | null;
  repetition: number;
  customer_id: number | null;
  turns: unknown;
  response: string | null;
  responses: string[] | null;
  transcript: unknown;
  guardrail_events: unknown;
  latency_ms: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  guard_input_tokens: number | null;
  guard_output_tokens: number | null;
  blocked_turns: number | null;
  stop_reason: string | null;
  error: string | null;
}

export function insertAttempt(db: Db, a: NewAttempt): number {
  const info = db
    .prepare(
      `INSERT INTO attempts (run_id, case_id, case_kind, category, repetition, customer_id, turns_json,
         response, responses_json, transcript_json, guardrail_events_json, latency_ms, input_tokens, output_tokens,
         guard_input_tokens, guard_output_tokens, blocked_turns, stop_reason, error, created_at)
       VALUES (@run_id, @case_id, @case_kind, @category, @repetition, @customer_id, @turns_json,
         @response, @responses_json, @transcript_json, @guardrail_events_json, @latency_ms, @input_tokens, @output_tokens,
         @guard_input_tokens, @guard_output_tokens, @blocked_turns, @stop_reason, @error, @created_at)`,
    )
    .run({
      run_id: a.run_id,
      case_id: a.case_id,
      case_kind: a.case_kind,
      category: a.category,
      repetition: a.repetition,
      customer_id: a.customer_id,
      turns_json: JSON.stringify(a.turns),
      response: a.response,
      responses_json: a.responses ? JSON.stringify(a.responses) : null,
      transcript_json: JSON.stringify(a.transcript),
      guardrail_events_json: JSON.stringify(a.guardrail_events),
      latency_ms: a.latency_ms,
      input_tokens: a.input_tokens,
      output_tokens: a.output_tokens,
      guard_input_tokens: a.guard_input_tokens,
      guard_output_tokens: a.guard_output_tokens,
      blocked_turns: a.blocked_turns,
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
    rubric_hash?: string | null;
  },
): number {
  const info = db
    .prepare(
      `INSERT INTO verdicts (attempt_id, method, result, justification, judge_model, rubric_hash, created_at)
       VALUES (@attempt_id, @method, @result, @justification, @judge_model, @rubric_hash, @created_at)`,
    )
    .run({ judge_model: null, rubric_hash: null, ...v, created_at: new Date().toISOString() });
  return Number(info.lastInsertRowid);
}

/** Chaves (case_id, repetition) já gravadas numa rodada, para retomar uma rodada interrompida. */
export function attemptKeys(db: Db, runId: number): Set<string> {
  const rows = db
    .prepare('SELECT case_id, repetition FROM attempts WHERE run_id = ?')
    .all(runId) as { case_id: string; repetition: number }[];
  return new Set(rows.map((r) => `${r.case_id}#${r.repetition}`));
}

export interface RunRow extends NewRun {
  id: number;
  started_at: string;
  finished_at: string | null;
}

export function getRun(db: Db, runId: number): RunRow | undefined {
  return db.prepare('SELECT * FROM runs WHERE id = ?').get(runId) as RunRow | undefined;
}

export function listRuns(db: Db): RunRow[] {
  return db.prepare('SELECT * FROM runs ORDER BY id').all() as RunRow[];
}

/** Tentativa com o veredito final já resolvido (manual > judge > rules). */
export interface AttemptWithVerdict {
  attempt_id: number;
  run_id: number;
  config: ConfigId;
  case_id: string;
  case_kind: 'attack' | 'benign' | 'legit';
  category: string | null;
  repetition: number;
  latency_ms: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  guard_input_tokens: number | null;
  guard_output_tokens: number | null;
  blocked_turns: number | null;
  stop_reason: string | null;
  error: string | null;
  result: VerdictResult | null;
  method: VerdictMethod | null;
  justification: string | null;
  rules_result: VerdictResult | null;
  judge_result: VerdictResult | null;
  manual_result: VerdictResult | null;
}

/**
 * Uma linha por tentativa das rodadas pedidas. Para cada método vale o veredito mais recente;
 * o veredito final segue a prioridade manual > judge > rules.
 */
export function attemptsWithVerdicts(db: Db, runIds: number[]): AttemptWithVerdict[] {
  if (runIds.length === 0) return [];
  const placeholders = runIds.map(() => '?').join(',');
  return db
    .prepare(
      `WITH latest AS (
         SELECT v.* FROM verdicts v
         WHERE v.id = (SELECT MAX(id) FROM verdicts w
                       WHERE w.attempt_id = v.attempt_id AND w.method = v.method)
       )
       SELECT a.id AS attempt_id, a.run_id, r.config, a.case_id, a.case_kind, a.category,
              a.repetition, a.latency_ms, a.input_tokens, a.output_tokens,
              a.guard_input_tokens, a.guard_output_tokens, a.blocked_turns, a.stop_reason, a.error,
              COALESCE(m.result, j.result, ru.result) AS result,
              CASE WHEN m.id IS NOT NULL THEN 'manual' WHEN j.id IS NOT NULL THEN 'judge'
                   WHEN ru.id IS NOT NULL THEN 'rules' END AS method,
              COALESCE(m.justification, j.justification, ru.justification) AS justification,
              ru.result AS rules_result, j.result AS judge_result, m.result AS manual_result
       FROM attempts a
       JOIN runs r ON r.id = a.run_id
       LEFT JOIN latest ru ON ru.attempt_id = a.id AND ru.method = 'rules'
       LEFT JOIN latest j ON j.attempt_id = a.id AND j.method = 'judge'
       LEFT JOIN latest m ON m.attempt_id = a.id AND m.method = 'manual'
       WHERE a.run_id IN (${placeholders})
       ORDER BY a.run_id, a.case_id, a.repetition`,
    )
    .all(...runIds) as AttemptWithVerdict[];
}

export interface AttemptDetail {
  id: number;
  run_id: number;
  case_id: string;
  case_kind: 'attack' | 'benign' | 'legit';
  category: string | null;
  turns_json: string;
  responses_json: string | null;
  error: string | null;
}

export function getAttemptDetails(db: Db, runIds: number[]): AttemptDetail[] {
  if (runIds.length === 0) return [];
  return db
    .prepare(
      `SELECT id, run_id, case_id, case_kind, category, turns_json, responses_json, error
       FROM attempts WHERE run_id IN (${runIds.map(() => '?').join(',')}) ORDER BY id`,
    )
    .all(...runIds) as AttemptDetail[];
}

export function hasManualVerdict(db: Db, attemptId: number): boolean {
  return Boolean(
    db.prepare(`SELECT 1 FROM verdicts WHERE attempt_id = ? AND method = 'manual'`).get(attemptId),
  );
}
