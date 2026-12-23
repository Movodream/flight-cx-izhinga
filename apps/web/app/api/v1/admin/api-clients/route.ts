export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createApiClient, listApiClients } from '@izhinga/database';
import { Types } from 'mongoose';
import { z } from 'zod';
import { ok, readJson, route } from '@/lib/api';
import { newApiKey } from '@/lib/api-client-auth';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

const createSchema = z.object({ name: z.string().trim().min(2).max(60) });

export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  await ensureMongo();
  const rows = await listApiClients();
  return ok(ctx, {
    items: rows.map((r) => ({
      id: String(r._id),
      name: r.name,
      prefix: r.prefix,
      active: r.active,
      createdAt: r.createdAt.toISOString(),
      lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
      revokedAt: r.revokedAt?.toISOString() ?? null,
    })),
  });
});

/** The key is returned once, here, and can never be shown again. */
export const POST = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const { name } = await readJson(ctx.req, createSchema);
  await ensureMongo();
  const k = newApiKey();
  const row = await createApiClient(name, k.hash, k.prefix, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return ok(ctx, { id: String(row._id), name: row.name, prefix: k.prefix, key: k.key }, 201, {
    'Cache-Control': 'no-store',
  });
});
