import mongoose, { Schema, type Model } from 'mongoose';
import type { TrackingEnvironment } from './flight-instance';

export type FlightMonitoringState =
  'REGISTERING' | 'ACTIVE' | 'DEGRADED' | 'COMPLETED' | 'CANCELLED';

/** One alert rule per flight, provider and environment, however many bookings share the flight. */
export interface FlightMonitoringRecord {
  flightUid: string;
  environment: TrackingEnvironment;
  provider: 'mock' | 'cirium';
  ruleId?: string | null;
  state: FlightMonitoringState;
  retryCount: number;
  nextActionAt: Date;
  /** A short code only, never a provider message. */
  lastError?: string | null;
  /** Another worker holds this record until the time passes. A crashed run frees itself. */
  lockUntil?: Date | null;
  /** When a provider callback last made us re-check this flight. Limits how often one can. */
  lastNudgeAt?: Date | null;
  /** The last time we tried the provider for this flight, whether or not it answered. */
  lastAttemptAt?: Date | null;
  purgeAfter: Date;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema(
  {
    flightUid: { type: String, required: true },
    environment: { type: String, enum: ['local', 'test', 'staging', 'production'], required: true },
    provider: { type: String, enum: ['mock', 'cirium'], required: true },
    ruleId: String,
    state: {
      type: String,
      enum: ['REGISTERING', 'ACTIVE', 'DEGRADED', 'COMPLETED', 'CANCELLED'],
      required: true,
    },
    retryCount: { type: Number, required: true, default: 0 },
    nextActionAt: { type: Date, required: true },
    lastError: String,
    lockUntil: Date,
    lastNudgeAt: Date,
    lastAttemptAt: Date,
    purgeAfter: { type: Date, required: true },
  },
  { collection: 'flight_monitoring', timestamps: true, versionKey: false },
);
schema.index({ environment: 1, provider: 1, flightUid: 1 }, { unique: true });
schema.index({ environment: 1, provider: 1, ruleId: 1 }, { sparse: true });
schema.index({ environment: 1, provider: 1, state: 1, nextActionAt: 1 });
schema.index({ purgeAfter: 1 }, { expireAfterSeconds: 0 });

export const FlightMonitoringModel = (mongoose.models.FlightMonitoring ??
  mongoose.model('FlightMonitoring', schema)) as Model<FlightMonitoringRecord>;
