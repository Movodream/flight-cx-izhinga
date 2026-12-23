export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { validateDraft } from '@izhinga/database';
import { ok, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

/** Checks the saved working copy and lists problems. Changes nothing. */
export const POST = route(async (ctx) => {
  await requireAdmin(ctx.req);
  await ensureMongo();
  const problems = await validateDraft();
  return ok(ctx, { valid: problems.length === 0, problems });
});
