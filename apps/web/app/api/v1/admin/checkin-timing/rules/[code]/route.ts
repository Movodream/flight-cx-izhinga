export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { airlineCodeSchema, timingRuleUpdateSchema } from '@izhinga/contracts';
import { deleteTimingRule, listTimingRules, saveTimingRule } from '@izhinga/database';
import { Types } from 'mongoose';
import { ApiError, ok, readJson, route, type RouteContext } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';
import { isBuiltIn, timingRows } from '@/lib/timing-rules';

function codeParam(ctx: RouteContext): string {
  const parsed = airlineCodeSchema.safeParse(ctx.params.code ?? '');
  if (!parsed.success) throw new ApiError(404, 'NOT_FOUND', 'Not found.');
  return parsed.data;
}

/** Saves the team's rule for an airline (built in, or added earlier). */
export const PUT = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const code = codeParam(ctx);
  const input = await readJson(ctx.req, timingRuleUpdateSchema);
  await ensureMongo();
  await saveTimingRule(code, input, isBuiltIn(code), {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  const row = timingRows(await listTimingRules()).find((r) => r.code === code);
  return ok(ctx, { item: row });
});

/** Removes the saved rule: a built-in airline goes back to its built-in rule. */
export const DELETE = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const code = codeParam(ctx);
  await ensureMongo();
  await deleteTimingRule(code, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  const row = timingRows(await listTimingRules()).find((r) => r.code === code);
  return ok(ctx, { item: row ?? null });
});
