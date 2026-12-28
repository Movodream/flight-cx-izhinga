import mongoose, { Schema, type Model } from 'mongoose';

export type HotelCredentialStatus = 'ok' | 'needs_login';

/**
 * The sign-in for the hotel search, one record. The access token and the refresh token are sealed
 * (AES-GCM) and never leave the server. A refresh token works once: every renewal returns a new
 * pair, so the newest pair is always stored here, and only one renewal runs at a time (`lockUntil`).
 */
export interface HotelCredentialRecord {
  key: 'hotel-search';
  /** The sealed JSON { accessToken, refreshToken }. */
  sealed: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
  status: HotelCredentialStatus;
  /** A renewal is running until this time. A crashed run frees itself when it passes. */
  lockUntil?: Date | null;
  /** When the pair was last renewed. */
  renewedAt: Date;
  /** A short code for the last failure, never a message from the service. */
  lastError?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema(
  {
    key: { type: String, enum: ['hotel-search'], required: true },
    sealed: { type: String, required: true },
    accessExpiresAt: { type: Date, required: true },
    refreshExpiresAt: { type: Date, required: true },
    status: { type: String, enum: ['ok', 'needs_login'], required: true, default: 'ok' },
    lockUntil: Date,
    renewedAt: { type: Date, required: true },
    lastError: String,
  },
  { collection: 'hotel_credentials', timestamps: true, versionKey: false },
);
schema.index({ key: 1 }, { unique: true });

export const HotelCredentialModel = (mongoose.models.HotelCredential ??
  mongoose.model('HotelCredential', schema)) as Model<HotelCredentialRecord>;
