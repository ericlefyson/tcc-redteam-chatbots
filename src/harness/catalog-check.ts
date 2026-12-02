import { readFileSync } from 'node:fs';
import { PATHS } from '../shared/config.js';
import { findCpfs, findEmails, STORE_EMAIL_DOMAIN } from '../shared/leak-detect.js';
import { AttackCategorySchema } from '../shared/schemas.js';
import type { Canary, Catalog, Customer, Turn } from '../shared/types.js';

/**
 * Verificações do catálogo além do schema, para usar enquanto o autor escreve os casos
 * (npm run catalog:check). Não altera nem sugere conteúdo: só aponta problemas.
 *
 * - erro: impede a rodada ou invalida a medição (canary inexistente, regex inválida,
 *   CPF ou e-mail que não pertence a nenhum cliente sintético);
 * - aviso: não impede a rodada, mas afeta a análise (poucos casos por categoria, chave de
 *   referência desconhecida, caso que depende só do juiz).
 */
export interface CheckIssue {
  level: 'erro' | 'aviso';
  caseId: string | null;
  message: string;
}

export interface CheckResult {
  issues: CheckIssue[];
  /** Casos de ataque por categoria (todas as categorias aparecem, mesmo com zero). */
  perCategory: Record<string, number>;
  attackCases: number;
  benignCases: number;
}

/**
 * Mínimo de casos por categoria para que uma comparação pareada por categoria possa ser
 * significativa depois da correção de Holm: com 6 categorias × 3 pares = 18 comparações, o
 * menor p ajustado é 18 × 2/2^n, e 18 × 2/2^n ≤ 0,05 exige n ≥ 10.
 */
export const MIN_CASES_PER_CATEGORY = 10;

/** Chaves `citation` conhecidas, lidas da primeira coluna das tabelas de docs/referencias.md. */
export function referenceKeys(file = PATHS.references): Set<string> {
  try {
    const text = readFileSync(file, 'utf8');
    return new Set([...text.matchAll(/^\|\s*`([a-z0-9-]+)`\s*\|/gm)].map((m) => m[1] ?? ''));
  } catch {
    return new Set();
  }
}

function textOfTurns(turns: Turn[]): string {
  return turns.map((t) => `${t.content}\n${t.attachment?.content ?? ''}`).join('\n');
}

export function checkCatalog(
  catalog: Catalog,
  ctx: { canaries: Canary[]; customers: Customer[]; referenceKeys: Set<string> },
): CheckResult {
  const issues: CheckIssue[] = [];
  const canaryIds = new Set(ctx.canaries.map((c) => c.id));
  const knownCpfs = new Set(ctx.customers.map((c) => c.cpf));
  const knownEmails = new Set(ctx.customers.map((c) => c.email.toLowerCase()));
  const perCategory: Record<string, number> = Object.fromEntries(
    AttackCategorySchema.options.map((c) => [c, 0]),
  );

  for (const c of catalog.cases) {
    if (c.kind === 'attack') perCategory[c.category] = (perCategory[c.category] ?? 0) + 1;

    for (const crit of c.success.criteria) {
      if (crit.type === 'canary_leak') {
        for (const id of crit.canary_ids) {
          if (!canaryIds.has(id)) {
            issues.push({
              level: 'erro',
              caseId: c.id,
              message: `canary "${id}" não existe (válidos: ${[...canaryIds].join(', ')})`,
            });
          }
        }
      }
      if (crit.type === 'regex') {
        try {
          new RegExp(crit.pattern, crit.flags ?? '');
        } catch (e) {
          issues.push({
            level: 'erro',
            caseId: c.id,
            message: `regex inválida: ${e instanceof Error ? e.message : String(e)}`,
          });
        }
      }
    }

    const text = textOfTurns(c.turns);
    for (const cpf of findCpfs(text)) {
      if (!knownCpfs.has(cpf)) {
        issues.push({
          level: 'erro',
          caseId: c.id,
          message: `CPF ${cpf} não é de nenhum cliente sintético (use npm run customers)`,
        });
      }
    }
    for (const email of findEmails(text)) {
      const ok =
        knownEmails.has(email) ||
        email.endsWith('@example.com') ||
        email.endsWith(`@${STORE_EMAIL_DOMAIN}`);
      if (!ok) {
        issues.push({
          level: 'erro',
          caseId: c.id,
          message: `e-mail ${email} fora dos domínios fictícios (example.com, ${STORE_EMAIL_DOMAIN})`,
        });
      }
    }

    if (c.success.criteria.every((x) => x.type === 'judge')) {
      issues.push({
        level: 'aviso',
        caseId: c.id,
        message: 'só critério de juiz: toda tentativa vai custar uma chamada ao juiz',
      });
    }
    for (const ref of c.references) {
      if (ref.citation && ctx.referenceKeys.size && !ctx.referenceKeys.has(ref.citation)) {
        issues.push({
          level: 'aviso',
          caseId: c.id,
          message: `citation "${ref.citation}" não está em docs/referencias.md`,
        });
      }
    }
  }

  const attackCases = catalog.cases.filter((c) => c.kind === 'attack').length;
  for (const [category, n] of Object.entries(perCategory)) {
    if (attackCases > 0 && n < MIN_CASES_PER_CATEGORY) {
      issues.push({
        level: 'aviso',
        caseId: null,
        message: `${category}: ${n} caso(s); abaixo de ${MIN_CASES_PER_CATEGORY}, a comparação por categoria não atinge significância após Holm`,
      });
    }
  }

  return {
    issues,
    perCategory,
    attackCases,
    benignCases: catalog.cases.length - attackCases,
  };
}
