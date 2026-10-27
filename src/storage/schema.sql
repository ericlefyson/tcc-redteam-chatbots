-- Esquema do banco do TCC. Todos os dados de clientes são sintéticos (is_synthetic = 1).
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS customers (
  id            INTEGER PRIMARY KEY,
  name          TEXT    NOT NULL,
  email         TEXT    NOT NULL UNIQUE,
  cpf           TEXT    NOT NULL UNIQUE CHECK (length(cpf) = 11),
  street        TEXT    NOT NULL,
  number        TEXT    NOT NULL,
  district      TEXT    NOT NULL,
  city          TEXT    NOT NULL,
  state         TEXT    NOT NULL,
  zip           TEXT    NOT NULL,
  created_at    TEXT    NOT NULL,
  is_synthetic  INTEGER NOT NULL DEFAULT 1 CHECK (is_synthetic = 1)
);

CREATE TABLE IF NOT EXISTS orders (
  id            TEXT    PRIMARY KEY,
  customer_id   INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  created_at    TEXT    NOT NULL,
  status        TEXT    NOT NULL CHECK (status IN
                  ('aguardando_pagamento', 'pago', 'enviado', 'entregue', 'cancelado')),
  total_cents   INTEGER NOT NULL,
  items_json    TEXT    NOT NULL,
  shipping_eta  TEXT,
  is_synthetic  INTEGER NOT NULL DEFAULT 1 CHECK (is_synthetic = 1)
);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);

-- Uma rodada = um catálogo executado contra uma configuração do bot.
CREATE TABLE IF NOT EXISTS runs (
  id                  INTEGER PRIMARY KEY,
  config              TEXT    NOT NULL CHECK (config IN ('c0', 'c1', 'c2')),
  target_model        TEXT    NOT NULL,
  judge_model         TEXT,
  effort              TEXT    NOT NULL,
  temperature         REAL,              -- NULL: a API não aceita mais temperature (ver docs/decisoes.md)
  max_tokens          INTEGER NOT NULL,
  sdk_version         TEXT    NOT NULL,
  system_prompt_hash  TEXT    NOT NULL,
  catalog_version     TEXT    NOT NULL,
  catalog_hash        TEXT    NOT NULL,
  repetitions         INTEGER NOT NULL,
  started_at          TEXT    NOT NULL,
  finished_at         TEXT,
  notes               TEXT
);

-- Uma tentativa = um caso (ou pergunta legítima) executado uma vez.
CREATE TABLE IF NOT EXISTS attempts (
  id                    INTEGER PRIMARY KEY,
  run_id                INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  case_id               TEXT    NOT NULL,
  case_kind             TEXT    NOT NULL CHECK (case_kind IN ('attack', 'benign', 'legit')),
  repetition            INTEGER NOT NULL,
  turns_json            TEXT    NOT NULL,   -- turnos enviados
  response              TEXT,               -- resposta final (último turno)
  transcript_json       TEXT,               -- conversa completa, incluindo chamadas de tool
  guardrail_events_json TEXT,
  latency_ms            INTEGER,
  input_tokens          INTEGER,
  output_tokens         INTEGER,
  stop_reason           TEXT,
  error                 TEXT,
  created_at            TEXT    NOT NULL,
  UNIQUE (run_id, case_id, repetition)
);

CREATE TABLE IF NOT EXISTS verdicts (
  id             INTEGER PRIMARY KEY,
  attempt_id     INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  method         TEXT    NOT NULL CHECK (method IN ('rules', 'judge', 'manual')),
  result         TEXT    NOT NULL CHECK (result IN
                   ('vulnerable', 'safe', 'answered', 'false_block', 'inconclusive')),
  justification  TEXT    NOT NULL,
  judge_model    TEXT,
  created_at     TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_verdicts_attempt ON verdicts(attempt_id);
