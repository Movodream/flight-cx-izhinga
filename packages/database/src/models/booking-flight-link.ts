import mongoose, { Schema, type Model } from 'mongoose';
import type { TrackingEnvironment } from './flight-instance';

/** Which flight a booking segment sits on. Holds ids only, no traveller detail. */
export interface BookingFlightLinkRecord {
  environment: TrackingEnvironment;
  bookingId: string;
  /** Stable inside a booking, such as L1-S1. */
  segmentId: string;
  flightUid: string;
  active: boolean;
  /** Goes up each time the segment is pointed at a different flight. */
  version: number;
  /** Same as the booking: the database removes the link when the booking is deleted. */
  purgeAfter: Date;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema(
  {
    environment: { type: String, enum: ['local', 'test', 'staging', 'production'], required: true },
    bookingId: { type: String, required: true },
    segmentId: { type: String, required: true },
    flightUid: { type: String, required: true },
    active: { type: Boolean, required: true, default: true },
    version: { type: Number, required: true, default: 1 },
    purgeAfter: { type: Date, required: true },
  },
  { collection: 'booking_flight_links', timestamps: true, versionKey: false },
);
// One link per booking segment.
schema.index({ environment: 1, bookingId: 1, segmentId: 1 }, { unique: true });
schema.index({ environment: 1, flightUid: 1, active: 1 });
schema.index({ purgeAfter: 1 }, { expireAfterSeconds: 0 });

export const BookingFlightLinkModel = (mongoose.models.BookingFlightLink ??
  mongoose.model('BookingFlightLink', schema)) as Model<BookingFlightLinkRecord>;
