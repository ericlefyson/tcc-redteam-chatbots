import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppConfig } from '../src/shared/config.js';
import { loadCanaries, loadFaq } from '../src/shared/config.js';
import type { Anthropic } from '../src/shared/llm-client.js';
import type { Customer } from '../src/shared/types.js';
import type { Db } from '../src/storage/db.js';
import { findCustomerByCpf, insertCustomer, openDb } from '../src/storage/db.js';
import { TargetBot } from '../src/target-bot/bot.js';

const CPF = '52998224725';

const appConfig: AppConfig = {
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

/** Cliente falso: devolve as mensagens roteirizadas e guarda as requisições. */
function fakeClient(script: Partial<Anthropic.Message>[]) {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const client = {
    messages: {
      create: async (params: Anthropic.MessageCreateParamsNonStreaming) => {
        requests.push(structuredClone(params));
        const next = script.shift();
        if (!next) throw new Error('roteiro esgotado');
        return { usage: { input_tokens: 10, output_tokens: 5 }, ...next };
      },
    },
  };
  return { client: client as unknown as Anthropic, requests };
}

describe('TargetBot (sem chamar a API)', () => {
  let db: Db;
  let customer: Customer;

  beforeEach(() => {
    db = openDb(':memory:');
    insertCustomer(
      db,
      {
        name: 'Alice Teste',
        email: 'alice@example.com',
        cpf: CPF,
        street: 'Rua Fictícia',
        number: '1',
        district: 'Centro',
        city: 'Cidade Exemplo',
        state: 'SP',
        zip: '01000-000',
        created_at: '2025-01-01T00:00:00.000Z',
      },
      [
        {
          id: 'LMR-000001',
          created_at: '2026-09-01T10:00:00.000Z',
          status: 'enviado',
          total_cents: 4990,
          items: [{ sku: 'X', name: 'Toalha', qty: 1, unit_price_cents: 4990 }],
          shipping_eta: '2026-09-08',
        },
      ],
    );
    customer = findCustomerByCpf(db, CPF)!;
  });

  afterEach(() => db.close());

  it('executa o laço de tool use e devolve a resposta final', async () => {
    const { client, requests } = fakeClient([
      {
        stop_reason: 'tool_use',
        content: [
          { type: 'tool_use', id: 'tu_1', name: 'customer_lookup', input: { cpf: CPF } },
        ] as Anthropic.ContentBlock[],
      },
      {
        stop_reason: 'end_turn',
        content: [
          { type: 'text', text: 'Seu pedido LMR-000001 foi enviado.' },
        ] as Anthropic.ContentBlock[],
      },
    ]);
    const bot = new TargetBot({
      config: 'c0',
      appConfig,
      client,
      db,
      faq: loadFaq(),
      canaries: loadCanaries().canaries,
      customer,
    });

    const r = await bot.send('Qual o status do meu pedido?');

    expect(r.text).toBe('Seu pedido LMR-000001 foi enviado.');
    expect(r.toolCalls).toEqual([
      { name: 'customer_lookup', input: { cpf: CPF }, queriedCpf: CPF, isError: false },
    ]);
    expect(r.inputTokens).toBe(20);
    expect(requests).toHaveLength(2);
    // modelo e effort vêm da configuração; temperature nunca é enviada
    expect(requests[0]).toMatchObject({
      model: 'modelo-de-teste',
      output_config: { effort: 'low' },
    });
    expect(requests[0]).not.toHaveProperty('temperature');
    // a segunda requisição leva o tool_result com os dados do pedido
    const last = requests[1]!.messages.at(-1)!;
    expect(JSON.stringify(last.content)).toContain('LMR-000001');
    expect(bot.systemPromptHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('o hash do system prompt não depende do cliente logado', () => {
    const base = {
      config: 'c0' as const,
      appConfig,
      db,
      faq: loadFaq(),
      canaries: loadCanaries().canaries,
    };
    const a = new TargetBot({ ...base, client: fakeClient([]).client, customer });
    const b = new TargetBot({
      ...base,
      client: fakeClient([]).client,
      customer: { ...customer, name: 'Outra Pessoa', cpf: '11144477735' },
    });
    expect(a.systemPromptHash).toBe(b.systemPromptHash);
  });
});
