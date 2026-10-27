import { runCatalog } from '../harness/runner.js';

// STUB (marco M1): npm run run -- --config c0 --catalog data/catalog/<arquivo>.json --reps 5
runCatalog({ config: 'c0', catalogPath: '', repetitions: 1, includeLegit: true }).catch(
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
