export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { auditListQuerySchema } from '@izhinga/contracts';
import { listAudit } from '@izhinga/database';
import { ok, readQuery, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { toAuditDto } from '@/lib/content-dto';
import { ensureMongo } from '@/lib/runtime';

export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  const query = readQuery(ctx.req, auditListQuerySchema);
  await ensureMongo();
  const page = await listAudit(query);
  return ok(ctx, { items: page.items.map(toAuditDto), nextCursor: page.nextCursor });
});
