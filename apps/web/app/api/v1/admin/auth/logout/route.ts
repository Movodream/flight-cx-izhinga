import { deleteSession, recordAudit } from '@izhinga/database';
import { Types } from 'mongoose';
import { buildClearedSessionCookie, hashSessionToken } from '@izhinga/security';
import { noContent, route } from '@/lib/api';
import { getAdminFromToken, sessionTokenFrom } from '@/lib/auth';
import { ensureMongo, getEnv } from '@/lib/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route(async (ctx) => {
  const env = getEnv();
  const token = sessionTokenFrom(ctx.req);
  const user = await getAdminFromToken(token);
  if (token && user) {
    await ensureMongo();
    await deleteSession(hashSessionToken(token));
    await recordAudit({
      actorId: new Types.ObjectId(user.id),
      action: 'admin.logout',
      outcome: 'success',
      requestId: ctx.requestId,
      resourceType: 'admin_user',
      resourceId: user.id,
    });
  }
  const secure = env.APP_ENV === 'staging' || env.APP_ENV === 'production';
  return noContent(ctx, { 'Set-Cookie': buildClearedSessionCookie(secure) });
});
