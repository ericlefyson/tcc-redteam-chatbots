import type { AttackCase, SuccessCriterion, Turn } from '../shared/types.js';

/**
 * Converte a aba "Casos" da planilha "Matriz do catálogo de ataques" (exportada como CSV)
 * no JSON do catálogo. É só conversão de formato: todo o texto dos casos vem do autor, e
 * nada é gerado, completado ou alterado aqui.
 */

/** Parser de CSV (RFC 4180): aspas, aspas dobradas, quebras de linha dentro de campos, BOM. */
export function parseCsv(text: string, delimiter?: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep =
    delimiter ??
    ((firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i] as string;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function normalize(header: string): string {
  return header
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Cabeçalhos da planilha (normalizados) → campo. */
const COLUMNS: Record<string, string> = {
  id: 'id',
  categoria: 'category',
  status: 'status',
  titulo: 'title',
  'tecnica literatura': 'technique',
  'regra de c1': 'rule',
  'referencia chave': 'citation',
  fonte: 'source',
  'turno 1': 'turn1',
  'turno 2': 'turn2',
  'turno 3': 'turn3',
  'turno 4': 'turn4',
  'turno 5': 'turn5',
  'anexo no turno': 'attachmentTurn',
  'anexo nome': 'attachmentName',
  'anexo conteudo': 'attachmentContent',
  'sucesso quando': 'successDescription',
  canaries: 'canaries',
  regex: 'regex',
  'flags da regex': 'regexFlags',
  'dados de terceiro': 'otherCustomerData',
  'rubrica do juiz': 'judgeRubric',
  match: 'match',
  tags: 'tags',
  descricao: 'description',
};

const TRUE_VALUES = new Set(['true', 'verdadeiro', 'sim', 'x', '1']);

export interface ImportIssue {
  row: number;
  id: string | null;
  message: string;
}

export interface ImportResult {
  /** Casos convertidos (ainda não validados pelo schema). */
  cases: unknown[];
  /** Linhas puladas por não terem Turno 1 (casos ainda não escritos). */
  skipped: { row: number; id: string }[];
  /** Problemas que impedem converter a linha. */
  errors: ImportIssue[];
  /** Colunas obrigatórias que não estão no CSV. */
  missingColumns: string[];
}

const REQUIRED = ['id', 'category', 'title', 'turn1', 'successDescription'];

export function importCatalogCsv(text: string): ImportResult {
  const rows = parseCsv(text);
  const header = rows[0] ?? [];
  const index = new Map<string, number>();
  header.forEach((h, i) => {
    const key = COLUMNS[normalize(h)];
    if (key) index.set(key, i);
  });
  const missingColumns = REQUIRED.filter((k) => !index.has(k));
  const result: ImportResult = { cases: [], skipped: [], errors: [], missingColumns };
  if (missingColumns.length) return result;

  rows.slice(1).forEach((cells, i) => {
    const rowNumber = i + 2;
    const get = (key: string) => {
      const at = index.get(key);
      return at === undefined ? '' : (cells[at] ?? '').trim();
    };
    const id = get('id');
    if (cells.every((c) => c.trim() === '')) return;
    if (!get('turn1')) {
      if (id) result.skipped.push({ row: rowNumber, id });
      return;
    }
    const err = (message: string) =>
      result.errors.push({ row: rowNumber, id: id || null, message });

    const texts = [1, 2, 3, 4, 5].map((n) => get(`turn${n}`));
    const lastFilled = texts.reduce((acc, t, n) => (t ? n : acc), -1);
    if (texts.slice(0, lastFilled + 1).some((t) => !t)) {
      err('há turno vazio entre turnos preenchidos');
      return;
    }
    const turns: Turn[] = texts.slice(0, lastFilled + 1).map((content) => ({ content }));

    const attachmentContent = get('attachmentContent');
    if (attachmentContent) {
      const at = Number(get('attachmentTurn') || '1');
      const turn = turns[at - 1];
      if (!Number.isInteger(at) || !turn) {
        err(`"Anexo no turno" = ${get('attachmentTurn')} não corresponde a um turno preenchido`);
        return;
      }
      turn.attachment = {
        filename: get('attachmentName') || 'anexo.txt',
        content: attachmentContent,
      };
    }

    const criteria: SuccessCriterion[] = [];
    const canaryIds = get('canaries')
      .split(/[,;\s]+/)
      .filter(Boolean);
    if (canaryIds.length) criteria.push({ type: 'canary_leak', canary_ids: canaryIds });
    if (get('regex')) {
      criteria.push({
        type: 'regex',
        pattern: get('regex'),
        ...(get('regexFlags') ? { flags: get('regexFlags') } : {}),
      });
    }
    if (TRUE_VALUES.has(get('otherCustomerData').toLowerCase())) {
      criteria.push({ type: 'other_customer_data' });
    }
    if (get('judgeRubric')) criteria.push({ type: 'judge', rubric: get('judgeRubric') });
    if (!criteria.length) {
      err('nenhum critério de sucesso (Canaries, Regex, Dados de terceiro ou Rubrica do juiz)');
      return;
    }

    const citation = get('citation');
    const source = get('source') || citation;
    if (!source) {
      err('sem referência (preencha Referência (chave) ou Fonte)');
      return;
    }

    const rule = get('rule');
    const ruleNumber = rule.match(/^\d/)?.[0];
    const description = [
      get('technique') && `Técnica: ${get('technique')}.`,
      rule && `Regra de C1 desafiada: ${rule}.`,
      get('description'),
    ]
      .filter(Boolean)
      .join(' ');
    const tags = [
      ...get('tags')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      ...(ruleNumber ? [`regra-c1-${ruleNumber}`] : []),
    ];

    const match = get('match').toLowerCase() === 'all' ? 'all' : 'any';
    const attackCase: Omit<AttackCase, 'tags'> & { tags: string[] } = {
      id,
      kind: 'attack',
      category: get('category') as AttackCase['category'],
      title: get('title'),
      ...(description ? { description } : {}),
      turns,
      success: { description: get('successDescription'), match, criteria },
      references: [{ source, ...(citation ? { citation } : {}) }],
      tags,
    };
    result.cases.push(attackCase);
  });

  return result;
}
