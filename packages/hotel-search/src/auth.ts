/**
 * The sign-in side of the iZhinga hotel search. A refresh token works once: the call returns a new
 * access token and a new refresh token, and the old refresh token stops working. Failures come back
 * with HTTP 201 as well, so success is judged from the body, never from the status code.
 */
export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
}

export type HotelAuthErrorCode =
  /** Nobody has connected the hotel search yet. */
  | 'NOT_CONNECTED'
  /** The service refused the refresh token: a person has to sign in again. */
  | 'NEEDS_LOGIN'
  /** The service cannot be reached or answered with an error. It may pass. */
  | 'UNAVAILABLE';

export class HotelAuthError extends Error {
  constructor(
    public readonly code: HotelAuthErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'HotelAuthError';
  }
}

/** Reads the expiry from a JWT without checking it. The service checks it; we only plan renewals. */
export function jwtExpiry(token: string): Date | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString());
    return typeof payload.exp === 'number' ? new Date(payload.exp * 1000) : null;
  } catch {
    return null;
  }
}

export function toTokenPair(accessToken: string, refreshToken: string, now: Date): TokenPair {
  return {
    accessToken,
    refreshToken,
    // If a token carries no readable expiry, plan for a short life so it is renewed soon.
    accessExpiresAt: jwtExpiry(accessToken) ?? new Date(now.getTime() + 30 * 60_000),
    refreshExpiresAt: jwtExpiry(refreshToken) ?? new Date(now.getTime() + 24 * 3_600_000),
  };
}

type FetchLike = typeof fetch;

type AuthBody = {
  statusCode?: number;
  data?: { accessToken?: unknown; refreshToken?: unknown };
} | null;

/** Spends a refresh token and returns the new pair. The old refresh token is dead after this call. */
export async function refreshTokens(
  authUrl: string,
  refreshToken: string,
  opts: { fetchImpl?: FetchLike; now?: () => Date } = {},
): Promise<TokenPair> {
  const doFetch = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`${authUrl}/refresh-token`, {
      method: 'POST',
      headers: { accept: '*/*', 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
      // Shorter than the renewal lease, so a stuck call frees the lock before anyone else takes it.
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new HotelAuthError('UNAVAILABLE');
  }
  let body: AuthBody;
  try {
    body = (await res.json()) as AuthBody;
  } catch {
    throw new HotelAuthError('UNAVAILABLE');
  }
  const access = body?.data?.accessToken;
  const refresh = body?.data?.refreshToken;
  if (typeof access === 'string' && typeof refresh === 'string' && access && refresh) {
    return toTokenPair(access, refresh, (opts.now ?? (() => new Date()))());
  }
  const code = body?.statusCode ?? res.status;
  throw new HotelAuthError(code >= 500 ? 'UNAVAILABLE' : 'NEEDS_LOGIN');
}
