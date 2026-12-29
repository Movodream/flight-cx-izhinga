import mongoose, { Schema, type Model } from 'mongoose';
import type { TrackingEnvironment } from './flight-instance';

export type InboxState = 'pending' | 'processing' | 'applied' | 'ignored' | 'quarantined';

/** Every accepted webhook event, stored once before it is applied. Flight data only. */
export interface FlightEventInboxRecord {
  environment: TrackingEnvironment;
  provider: 'mock' | 'cirium';
  dedupeKey: string;
  receivedAt: Date;
  sourceEventAt: Date;
  /** The canonical event (flight facts, no traveller detail). */
  event: Record<string, unknown>;
  state: InboxState;
  attempts: number;
  lockUntil?: Date | null;
  /** A short code: no_match, conflict, older, duplicate_state, too_many_attempts. */
  note?: string | null;
  flightUid?: string | null;
  /** The record is deleted by the database after the audit period. */
  expireAt: Date;
}

const schema = new Schema(
  {
    environment: { type: String, enum: ['local', 'test', 'staging', 'production'], required: true },
    provider: { type: String, enum: ['mock', 'cirium'], required: true },
    dedupeKey: { type: String, required: true },
    receivedAt: { type: Date, required: true },
    sourceEventAt: { type: Date, required: true },
    event: { type: Schema.Types.Mixed, required: true },
    state: {
      type: String,
      enum: ['pending', 'processing', 'applied', 'ignored', 'quarantined'],
      required: true,
    },
    attempts: { type: Number, required: true, default: 0 },
    lockUntil: Date,
    note: String,
    flightUid: String,
    expireAt: { type: Date, required: true },
  },
  { collection: 'flight_event_inbox', versionKey: false },
);
schema.index({ environment: 1, provider: 1, dedupeKey: 1 }, { unique: true });
schema.index({ environment: 1, state: 1, receivedAt: 1 });
schema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

export const FlightEventInboxModel = (mongoose.models.FlightEventInbox ??
  mongoose.model('FlightEventInbox', schema)) as Model<FlightEventInboxRecord>;
