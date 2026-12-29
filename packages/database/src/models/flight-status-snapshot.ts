import mongoose, { Schema, type Model } from 'mongoose';
import type { TrackingEnvironment } from './flight-instance';

/**
 * The latest known state of a flight. `fields` holds the values (times as ISO UTC text) and
 * `fieldTimes` when each value was reported, so an older update can never replace a newer fact.
 */
export interface FlightStatusSnapshotRecord {
  flightUid: string;
  environment: TrackingEnvironment;
  fields: Record<string, string | null>;
  fieldTimes: Record<string, string>;
  /** Goes up on every change; writers check it so two updates cannot overwrite each other. */
  version: number;
  source: 'MOCK' | 'CIRIUM';
  /** When the provider last said something new. */
  sourceUpdatedAt: Date;
  /** The last time we successfully checked, even if nothing changed. */
  lastCheckedAt: Date;
  /** When a final state (landed, cancelled, diverted) was first seen. */
  terminalAt?: Date | null;
  purgeAfter: Date;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema(
  {
    flightUid: { type: String, required: true },
    environment: { type: String, enum: ['local', 'test', 'staging', 'production'], required: true },
    fields: { type: Schema.Types.Mixed, required: true, default: {} },
    fieldTimes: { type: Schema.Types.Mixed, required: true, default: {} },
    version: { type: Number, required: true, default: 1 },
    source: { type: String, enum: ['MOCK', 'CIRIUM'], required: true },
    sourceUpdatedAt: { type: Date, required: true },
    lastCheckedAt: { type: Date, required: true },
    terminalAt: Date,
    purgeAfter: { type: Date, required: true },
  },
  { collection: 'flight_status_snapshots', timestamps: true, versionKey: false, minimize: false },
);
schema.index({ environment: 1, flightUid: 1 }, { unique: true });
schema.index({ purgeAfter: 1 }, { expireAfterSeconds: 0 });

export const FlightStatusSnapshotModel = (mongoose.models.FlightStatusSnapshot ??
  mongoose.model('FlightStatusSnapshot', schema)) as Model<FlightStatusSnapshotRecord>;
