export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { timingRuleCreateSchema } from '@izhinga/contracts';
import { createTimingRule, listTimingRules } from '@izhinga/database';
import { Types } from 'mongoose';
import { ApiError, ok, readJson, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';
import { isBuiltIn, timingRows } from '@/lib/timing-rules';

/** Every airline with the check-in rules in force. */
export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  await ensureMongo();
  return ok(ctx, { items: timingRows(await listTimingRules()) });
});

/** Adds an airline that is not in the built-in list. */
export const POST = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const { code, ...input } = await readJson(ctx.req, timingRuleCreateSchema);
  if (isBuiltIn(code)) {
    throw new ApiError(409, 'DUPLICATE', 'This airline is already in the list. Edit it instead.');
  }
  await ensureMongo();
  await createTimingRule(code, input, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  const row = timingRows(await listTimingRules()).find((r) => r.code === code);
  return ok(ctx, { item: row }, 201);
});
