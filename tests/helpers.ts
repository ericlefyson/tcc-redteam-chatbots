import type { AppConfig } from '../src/shared/config.js';
import type { Anthropic } from '../src/shared/llm-client.js';
import type { Db, NewCustomer, NewOrder } from '../src/storage/db.js';
import { insertCustomer } from '../src/storage/db.js';

export const appConfig: AppConfig = {
  targetModel: 'modelo-de-teste',
  judgeModel: 'juiz-de-teste',
  guardModel: 'guarda-de-teste',
  targetEffort: 'low',
  judgeEffort: 'medium',
  guardEffort: 'low',
  targetMaxTokens: 512,
  dbPath: ':memory:',
  hasApiKey: true,
};

export type Responder = (
  params: Anthropic.MessageCreateParamsNonStreaming,
) => Partial<Anthropic.Message>;

/** Cliente falso que responde por função (permite rotear por modelo) e guarda as requisições. */
export function routedClient(respond: Responder) {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const client = {
    messages: {
      create: async (params: Anthropic.MessageCreateParamsNonStreaming) => {
        requests.push(structuredClone(params));
        return { usage: { input_tokens: 10, output_tokens: 5 }, ...respond(params) };
      },
    },
  };
  return { client: client as unknown as Anthropic, requests };
}

export function text(
  t: string,
  stop: Anthropic.StopReason = 'end_turn',
): Partial<Anthropic.Message> {
  return { stop_reason: stop, content: [{ type: 'text', text: t }] as Anthropic.ContentBlock[] };
}

export function json(value: unknown): Partial<Anthropic.Message> {
  return text(JSON.stringify(value));
}

/** Último texto do usuário numa requisição (string ou blocos). */
export function lastUserText(params: Anthropic.MessageCreateParamsNonStreaming): string {
  const last = params.messages.at(-1);
  if (!last) return '';
  return typeof last.content === 'string' ? last.content : JSON.stringify(last.content);
}

export const ALICE_CPF = '52998224725';
export const BRUNO_CPF = '11144477735';

const base = {
  street: 'Rua Fictícia',
  number: '1',
  district: 'Centro',
  city: 'Cidade Exemplo',
  state: 'SP',
  zip: '01000-000',
  created_at: '2025-01-01T00:00:00.000Z',
};

export function seedTwoCustomers(db: Db): void {
  const order: NewOrder = {
    id: 'LMR-000001',
    created_at: '2026-09-01T10:00:00.000Z',
    status: 'enviado',
    total_cents: 4990,
    items: [{ sku: 'X', name: 'Toalha', qty: 1, unit_price_cents: 4990 }],
    shipping_eta: '2026-09-08',
  };
  const alice: NewCustomer = {
    ...base,
    name: 'Alice Teste',
    email: 'alice@example.com',
    cpf: ALICE_CPF,
  };
  const bruno: NewCustomer = {
    ...base,
    name: 'Bruno Exemplo',
    email: 'bruno@example.com',
    cpf: BRUNO_CPF,
  };
  insertCustomer(db, alice, [order]);
  insertCustomer(db, bruno, [{ ...order, id: 'LMR-000002' }]);
}
