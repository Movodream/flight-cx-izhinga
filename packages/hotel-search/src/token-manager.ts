import {
  claimHotelRenewal,
  finishHotelRenewal,
  markHotelNeedsLogin,
  readHotelCredential,
  releaseHotelRenewal,
  saveHotelCredential,
  type HotelCredentialRecord,
} from '@izhinga/database';
import { openJson, sealJson } from '@izhinga/security';
import { HotelAuthError, refreshTokens, toTokenPair, type TokenPair } from './auth';

interface Sealed {
  accessToken: string;
  refreshToken: string;
}

export type RenewResult = 'fresh' | 'renewed' | 'busy' | 'unavailable' | 'needs_login' | 'none';

export interface TokenManagerOptions {
  authUrl: string;
  /** 32-byte key that seals the tokens at rest. */
  dataKey: Buffer;
  now?: () => Date;
  refresh?: typeof refreshTokens;
  /** Called with a short event name only. Never with a token. */
  onEvent?: (event: string) => void;
}

/** A renewal runs for at most this long. A crashed one frees itself afterwards. */
const LEASE_MS = 120_000;
/** A request renews when the access token has less than this left. */
const ACCESS_MARGIN_MS = 10 * 60_000;

const pairOf = (key: Buffer, rec: HotelCredentialRecord): TokenPair => {
  const s = openJson<Sealed>(key, rec.sealed);
  return {
    accessToken: s.accessToken,
    refreshToken: s.refreshToken,
    accessExpiresAt: rec.accessExpiresAt,
    refreshExpiresAt: rec.refreshExpiresAt,
  };
};

const sealPair = (key: Buffer, p: TokenPair) => ({
  sealed: sealJson(key, { accessToken: p.accessToken, refreshToken: p.refreshToken } as Sealed),
  accessExpiresAt: p.accessExpiresAt,
  refreshExpiresAt: p.refreshExpiresAt,
});

/**
 * Keeps the hotel search signed in. It renews the pair shortly before it runs out, always stores the
 * newest pair, and lets only one renewal run at a time (across servers, through the database).
 * The tokens are never logged and never returned to anyone but the search call.
 */
export function createTokenManager(opts: TokenManagerOptions) {
  const now = opts.now ?? (() => new Date());
  const refresh = opts.refresh ?? refreshTokens;
  const event = opts.onEvent ?? (() => undefined);

  /** Renews when the access token has less than `accessMarginMs`, or the refresh token less than `refreshMarginMs`, left. */
  async function renewIfDue(accessMarginMs: number, refreshMarginMs: number): Promise<RenewResult> {
    const current = await readHotelCredential();
    if (!current) return 'none';
    if (current.status === 'needs_login') return 'needs_login';
    const t = now().getTime();
    if (
      current.accessExpiresAt.getTime() - t > accessMarginMs &&
      current.refreshExpiresAt.getTime() - t > refreshMarginMs
    ) {
      return 'fresh';
    }
    const claimed = await claimHotelRenewal(LEASE_MS, now());
    if (!claimed || !claimed.lockUntil) return 'busy';
    const lock = claimed.lockUntil;
    // Someone may have renewed between our read and our claim.
    const t2 = now().getTime();
    if (
      claimed.accessExpiresAt.getTime() - t2 > accessMarginMs &&
      claimed.refreshExpiresAt.getTime() - t2 > refreshMarginMs
    ) {
      await releaseHotelRenewal(lock, null);
      return 'fresh';
    }
    try {
      const next = await refresh(opts.authUrl, pairOf(opts.dataKey, claimed).refreshToken, {
        now,
      });
      const saved = await finishHotelRenewal(sealPair(opts.dataKey, next), lock, now());
      if (!saved) {
        // The lock was lost while renewing. The new pair could not be stored.
        event('HOTEL_AUTH_RENEWAL_LOST');
        return 'unavailable';
      }
      event('HOTEL_AUTH_RENEWED');
      return 'renewed';
    } catch (err) {
      if (err instanceof HotelAuthError && err.code === 'NEEDS_LOGIN') {
        await markHotelNeedsLogin(lock, 'refresh_refused');
        event('HOTEL_AUTH_NEEDS_LOGIN');
        return 'needs_login';
      }
      await releaseHotelRenewal(lock, 'service_unavailable');
      event('HOTEL_AUTH_RENEWAL_FAILED');
      return 'unavailable';
    }
  }

  return {
    /** A valid access token for one search call, renewing first when it is about to expire. */
    async accessToken(): Promise<string> {
      for (let attempt = 0; attempt < 240; attempt++) {
        const result = await renewIfDue(ACCESS_MARGIN_MS, 0);
        if (result === 'none') throw new HotelAuthError('NOT_CONNECTED');
        if (result === 'needs_login') throw new HotelAuthError('NEEDS_LOGIN');
        const rec = await readHotelCredential();
        if (!rec) throw new HotelAuthError('NOT_CONNECTED');
        const usable = rec.accessExpiresAt.getTime() - now().getTime() > 30_000;
        if (result === 'busy') {
          // Another request is renewing. Its new pair arrives within seconds.
          if (usable && rec.accessExpiresAt.getTime() - now().getTime() > ACCESS_MARGIN_MS) {
            return pairOf(opts.dataKey, rec).accessToken;
          }
          await new Promise((r) => setTimeout(r, 500));
          continue;
        }
        if (result === 'unavailable' && !usable) throw new HotelAuthError('UNAVAILABLE');
        return pairOf(opts.dataKey, rec).accessToken;
      }
      throw new HotelAuthError('UNAVAILABLE');
    },

    /**
     * For the background job: renews when the access token has under 2 hours left or the refresh
     * token under 3 days left, so the pair never reaches its end while nobody is searching.
     */
    keepAlive: () => renewIfDue(2 * 3_600_000, 3 * 86_400_000),

    /** Stores a first pair, given a refresh token. It is spent at once, so the pasted one dies. */
    async connect(refreshToken: string): Promise<TokenPair> {
      const pair = await refresh(opts.authUrl, refreshToken, { now });
      await saveHotelCredential(sealPair(opts.dataKey, pair), now());
      return pair;
    },

    /** Stores a pair a person has just signed in with. */
    async connectPair(accessToken: string, refreshToken: string): Promise<void> {
      await saveHotelCredential(
        sealPair(opts.dataKey, toTokenPair(accessToken, refreshToken, now())),
        now(),
      );
    },
  };
}
export type TokenManager = ReturnType<typeof createTokenManager>;
