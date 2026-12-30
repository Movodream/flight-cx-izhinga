import mongoose, { Schema, type Model } from 'mongoose';
import type { TrackingEnvironment } from './flight-instance';

/**
 * One material change to a shared flight (a delay, a gate, a landing). Written once, when the
 * snapshot actually changes, never by a read. A booking's activity list is built from the events of
 * its flights, so nothing is copied per booking.
 */
export interface FlightChangeEventRecord {
  environment: TrackingEnvironment;
  flightUid: string;
  /** An activity type such as FLIGHT_DELAYED or GATE_CHANGED. */
  type: string;
  /** Stops the same transition being recorded twice. */
  dedupeKey: string;
  /** The time the provider reported the change, not when we stored it. */
  occurredAt: Date;
  /** Small, non-personal: the value before and after. */
  detail?: Record<string, string | null>;
  purgeAfter: Date;
  createdAt: Date;
}

const schema = new Schema(
  {
    environment: { type: String, enum: ['local', 'test', 'staging', 'production'], required: true },
    flightUid: { type: String, required: true },
    type: { type: String, required: true },
    dedupeKey: { type: String, required: true },
    occurredAt: { type: Date, required: true },
    detail: Schema.Types.Mixed,
    purgeAfter: { type: Date, required: true },
  },
  {
    collection: 'flight_change_events',
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);
schema.index({ environment: 1, flightUid: 1, dedupeKey: 1 }, { unique: true });
schema.index({ environment: 1, flightUid: 1, occurredAt: -1 });
schema.index({ purgeAfter: 1 }, { expireAfterSeconds: 0 });

export const FlightChangeEventModel = (mongoose.models.FlightChangeEvent ??
  mongoose.model('FlightChangeEvent', schema)) as Model<FlightChangeEventRecord>;
