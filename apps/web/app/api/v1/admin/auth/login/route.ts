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
  hitMemoryRateLimit,
  hitRateLimit,
  sha256Hex,
  verifyAgainstDummy,
  verifyPassword,
} from '@izhinga/security';
import { ApiError, clientIp, ok, readJson, route } from '@/lib/api';
import { ensureMongo, getEnv, getRedis } from '@/lib/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const WINDOW_SECONDS = 15 * 60;

export const POST = route(async (ctx) => {
  const env = getEnv();
  const body = await readJson(ctx.req, loginRequestSchema);
  const email = body.email.trim().toLowerCase();
  const emailHash = sha256Hex(email);

  // Redis-backed limit when configured. Without Redis (local development only; staging and
  // production require it) a per-process limiter is used. If Redis is configured but down, fail closed.
  const ipKey = `rl:login:ip:${sha256Hex(clientIp(ctx.req))}`;
  const emailKey = `rl:login:email:${emailHash}`;
  try {
    const redis = await getRedis();
    const [byEmail, byIp] = redis
      ? await Promise.all([
          hitRateLimit(redis, emailKey, 5, WINDOW_SECONDS),
          hitRateLimit(redis, ipKey, 20, WINDOW_SECONDS),
        ])
      : [
          hitMemoryRateLimit(emailKey, 5, WINDOW_SECONDS),
          hitMemoryRateLimit(ipKey, 20, WINDOW_SECONDS),
        ];
    const blocked = !byEmail.allowed ? byEmail : !byIp.allowed ? byIp : null;
    if (blocked) {
      throw new ApiError(429, 'RATE_LIMITED', 'Too many attempts. Try again later.', true, {
        'Retry-After': String(blocked.retryAfterSeconds),
      });
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Sign-in is temporarily unavailable.', true);
  }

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
