import { findActiveApiClient, type ApiClientRecord } from '@izhinga/database';
import { sha256Hex } from '@izhinga/security';
import { randomBytes } from 'node:crypto';
import { ApiError } from './api';
import { ensureMongo } from './runtime';

/** A 256-bit random key. Only its hash is stored, so it can be shown once and never again. */
export function newApiKey(): { key: string; hash: string; prefix: string } {
  const key = `fcx_${randomBytes(32).toString('base64url')}`;
  return { key, hash: sha256Hex(key), prefix: key.slice(0, 8) };
}

/**
 * Who is calling from the app side. The key comes in the X-Api-Key header (or as a Bearer token).
 * Every failure looks the same, so a caller learns nothing about which part was wrong.
 */
export async function requireApiClient(req: Request): Promise<ApiClientRecord> {
  const header =
    req.headers.get('x-api-key') ?? req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!header || !/^fcx_[A-Za-z0-9_-]{40,64}$/.test(header)) {
    throw new ApiError(401, 'UNAUTHORIZED', 'A valid API key is required.');
  }
  await ensureMongo();
  const client = await findActiveApiClient(sha256Hex(header));
  if (!client) throw new ApiError(401, 'UNAUTHORIZED', 'A valid API key is required.');
  return client;
}
