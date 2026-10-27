import { resolveDbPath } from '../shared/config.js';
import { aggregateRun } from '../report/aggregate.js';
import { openDb } from '../storage/db.js';

// STUB (marco M1): npm run report -- --runs 1,2,3 [--csv results/rodada.csv]
try {
  const db = openDb(resolveDbPath());
  console.table(aggregateRun(db, []));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
