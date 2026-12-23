export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { saveDraftSchema } from '@izhinga/contracts';
import { getDraft, saveDraft, type BundleContent } from '@izhinga/database';
import { Types } from 'mongoose';
import { ok, readJson, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

const MAX_DRAFT_BYTES = 2 * 1024 * 1024;

export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  await ensureMongo();
  const draft = await getDraft();
  return ok(ctx, { content: draft.content, revision: draft.revision });
});

export const PUT = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const { content, expectedRevision } = await readJson(ctx.req, saveDraftSchema, MAX_DRAFT_BYTES);
  await ensureMongo();
  const saved = await saveDraft(content as unknown as BundleContent, expectedRevision, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return ok(ctx, { content: saved.content, revision: saved.revision });
});
