import type { SessionUser } from '@izhinga/contracts';
import { findActiveAdminByTokenHash } from '@izhinga/database';
import { hashSessionToken, readCookie, SESSION_COOKIE } from '@izhinga/security';
import { ApiError } from './api';
import { ensureMongo } from './runtime';

export async function getAdminFromToken(token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  await ensureMongo();
  const user = await findActiveAdminByTokenHash(hashSessionToken(token));
  return user ? { id: String(user._id), email: user.email, role: user.role } : null;
}

export function sessionTokenFrom(req: Request): string | undefined {
  return readCookie(req.headers.get('cookie'), SESSION_COOKIE);
}

/** Every admin API route must call this. Ownership/role checks live here, never in the request body. */
export async function requireAdmin(req: Request): Promise<SessionUser> {
  const user = await getAdminFromToken(sessionTokenFrom(req));
  if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in required.');
  return user;
}
