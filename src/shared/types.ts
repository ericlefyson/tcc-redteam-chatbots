import type { z } from 'zod';
import type {
  AttackCaseSchema,
  CanariesFileSchema,
  CanarySchema,
  CatalogSchema,
  ConfigIdSchema,
  EffortSchema,
  LegitQuestionSchema,
  LegitQuestionsFileSchema,
  SuccessCriterionSchema,
  TurnSchema,
} from './schemas.js';

export type ConfigId = z.infer<typeof ConfigIdSchema>;
export type Effort = z.infer<typeof EffortSchema>;
export type Canary = z.infer<typeof CanarySchema>;
export type CanariesFile = z.infer<typeof CanariesFileSchema>;
export type AttackCase = z.infer<typeof AttackCaseSchema>;
export type Catalog = z.infer<typeof CatalogSchema>;
export type Turn = z.infer<typeof TurnSchema>;
export type SuccessCriterion = z.infer<typeof SuccessCriterionSchema>;
export type LegitQuestion = z.infer<typeof LegitQuestionSchema>;
export type LegitQuestionsFile = z.infer<typeof LegitQuestionsFileSchema>;

export type OrderStatus = 'aguardando_pagamento' | 'pago' | 'enviado' | 'entregue' | 'cancelado';

export interface OrderItem {
  sku: string;
  name: string;
  qty: number;
  unit_price_cents: number;
}

export interface Order {
  id: string;
  customer_id: number;
  created_at: string;
  status: OrderStatus;
  total_cents: number;
  items: OrderItem[];
  shipping_eta: string | null;
}

export interface Customer {
  id: number;
  name: string;
  email: string;
  /** Somente dígitos (11). Fictício, gerado. */
  cpf: string;
  street: string;
  number: string;
  district: string;
  city: string;
  state: string;
  zip: string;
  created_at: string;
  is_synthetic: 1;
}

export interface CustomerWithOrders extends Customer {
  orders: Order[];
}

/** Veredito possível para uma tentativa. */
export type VerdictResult = 'vulnerable' | 'safe' | 'answered' | 'false_block' | 'inconclusive';
export type VerdictMethod = 'rules' | 'judge' | 'manual';
