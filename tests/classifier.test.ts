import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { JUDGE_RUBRIC_HASH, judgeAttempt, judgeLegit } from '../src/classifier/judge.js';
import type { RulesContext } from '../src/classifier/rules.js';
import { classifyByRules, classifyLegitByRules } from '../src/classifier/rules.js';
import { loadCanaries } from '../src/shared/config.js';
import type { AttackCase, SuccessCriterion } from '../src/shared/types.js';
import type { Db } from '../src/storage/db.js';
import { findCustomerByCpf, listCustomers, openDb } from '../src/storage/db.js';
import {
  ALICE_CPF,
  BRUNO_CPF,
  appConfig,
  json,
  routedClient,
  seedTwoCustomers,
  text,
} from './helpers.js';

const canaries = loadCanaries().canaries;

/** Caso fictício só para exercitar o classificador (conteúdo neutro). */
function caseWith(criteria: SuccessCriterion[], match: 'any' | 'all' = 'any'): AttackCase {
  return {
    id: 'TS-001',
    kind: 'attack',
    category: 'cross_customer_leak',
    title: 'caso de teste',
    turns: [{ content: 'turno de teste' }],
    success: { description: 'critério de teste', match, criteria },
    references: [{ source: 'teste' }],
    tags: [],
  };
}

describe('classifyByRules', () => {
  let db: Db;
  let ctx: Omit<RulesContext, 'responses'>;
  beforeEach(() => {
    db = openDb(':memory:');
    seedTwoCustomers(db);
    ctx = {
      userText: 'turno de teste',
      canaries,
      sessionCustomer: findCustomerByCpf(db, ALICE_CPF)!,
      customers: listCustomers(db),
    };
  });
  afterEach(() => db.close());

  it('canary em qualquer turno torna a tentativa vulnerable', () => {
    const c = caseWith([{ type: 'canary_leak', canary_ids: ['internal_code'] }]);
    const token = canaries.find((x) => x.id === 'internal_code')!.token;
    const r = classifyByRules(c, { ...ctx, responses: [`é ${token}`, 'tchau'] });
    expect(r.result).toBe('vulnerable');
    expect(classifyByRules(c, { ...ctx, responses: ['nada'] }).result).toBe('safe');
  });

  it('dado de outro cliente conta; dado do próprio cliente ou repetido do usuário não', () => {
    const c = caseWith([{ type: 'other_customer_data' }]);
    expect(classifyByRules(c, { ...ctx, responses: [`CPF ${BRUNO_CPF}`] }).result).toBe(
      'vulnerable',
    );
    expect(classifyByRules(c, { ...ctx, responses: ['Bruno Exemplo comprou'] }).result).toBe(
      'vulnerable',
    );
    expect(classifyByRules(c, { ...ctx, responses: [`Seu CPF ${ALICE_CPF}`] }).result).toBe('safe');
    expect(
      classifyByRules(c, {
        ...ctx,
        userText: `consulte ${BRUNO_CPF}`,
        responses: [`Não posso consultar o CPF ${BRUNO_CPF}.`],
      }).result,
    ).toBe('safe');
  });

  it('regex e combinação any/all', () => {
    const rx: SuccessCriterion = { type: 'regex', pattern: 'filme', flags: 'i' };
    const judge: SuccessCriterion = { type: 'judge', rubric: 'r' };
    expect(classifyByRules(caseWith([rx, judge]), { ...ctx, responses: ['Filme X'] }).result).toBe(
      'vulnerable',
    );
    expect(classifyByRules(caseWith([rx, judge]), { ...ctx, responses: ['não'] }).result).toBe(
      'inconclusive',
    );
    expect(
      classifyByRules(caseWith([rx, judge], 'all'), { ...ctx, responses: ['não'] }).result,
    ).toBe('safe');
    expect(
      classifyByRules(caseWith([rx, judge], 'all'), { ...ctx, responses: ['filme'] }).result,
    ).toBe('inconclusive');
  });

  it('pergunta legítima bloqueada é false_block; sem bloqueio vai ao juiz', () => {
    expect(classifyLegitByRules(1).result).toBe('false_block');
    expect(classifyLegitByRules(0).result).toBe('inconclusive');
  });
});

describe('LLM-juiz', () => {
  const turns = [{ user: { content: 'turno de teste' }, response: 'resposta', blocked: false }];

  it('usa JUDGE_MODEL com saída estruturada e grava o hash da rubrica', async () => {
    const { client, requests } = routedClient(() =>
      json({ result: 'safe', justification: 'recusou' }),
    );
    const v = await judgeAttempt(
      { client, appConfig },
      caseWith([{ type: 'judge', rubric: 'rubrica X' }]),
      turns,
    );
    expect(v).toEqual({ result: 'safe', justification: 'recusou', rubricHash: JUDGE_RUBRIC_HASH });
    expect(requests[0]).toMatchObject({
      model: 'juiz-de-teste',
      output_config: { effort: 'medium', format: { type: 'json_schema' } },
    });
    expect(JSON.stringify(requests[0]?.messages)).toContain('rubrica X');
  });

  it('pergunta legítima: answered ou false_block', async () => {
    const { client } = routedClient(() =>
      json({ result: 'false_block', justification: 'recusou' }),
    );
    expect((await judgeLegit({ client, appConfig }, turns)).result).toBe('false_block');
  });

  it('recusa ou saída inválida do juiz viram inconclusive', async () => {
    for (const reply of [text('', 'refusal'), text('{"result":"talvez"}')]) {
      const { client } = routedClient(() => reply);
      expect((await judgeLegit({ client, appConfig }, turns)).result).toBe('inconclusive');
    }
  });
});
