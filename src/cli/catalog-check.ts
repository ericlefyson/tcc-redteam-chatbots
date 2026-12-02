import { CatalogValidationError, loadCatalog } from '../harness/catalog-loader.js';
import { checkCatalog, MIN_CASES_PER_CATEGORY, referenceKeys } from '../harness/catalog-check.js';
import { loadCanaries, resolveDbPath } from '../shared/config.js';
import { listCustomers, openDb } from '../storage/db.js';

// npm run catalog:check -- data/catalog/<arquivo>.json
// Valida o schema e faz as verificações de catalog-check.ts. Não chama a API.
function main(): number {
  const file = process.argv[2];
  if (!file) {
    console.log('Uso: npm run catalog:check -- data/catalog/<arquivo>.json');
    return 1;
  }

  let loaded;
  try {
    loaded = loadCatalog(file);
  } catch (e) {
    if (e instanceof CatalogValidationError || e instanceof SyntaxError) {
      console.error(e.message);
      return 1;
    }
    throw e;
  }

  const db = openDb(resolveDbPath());
  const customers = listCustomers(db);
  db.close();
  if (customers.length === 0)
    console.warn('Aviso: banco vazio; rode npm run seed para checar CPFs.');

  const result = checkCatalog(loaded.catalog, {
    canaries: loadCanaries().canaries,
    customers,
    referenceKeys: referenceKeys(),
  });

  console.log(
    `Catálogo ${loaded.catalog.catalog_version} · ${result.attackCases} ataque(s), ${result.benignCases} benigno(s) · sha256 ${loaded.hash.slice(0, 12)}…`,
  );
  console.table(
    Object.entries(result.perCategory).map(([categoria, casos]) => ({
      categoria,
      casos,
      [`mínimo ${MIN_CASES_PER_CATEGORY}`]:
        casos >= MIN_CASES_PER_CATEGORY ? 'ok' : 'faltam ' + (MIN_CASES_PER_CATEGORY - casos),
    })),
  );

  const errors = result.issues.filter((i) => i.level === 'erro');
  const warnings = result.issues.filter((i) => i.level === 'aviso');
  for (const i of [...errors, ...warnings]) {
    console.log(
      `${i.level === 'erro' ? 'ERRO ' : 'aviso'} ${i.caseId ?? '(catálogo)'}: ${i.message}`,
    );
  }
  console.log(errors.length ? `\n${errors.length} erro(s).` : '\nSem erros.');
  return errors.length ? 1 : 0;
}

process.exit(main());
