export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { getActiveBundle, getDraft } from '@izhinga/database';
import {
  CONTEXT_STATUSES,
  SAMPLE_BUNDLE,
  STARTER_BUNDLE,
  STANDARD_FIELDS,
  generateChecklist,
  selectQuestions,
  type Checklist,
  type FieldInput,
} from '@izhinga/packing-engine';
import { destinationSchema } from '@izhinga/contracts';
import { z } from 'zod';
import { ApiError, ok, readJson, route } from '@/lib/api';
import { withGeography } from '@/lib/packing-geo';
import { ensureMongo } from '@/lib/runtime';
import { requireAdmin } from '@/lib/auth';

/** Larger than the default: the browser sends the last checklist back so state carries over. */
const MAX_SIMULATOR_BODY = 256 * 1024;

const scalar = z.union([z.string().max(200), z.number(), z.boolean()]);
const contextValue = z.object({
  value: z.union([scalar, z.array(scalar).max(20)]).optional(),
  status: z.enum(CONTEXT_STATUSES),
  source: z.string().max(40),
  observedAt: z.string().max(40).optional(),
});
const fieldInput = z.union([contextValue, z.array(contextValue).min(1).max(5)]);
const fields = z
  .record(z.string().max(60), fieldInput)
  .refine((r) => Object.keys(r).length <= 40, 'Too many fields');

const userState = z.object({
  state: z.enum(['pending', 'packed', 'not_required']),
  packedQuantity: z.number().int().min(0).max(999).optional(),
  quantityOverride: z.number().int().min(0).max(999).optional(),
  note: z.string().max(200).optional(),
  removed: z.boolean().optional(),
  accepted: z.boolean().optional(),
});

const bodySchema = z.object({
  /** Which rule set to run: the invented sample, the working copy, or what customers get. */
  source: z.enum(['sample', 'starter', 'draft', 'published']).default('sample'),
  /** Only look up the destination and its weather. Builds no list. Used for the live preview. */
  lookupOnly: z.boolean().default(false),
  context: z.object({
    trip: fields,
    travellers: z.array(z.object({ id: z.string().min(1).max(40), fields })).max(10),
  }),
  userState: z.record(z.string().max(100), userState).default({}),
  customItems: z
    .array(
      z.object({
        id: z.string().min(1).max(60),
        label: z.string().trim().min(1).max(80),
        quantity: z.number().int().min(1).max(99),
        bag: z.enum(['cabin', 'checked', 'either', 'digital', 'worn']),
        travellerId: z.string().max(40).optional(),
      }),
    )
    .max(30)
    .default([]),
  /** Optional destination. Looked up in the reference data. */
  destination: destinationSchema.optional(),
  skippedQuestions: z.array(z.string().max(60)).max(20).default([]),
  /** The checklist returned last time, so regeneration can keep what the tester did. */
  previous: z.unknown().optional(),
});

/** The previous checklist comes from the browser, so it is checked before the engine sees it. */
function asChecklist(value: unknown): Checklist | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const v = value as Record<string, unknown>;
  const itemsOk =
    Array.isArray(v.items) &&
    v.items.length <= 300 &&
    v.items.every(
      (i) => typeof i === 'object' && i !== null && typeof (i as { id?: unknown }).id === 'string',
    );
  const statesOk = typeof v.ruleStates === 'object' && v.ruleStates !== null;
  return itemsOk && statesOk && typeof v.bundleVersion === 'number'
    ? (value as Checklist)
    : undefined;
}

async function chooseBundle(source: 'sample' | 'starter' | 'draft' | 'published') {
  if (source === 'sample') return { bundle: SAMPLE_BUNDLE, label: 'Sample rules' };
  if (source === 'starter') return { bundle: STARTER_BUNDLE, label: 'Starter rules' };
  await ensureMongo();
  if (source === 'draft') {
    const draft = await getDraft();
    return { bundle: { ...draft.content, version: 0 }, label: 'Working copy' };
  }
  const active = await getActiveBundle();
  if (!active) throw new ApiError(409, 'NO_PUBLISHED_RULES', 'Nothing is published yet.');
  return { bundle: active, label: `Published version ${active.version}` };
}

/**
 * Try the packing engine with any trip details. It can use the invented sample rules, the working
 * copy or the published rules. It stores nothing and has no side effects.
 */
export const POST = route(async (ctx) => {
  await requireAdmin(ctx.req);
  const body = await readJson(ctx.req, bodySchema, MAX_SIMULATOR_BODY);
  const now = new Date();
  const base = body.context as {
    trip: Record<string, FieldInput>;
    travellers: { id: string; fields: Record<string, FieldInput> }[];
  };
  if (body.destination) await ensureMongo();
  const { context, report } = await withGeography(base, body.destination, now);
  if (body.lookupOnly) {
    // The fields of the chosen rules let the page build its form. A missing rule set is reported
    // when a list is asked for, not here.
    const fields = await chooseBundle(body.source).then(
      (b) => b.bundle.fields,
      () => STANDARD_FIELDS,
    );
    return ok(ctx, { geo: report, fields });
  }
  const { bundle, label } = await chooseBundle(body.source);
  const checklist = generateChecklist({
    bundle,
    context,
    now,
    previous: asChecklist(body.previous),
    userState: body.userState,
    customItems: body.customItems,
  });
  return ok(ctx, {
    source: body.source,
    label,
    version: bundle.version,
    fields: bundle.fields,
    geo: report,
    checklist,
    questions: selectQuestions(bundle, checklist, { skipped: body.skippedQuestions }),
  });
});
