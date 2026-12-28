import { HotelCredentialModel, type HotelCredentialRecord } from '../models/hotel-credential';

const KEY = 'hotel-search' as const;

export interface HotelCredentialInput {
  sealed: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
}

export function readHotelCredential() {
  return HotelCredentialModel.findOne({ key: KEY }).lean<HotelCredentialRecord | null>();
}

/** Stores a brand-new pair (the first connect, or a person signing in again). Clears any lock. */
export async function saveHotelCredential(input: HotelCredentialInput, now = new Date()) {
  await HotelCredentialModel.updateOne(
    { key: KEY },
    {
      $set: {
        ...input,
        status: 'ok',
        lockUntil: null,
        lastError: null,
        renewedAt: now,
      },
      $setOnInsert: { key: KEY },
    },
    { upsert: true },
  );
}

/**
 * Takes the right to renew, for `leaseMs`. Only one caller gets it at a time, so two servers can
 * never both spend the same one-time refresh token. Returns the record the caller must renew from,
 * or null when someone else is already renewing (or there is nothing to renew).
 */
export async function claimHotelRenewal(
  leaseMs: number,
  now = new Date(),
): Promise<HotelCredentialRecord | null> {
  return HotelCredentialModel.findOneAndUpdate(
    {
      key: KEY,
      status: 'ok',
      $or: [{ lockUntil: null }, { lockUntil: { $exists: false } }, { lockUntil: { $lte: now } }],
    },
    { $set: { lockUntil: new Date(now.getTime() + leaseMs) } },
    { returnDocument: 'after' },
  ).lean<HotelCredentialRecord | null>();
}

/** Stores the renewed pair and gives the lock back. Only the lock holder's pair is accepted. */
export async function finishHotelRenewal(
  input: HotelCredentialInput,
  expectLock: Date,
  now = new Date(),
): Promise<boolean> {
  const res = await HotelCredentialModel.updateOne(
    { key: KEY, lockUntil: expectLock },
    { $set: { ...input, status: 'ok', lockUntil: null, lastError: null, renewedAt: now } },
  );
  return res.modifiedCount === 1;
}

/** The renewal failed for a reason that may pass (service down). The pair is kept for the next try. */
export async function releaseHotelRenewal(expectLock: Date, lastError: string | null) {
  await HotelCredentialModel.updateOne(
    { key: KEY, lockUntil: expectLock },
    { $set: { lockUntil: null, lastError } },
  );
}

/** The service refused the refresh token. A person has to sign in again. */
export async function markHotelNeedsLogin(expectLock: Date, lastError: string) {
  await HotelCredentialModel.updateOne(
    { key: KEY, lockUntil: expectLock },
    { $set: { status: 'needs_login', lockUntil: null, lastError } },
  );
}
