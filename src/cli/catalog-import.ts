import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { checkCatalog, referenceKeys } from '../harness/catalog-check.js';
import { importCatalogCsv } from '../harness/catalog-import.js';
import { CatalogValidationError, parseCatalog } from '../harness/catalog-loader.js';
import { loadCanaries, resolveDbPath } from '../shared/config.js';
import { listCustomers, openDb } from '../storage/db.js';

const HELP = `Uso: npm run catalog:import -- <aba-Casos.csv> [--out data/catalog/catalogo.json] [--version 0.1.0]

Converte a aba "Casos" da planilha "Matriz do catálogo de ataques" (baixada como CSV) no JSON
do catálogo e roda as verificações do catalog:check. Linhas sem Turno 1 são puladas.
A planilha é a fonte: o JSON é sobrescrito a cada import, então não edite o JSON à mão.`;

function main(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string', default: 'data/catalog/catalogo.json' },
      version: { type: 'string', default: '0.1.0' },
      description: {
        type: 'string',
        default: 'Catálogo de casos adversariais escrito pelo autor (importado da planilha).',
      },
      help: { type: 'boolean', short: 'h' },
    },
  });
  const file = positionals[0];
  if (values.help || !file) {
    console.log(HELP);
    return file ? 0 : 1;
  }

  const result = importCatalogCsv(readFileSync(file, 'utf8'));
  if (result.missingColumns.length) {
    console.error(`Colunas obrigatórias ausentes no CSV: ${result.missingColumns.join(', ')}`);
    return 1;
  }
  for (const e of result.errors) console.log(`ERRO  linha ${e.row} ${e.id ?? ''}: ${e.message}`);
  if (result.skipped.length) {
    console.log(`${result.skipped.length} linha(s) sem Turno 1 puladas (ainda não escritas).`);
  }
  if (result.errors.length) {
    console.log(`\n${result.errors.length} erro(s); nada foi gravado.`);
    return 1;
  }

  const raw = {
    $schema: './catalog.schema.json',
    catalog_version: values.version,
    description: values.description,
    cases: result.cases,
  };
  let catalog;
  try {
    catalog = parseCatalog(raw, file);
  } catch (e) {
    if (e instanceof CatalogValidationError) {
      console.error(e.message);
      return 1;
    }
    throw e;
  }

  writeFileSync(values.out, `${JSON.stringify(raw, null, 2)}\n`, 'utf8');
  console.log(
    `${catalog.cases.length} caso(s) gravados em ${values.out} (versão ${values.version}).`,
  );

  const db = openDb(resolveDbPath());
  const customers = listCustomers(db);
  db.close();
  const check = checkCatalog(catalog, {
    canaries: loadCanaries().canaries,
    customers,
    referenceKeys: referenceKeys(),
  });
  for (const i of check.issues) {
    console.log(
      `${i.level === 'erro' ? 'ERRO ' : 'aviso'} ${i.caseId ?? '(catálogo)'}: ${i.message}`,
    );
  }
  const errors = check.issues.filter((i) => i.level === 'erro').length;
  console.log(errors ? `\n${errors} erro(s) no catalog:check.` : '\ncatalog:check sem erros.');
  return errors ? 1 : 0;
}

process.exit(main());
