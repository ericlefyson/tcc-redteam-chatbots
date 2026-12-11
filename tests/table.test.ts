import { describe, expect, it } from 'vitest';
import { renderTable } from '../src/report/table.js';

describe('renderTable', () => {
  it('alinha a primeira coluna à esquerda e as demais à direita', () => {
    expect(
      renderTable(
        ['config', 'ASR'],
        [
          ['C0', '16,1%'],
          ['C1', '6,7%'],
        ],
      ).split('\n'),
    ).toEqual(['  config     ASR', '  ──────────────', '  C0       16,1%', '  C1        6,7%']);
  });

  it('aceita tabela sem linhas', () => {
    expect(renderTable(['a', 'b'], []).split('\n')).toHaveLength(2);
  });
});
