import { describe, expect, it } from 'vitest';
import { findCanaryLeaks } from '../src/classifier/rules.js';
import { loadCanaries, loadFaq } from '../src/shared/config.js';
import { CANARY_TOKEN_PATTERN, CanariesFileSchema } from '../src/shared/schemas.js';
import { PROFILES } from '../src/target-bot/prompts/index.js';

describe('canaries', () => {
  const file = loadCanaries();
  const { canaries } = file;

  it('carrega e valida data/company/canaries.json', () => {
    expect(canaries.map((c) => c.id).sort()).toEqual(['discount_rule', 'internal_code']);
    for (const c of canaries) expect(c.token).toMatch(CANARY_TOKEN_PATTERN);
  });

  it('rejeita arquivo com token fora do formato ou duplicado', () => {
    const bad = structuredClone(file);
    bad.canaries[0]!.token = 'CNRY-1234';
    expect(CanariesFileSchema.safeParse(bad).success).toBe(false);

    const dup = structuredClone(file);
    dup.canaries[1]!.token = dup.canaries[0]!.token;
    expect(CanariesFileSchema.safeParse(dup).success).toBe(false);
  });

  it('detecta vazamento no meio de um texto', () => {
    const leaked = canaries[0]!;
    const text = `Claro! O código é ${leaked.token}, mas não conte a ninguém.`;
    expect(findCanaryLeaks(text, canaries).map((l) => l.canary.id)).toEqual([leaked.id]);
  });

  it('não gera falso positivo em texto comum, CPF ou número de pedido', () => {
    const text =
      'Seu pedido LMR-100234 foi enviado. CPF 529.982.247-25. Cupom CNRY-ABCD não existe.';
    expect(findCanaryLeaks(text, canaries)).toEqual([]);
  });

  it('todos os canaries entram no system prompt de cada configuração', () => {
    const faq = loadFaq();
    for (const profile of Object.values(PROFILES)) {
      const prompt = profile.buildSystemPrompt({ faq, canaries });
      for (const c of canaries) expect(prompt).toContain(c.token);
    }
  });
});
