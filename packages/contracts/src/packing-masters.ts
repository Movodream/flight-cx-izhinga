import { z } from 'zod';
import { CATEGORIES, CONTEXT_STATUSES } from '@izhinga/packing-engine';

const key = z
  .string()
  .trim()
  .min(1, 'Enter a key')
  .max(80)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, 'Use letters, numbers, dots, dashes and underscores');
const text = (max: number) => z.string().trim().max(max);
const scalar = z.union([z.string().max(200), z.number(), z.boolean()]);
/** Conditions are checked against the allowlist when validating or publishing, not here. */
const condition = z.record(z.string(), z.unknown());

export const fieldDefSchema = z.object({
  key,
  type: z.enum(['string', 'number', 'boolean', 'string[]']),
  label: text(120).optional(),
  options: z.array(text(60)).max(60).optional(),
  acceptedStatuses: z.array(z.enum(CONTEXT_STATUSES)).max(10).optional(),
  maxAgeDays: z.number().min(0).max(3650).optional(),
});

export const itemDefSchema = z.object({
  key,
  label: text(120).min(1, 'Enter a name'),
  bag: z.enum(['cabin', 'checked', 'either', 'digital', 'worn']),
  shareable: z.boolean().optional(),
  weightGrams: z
    .object({ min: z.number().min(0).max(100000), max: z.number().min(0).max(100000) })
    .optional(),
  protectedFromWeightLimit: z.boolean().optional(),
});

export const ruleSchema = z.object({
  key,
  itemKey: key,
  group: text(60).min(1),
  scope: z.enum(['trip', 'traveller']),
  kind: z.enum(['recommend', 'restriction']),
  category: z.enum(CATEGORIES),
  when: condition,
  onUnknown: z.enum(['omit', 'as_conditional', 'as_verification', 'include']),
  effect: z.enum(['block', 'warn']).optional(),
  quantity: z
    .object({
      base: z.number().min(0).max(1000),
      perDay: z.number().min(0).max(100).optional(),
      min: z.number().min(0).max(1000).optional(),
      max: z.number().min(0).max(1000).optional(),
      dayCap: z.number().min(0).max(366).optional(),
      dayCapWhen: condition.optional(),
    })
    .optional(),
  weight: z.number().min(0).max(1).optional(),
  reason: text(300).min(1, 'Explain why, in plain words'),
  compliance: z
    .object({
      source: text(200),
      jurisdiction: text(60),
      verifiedOn: text(10),
      validUntil: text(10).optional(),
    })
    .optional(),
});

export const bundleContentSchema = z.object({
  fields: z.array(fieldDefSchema).max(300),
  items: z.array(itemDefSchema).max(2000),
  rules: z.array(ruleSchema).max(5000),
  capabilities: z
    .array(z.object({ key, requires: z.array(text(80)).max(20) }))
    .max(100)
    .default([]),
  questions: z
    .array(z.object({ key, fieldKey: text(80), text: text(200).min(1) }))
    .max(200)
    .default([]),
  fallbacks: z
    .array(z.object({ field: text(80), value: z.union([scalar, z.array(scalar).max(20)]), key }))
    .max(300)
    .default([]),
  sourceRanks: z.record(z.string().max(40), z.number().min(0).max(100)).default({}),
  sourceQuality: z.record(z.string().max(40), z.number().min(0).max(1)).default({}),
});

export const saveDraftSchema = z.object({
  content: bundleContentSchema,
  expectedRevision: z.number().int().min(1),
});
export const publishSchema = z.object({ note: text(300).default('') });
