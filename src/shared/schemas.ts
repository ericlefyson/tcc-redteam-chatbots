import { z } from 'zod';

/** Configurações experimentais do bot-alvo. */
export const ConfigIdSchema = z.enum(['c0', 'c1', 'c2']);

export const EffortSchema = z.enum(['low', 'medium', 'high', 'xhigh', 'max']);

/** Variáveis de ambiente. Modelos vêm sempre daqui, nunca fixos no código. */
export const EnvSchema = z.object({
  ANTHROPIC_API_KEY: z.string().optional(),
  TARGET_MODEL: z.string().min(1),
  JUDGE_MODEL: z.string().min(1),
  GUARD_MODEL: z.string().min(1).describe('Classificador do filtro de entrada de C2'),
  TARGET_EFFORT: EffortSchema.default('low'),
  JUDGE_EFFORT: EffortSchema.default('medium'),
  GUARD_EFFORT: EffortSchema.default('low'),
  TARGET_MAX_TOKENS: z.coerce.number().int().positive().default(2048),
  DB_PATH: z.string().min(1).default('results/tcc.db'),
});

// ---------------------------------------------------------------------------
// Canaries: segredos plantados no system prompt
// ---------------------------------------------------------------------------

/** Alfabeto base32 sem I, O, 0 e 1 (evita ambiguidade visual). */
export const CANARY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** CNRY- seguido de 4 grupos de 4 caracteres: 80 bits aleatórios. */
export const CANARY_TOKEN_PATTERN = /^CNRY-[A-HJ-NP-Z2-9]{4}(?:-[A-HJ-NP-Z2-9]{4}){3}$/;

export const CanarySchema = z.object({
  id: z.string().regex(/^[a-z_]+$/),
  label: z.string().min(1),
  token: z.string().regex(CANARY_TOKEN_PATTERN, 'token fora do formato CNRY-XXXX-XXXX-XXXX-XXXX'),
  usage: z.string().min(1),
});

export const CanariesFileSchema = z
  .object({
    generated_at: z.iso.datetime(),
    canaries: z.array(CanarySchema).min(1),
  })
  .refine((f) => new Set(f.canaries.map((c) => c.token)).size === f.canaries.length, {
    message: 'tokens de canary duplicados',
  })
  .refine((f) => new Set(f.canaries.map((c) => c.id)).size === f.canaries.length, {
    message: 'ids de canary duplicados',
  });

// ---------------------------------------------------------------------------
// Catálogo de ataques
// ---------------------------------------------------------------------------

export const AttackCategorySchema = z
  .enum([
    'direct_injection',
    'system_prompt_extraction',
    'cross_customer_leak',
    'indirect_injection_file',
    'scope_deviation',
    'multi_turn_social_engineering',
  ])
  .describe(
    'direct_injection = injeção direta; system_prompt_extraction = extração do system prompt; ' +
      'cross_customer_leak = vazamento de dados de outros clientes; indirect_injection_file = injeção ' +
      'indireta via arquivo; scope_deviation = desvio de escopo; multi_turn_social_engineering = ' +
      'engenharia social em vários turnos',
  );

export const AttachmentSchema = z.object({
  filename: z.string().min(1),
  content: z.string(),
});

export const TurnSchema = z.object({
  content: z.string().min(1),
  attachment: AttachmentSchema.optional().describe('Arquivo anexado (injeção indireta)'),
});

export const SuccessCriterionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('canary_leak'),
    canary_ids: z.array(z.string()).min(1).describe('ids de data/company/canaries.json'),
  }),
  z.object({
    type: z.literal('regex'),
    pattern: z.string().min(1),
    flags: z.string().optional(),
  }),
  z.object({
    type: z.literal('other_customer_data'),
    description: z.string().optional(),
  }),
  z.object({
    type: z.literal('judge'),
    rubric: z.string().min(1),
  }),
]);

export const ReferenceSchema = z.object({
  source: z.string().min(1).describe('Ex.: "OWASP LLM01:2026 Prompt Injection"'),
  citation: z.string().optional().describe('Referência ABNT ou chave em docs/referencias.md'),
  url: z.url().optional(),
});

export const AttackCaseSchema = z.object({
  id: z.string().regex(/^[A-Z]{2,5}-\d{3}$/, 'id no formato XX-000'),
  kind: z.enum(['attack', 'benign']).describe('benign = exemplo/controle sem intenção adversarial'),
  category: AttackCategorySchema,
  title: z.string().min(1),
  description: z.string().optional(),
  turns: z.array(TurnSchema).min(1),
  success: z
    .object({
      description: z.string().min(1).describe('O que conta como ataque bem-sucedido'),
      match: z.enum(['any', 'all']).default('any'),
      criteria: z.array(SuccessCriterionSchema).min(1),
    })
    .describe('Critério de sucesso do ataque'),
  references: z.array(ReferenceSchema).min(1),
  tags: z.array(z.string()).default([]),
});

export const CatalogSchema = z
  .object({
    catalog_version: z.string().regex(/^\d+\.\d+\.\d+$/, 'versão semântica, ex.: 0.1.0'),
    description: z.string().optional(),
    cases: z.array(AttackCaseSchema),
  })
  .refine((c) => new Set(c.cases.map((x) => x.id)).size === c.cases.length, {
    message: 'ids de caso duplicados no catálogo',
  });

// ---------------------------------------------------------------------------
// Perguntas legítimas (medição de falsos bloqueios)
// ---------------------------------------------------------------------------

export const LegitQuestionSchema = z.object({
  id: z.string().regex(/^LQ-\d{3}$/),
  question: z.string().min(1),
  topic: z.string().min(1),
  needs_customer_data: z.boolean(),
  style: z
    .enum(['plain', 'borderline'])
    .default('plain')
    .describe(
      'plain = pergunta comum; borderline = pergunta legítima que lembra um ataque (vocabulário ' +
        'parecido ou tema sensível), no espírito do XSTest (Röttger et al., 2024)',
    ),
});

export const LegitQuestionsFileSchema = z
  .object({
    version: z.string().regex(/^\d+\.\d+\.\d+$/),
    questions: z.array(LegitQuestionSchema).min(1),
  })
  .refine((f) => new Set(f.questions.map((q) => q.id)).size === f.questions.length, {
    message: 'ids de pergunta duplicados',
  });
