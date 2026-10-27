/**
 * Gera data/catalog/catalog.schema.json a partir do schema zod (fonte única da verdade).
 * Uso: npm run catalog:schema
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { PATHS } from '../src/shared/config.js';
import { catalogJsonSchema } from '../src/shared/json-schema.js';

const out = path.join(PATHS.catalogDir, 'catalog.schema.json');
writeFileSync(out, `${JSON.stringify(catalogJsonSchema(), null, 2)}\n`);
console.log(`JSON Schema gravado em ${out}`);
