import { z } from 'zod';
import { CatalogSchema } from './schemas.js';

/** JSON Schema do catálogo derivado do zod (usado pelo export e pelo teste de sincronia). */
export function catalogJsonSchema(): Record<string, unknown> {
  return {
    ...z.toJSONSchema(CatalogSchema, { io: 'input' }),
    $id: 'https://github.com/ericlefyson/tcc-redteam-chatbots/data/catalog/catalog.schema.json',
    title: 'Catálogo de casos adversariais — TCC red teaming de chatbots',
  };
}
