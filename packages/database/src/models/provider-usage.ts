import mongoose, { Schema, type Model } from 'mongoose';

/** How many calls we made to a flight data provider on one UTC day. Counts only; no flight data. */
export interface ProviderUsageRecord {
  environment: string;
  provider: string;
  /** UTC date, YYYY-MM-DD. */
  day: string;
  calls: number;
  /** The record is deleted by the database after this. */
  expireAt: Date;
}

const schema = new Schema(
  {
    environment: { type: String, required: true },
    provider: { type: String, required: true },
    day: { type: String, required: true },
    calls: { type: Number, required: true, default: 0 },
    expireAt: { type: Date, required: true },
  },
  { collection: 'flight_provider_usage', versionKey: false },
);
schema.index({ environment: 1, provider: 1, day: 1 }, { unique: true });
schema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

export const ProviderUsageModel = (mongoose.models.ProviderUsage ??
  mongoose.model('ProviderUsage', schema)) as Model<ProviderUsageRecord>;
