import { ok, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route(async (ctx) => ok(ctx, { user: await requireAdmin(ctx.req) }));
