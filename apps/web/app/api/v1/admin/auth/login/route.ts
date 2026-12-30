import { loginRequestSchema } from '@izhinga/contracts';
import {
  findAdminByEmail,
  createSession,
  markLogin,
  recordAudit,
  withTransaction,
} from '@izhinga/database';
import {
  buildSessionCookie,
  generateSessionToken,
  sha256Hex,
  verifyAgainstDummy,
  verifyPassword,
} from '@izhinga/security';
import { ApiError, ok, readJson, route } from '@/lib/api';
import { ensureMongo, getEnv } from '@/lib/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route(async (ctx) => {
  const env = getEnv();
  const body = await readJson(ctx.req, loginRequestSchema);
  const email = body.email.trim().toLowerCase();
  const emailHash = sha256Hex(email);

  await ensureMongo();
  const user = await findAdminByEmail(email);
  const valid =
    user && !user.disabledAt
      ? await verifyPassword(body.password, user.passwordHash)
      : await verifyAgainstDummy(body.password);

  if (!user || !valid) {
    await recordAudit({
      actorId: null,
      action: 'admin.login',
      outcome: 'failure',
      requestId: ctx.requestId,
      detail: { emailHash },
    });
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
  }

  const { token, tokenHash } = generateSessionToken();
  const maxAgeSeconds = env.SESSION_TTL_HOURS * 3600;
  // Session, login timestamp and audit entry commit together or not at all.
  await withTransaction(async (session) => {
    await createSession(
      { userId: user._id, tokenHash, expiresAt: new Date(Date.now() + maxAgeSeconds * 1000) },
      session,
    );
    await markLogin(user._id, session);
    await recordAudit(
      {
        actorId: user._id,
        action: 'admin.login',
        outcome: 'success',
        requestId: ctx.requestId,
      },
      session,
    );
  });

  const secure = env.APP_ENV === 'staging' || env.APP_ENV === 'production';
  return ok(ctx, { user: { id: String(user._id), email: user.email, role: user.role } }, 200, {
    'Set-Cookie': buildSessionCookie(token, { secure, maxAgeSeconds }),
  });
});
