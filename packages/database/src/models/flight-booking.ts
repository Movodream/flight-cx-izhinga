import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface FlightBookingLeg {
  journeyLeg: 'ONWARD' | 'RETURN';
  airlineCode: string;
  airlineName?: string;
  isLcc: boolean;
  cabinClass?: string;
  ticketed: boolean;
  ticketStatus: string;
  flightStatus?: string;
  route: string;
  travelDate?: string;
  destinationCountry?: string;
  segments: Array<{
    airline: string;
    flightNumber: string;
    from: string;
    fromTerminal?: string;
    departs: string;
    to: string;
    toTerminal?: string;
    arrives?: string;
    fareClass?: string;
  }>;
  adults: number;
  children: number;
  infants: number;
  needs: string[];
  /** AES-GCM sealed names, dates of birth, ticket numbers, passports, contact and references. */
  sealed: string;
  jobId?: Types.ObjectId;
}

export interface FlightBookingRecord {
  _id: Types.ObjectId;
  /** The app's booking id, unique. */
  bookingId: string;
  tripKind: 'domestic' | 'international';
  consent: { webCheckin: boolean; at: Date; clientId: Types.ObjectId };
  legs: FlightBookingLeg[];
  /** Number of times the app has sent this booking. */
  revision: number;
  /** When this booking and everything linked to it is deleted: 24 hours after the last arrival. */
  purgeAfter?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const leg = new Schema(
  {
    journeyLeg: { type: String, enum: ['ONWARD', 'RETURN'], required: true },
    airlineCode: { type: String, required: true },
    airlineName: String,
    isLcc: Boolean,
    cabinClass: String,
    ticketed: { type: Boolean, required: true },
    ticketStatus: { type: String, required: true },
    flightStatus: String,
    route: { type: String, required: true },
    travelDate: String,
    destinationCountry: String,
    segments: { type: [Schema.Types.Mixed], default: [] },
    adults: Number,
    children: Number,
    infants: Number,
    needs: { type: [String], default: [] },
    sealed: { type: String, required: true },
    jobId: Schema.Types.ObjectId,
  },
  { _id: false },
);

const schema = new Schema(
  {
    bookingId: { type: String, required: true },
    tripKind: { type: String, enum: ['domestic', 'international'], required: true },
    consent: {
      webCheckin: { type: Boolean, required: true },
      at: { type: Date, required: true },
      clientId: { type: Schema.Types.ObjectId, required: true },
    },
    legs: { type: [leg], required: true },
    revision: { type: Number, default: 1, required: true },
    purgeAfter: Date,
  },
  { collection: 'flight_bookings', timestamps: true, versionKey: false },
);
schema.index({ bookingId: 1 }, { unique: true });
// Every dashboard action on a check-in finds its booking by the leg's job.
schema.index({ 'legs.jobId': 1 });
// The hourly deletion sweep.
schema.index({ purgeAfter: 1 });
// The bookings list, and the list of customers who said no.
schema.index({ updatedAt: -1 });
// Flights leaving on one date, for the check-in timing page.
schema.index({ 'legs.travelDate': 1, 'consent.webCheckin': 1 });
schema.index({ 'consent.webCheckin': 1, updatedAt: -1 });

export const FlightBookingModel = (mongoose.models.FlightBooking ??
  mongoose.model('FlightBooking', schema)) as Model<FlightBookingRecord>;
