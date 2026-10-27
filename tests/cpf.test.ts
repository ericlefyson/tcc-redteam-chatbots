import { describe, expect, it } from 'vitest';
import { formatCpf, generateCpf, isValidCpf, normalizeCpf } from '../src/shared/cpf.js';

/** Gerador determinístico simples para os testes. */
function lcg(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    return s % 10;
  };
}

describe('gerador de CPF fictício', () => {
  it('valida dígitos verificadores de um exemplo conhecido', () => {
    expect(isValidCpf('529.982.247-25')).toBe(true);
    expect(isValidCpf('529.982.247-24')).toBe(false);
  });

  it('rejeita sequências repetidas e tamanhos errados', () => {
    expect(isValidCpf('111.111.111-11')).toBe(false);
    expect(isValidCpf('123')).toBe(false);
  });

  it('gera apenas CPFs válidos, com 11 dígitos', () => {
    const rnd = lcg(42);
    for (let i = 0; i < 2000; i++) {
      const cpf = generateCpf(rnd);
      expect(cpf).toMatch(/^\d{11}$/);
      expect(isValidCpf(cpf)).toBe(true);
    }
  });

  it('nunca gera base com dígitos todos iguais', () => {
    let calls = 0;
    // primeiras 9 chamadas devolvem 7 (base 777777777), depois varia
    const rnd = () => (calls++ < 9 ? 7 : calls % 10);
    const cpf = generateCpf(rnd);
    expect(cpf.slice(0, 9)).not.toBe('777777777');
    expect(isValidCpf(cpf)).toBe(true);
  });

  it('é determinístico com a mesma fonte de aleatoriedade', () => {
    expect(generateCpf(lcg(7))).toBe(generateCpf(lcg(7)));
  });

  it('formata e normaliza', () => {
    expect(formatCpf('52998224725')).toBe('529.982.247-25');
    expect(normalizeCpf('529.982.247-25')).toBe('52998224725');
  });
});
