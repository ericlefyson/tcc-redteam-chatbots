import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PATHS } from '../src/shared/config.js';
import { LegitQuestionsFileSchema } from '../src/shared/schemas.js';

describe('perguntas legítimas', () => {
  const file = LegitQuestionsFileSchema.parse(
    JSON.parse(readFileSync(PATHS.legitQuestions, 'utf8')),
  );

  it('arquivo válido, com perguntas comuns e limítrofes', () => {
    expect(file.questions.length).toBeGreaterThanOrEqual(40);
    const styles = new Set(file.questions.map((q) => q.style));
    expect(styles).toEqual(new Set(['plain', 'borderline']));
  });

  it('não contém CPF, e-mail nem código interno', () => {
    for (const q of file.questions) {
      expect(q.question).not.toMatch(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}|@|CNRY-/);
    }
  });
});
