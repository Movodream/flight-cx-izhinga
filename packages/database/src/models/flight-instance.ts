import mongoose, { Schema, type Model } from 'mongoose';

export type TrackingEnvironment = 'local' | 'test' | 'staging' | 'production';

/**
 * One physical flight on one date, shared by every booking that holds a seat on it. Identity is
 * the operating carrier, number, route and the booked local departure; `flightUid` never changes.
 * The booked schedule stays here untouched; live times live in the snapshot.
 */
export interface FlightInstanceRecord {
  flightUid: string;
  environment: TrackingEnvironment;
  carrier: string;
  flightNumber: string;
  from: string;
  to: string;
  /** The departure as the booking gave it, airport-local, no zone. */
  bookedDepartureLocal: string;
  bookedArrivalLocal?: string;
  /** UTC instants worked out from the local time. `timeBasis` says how sure we are. */
  bookedDepartureAt: Date;
  bookedArrivalAt?: Date;
  timeBasis: 'zone_known' | 'assumed_utc';
  /** Set once a provider has confirmed which flight this is. */
  providerFlightId?: string | null;
  /** The record is deleted by the database when this passes. */
  purgeAfter: Date;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema(
  {
    flightUid: { type: String, required: true },
    environment: { type: String, enum: ['local', 'test', 'staging', 'production'], required: true },
    carrier: { type: String, required: true },
    flightNumber: { type: String, required: true },
    from: { type: String, required: true },
    to: { type: String, required: true },
    bookedDepartureLocal: { type: String, required: true },
    bookedArrivalLocal: String,
    bookedDepartureAt: { type: Date, required: true },
    bookedArrivalAt: Date,
    timeBasis: { type: String, enum: ['zone_known', 'assumed_utc'], required: true },
    providerFlightId: String,
    purgeAfter: { type: Date, required: true },
  },
  { collection: 'flight_instances', timestamps: true, versionKey: false },
);
schema.index({ environment: 1, flightUid: 1 }, { unique: true });
// One confirmed provider id per environment.
schema.index(
  { environment: 1, providerFlightId: 1 },
  { unique: true, partialFilterExpression: { providerFlightId: { $type: 'string' } } },
);
schema.index({ environment: 1, bookedDepartureAt: 1 });
schema.index({ purgeAfter: 1 }, { expireAfterSeconds: 0 });

export const FlightInstanceModel = (mongoose.models.FlightInstance ??
  mongoose.model('FlightInstance', schema)) as Model<FlightInstanceRecord>;
