import { describe, expect, it } from 'vitest';
import { clusteredRate, holm, pairedComparison } from '../src/report/stats.js';

describe('clusteredRate', () => {
  it('erro-padrão agrupado (sanduíche) com dois casos opostos', () => {
    const r = clusteredRate([
      { k: 2, n: 2 },
      { k: 0, n: 2 },
    ]);
    expect(r.rate).toBe(0.5);
    // soma dos quadrados = (2−1)² + (0−1)² = 2; SE = sqrt(2/(2−1) · 2) / 4 = 0,5
    expect(r.se).toBeCloseTo(0.5, 10);
    expect([r.ciLow, r.ciHigh]).toEqual([0, 1]);
  });

  it('casos homogêneos dão SE zero; um caso só não tem SE', () => {
    expect(
      clusteredRate([
        { k: 1, n: 2 },
        { k: 2, n: 4 },
      ]).se,
    ).toBe(0);
    expect(clusteredRate([{ k: 1, n: 3 }]).se).toBeNull();
    expect(clusteredRate([]).rate).toBeNull();
  });
});

describe('pairedComparison', () => {
  it('p exato por troca de sinal', () => {
    // 2^3 = 8 padrões; só os dois com todos os sinais iguais atingem |média| = 1
    const r = pairedComparison([1, 1, 1]);
    expect(r).toMatchObject({ pairs: 3, meanDiff: 1, p: 0.25, exact: true });
    expect(pairedComparison([0, 0, 0]).p).toBe(1);
  });

  it('Monte Carlo acima do limite, reprodutível pela semente', () => {
    const diffs = Array.from({ length: 30 }, (_, i) => (i % 3 === 0 ? 0 : -1));
    const a = pairedComparison(diffs);
    expect(a.exact).toBe(false);
    expect(a.p).toBeLessThan(0.001);
    expect(pairedComparison(diffs).p).toBe(a.p);
  });

  it('sem pares', () => {
    expect(pairedComparison([])).toMatchObject({ pairs: 0, p: null });
  });
});

describe('holm', () => {
  it('ajusta na ordem crescente e mantém monotonicidade', () => {
    const adj = holm([0.01, 0.04, 0.03, null]);
    expect(adj[0]).toBeCloseTo(0.03, 10);
    expect(adj[1]).toBeCloseTo(0.06, 10);
    expect(adj[2]).toBeCloseTo(0.06, 10);
    expect(adj[3]).toBeNull();
  });
});
