import mongoose, { Schema, type Model, type Types } from 'mongoose';

/** What a check-in task needs from the leg. Kept plain so consent can open the task later. */
export interface LegJobSeed {
  airline: string;
  fingerprint: string;
  bookingHint: string;
  customerName: string;
  passengerLabel?: string;
}

export interface FlightBookingLeg {
  /** 1, 2, 3 … in travel order. Older records may lack it: use the position. */
  legNo?: number;
  /** A readable name: ONWARD, RETURN or LEG_3 and up. */
  journeyLeg: string;
  baggage?: { checkin?: string; cabin?: string };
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
  /** Present when the leg could be checked in at all (ticketed, has an airline reference). */
  jobSeed?: LegJobSeed;
  jobId?: Types.ObjectId;
}

export type BookingStatus = 'confirmed' | 'rescheduled' | 'cancelled';

export interface FlightBookingRecord {
  _id: Types.ObjectId;
  /** The app's booking id, unique. */
  bookingId: string;
  tripKind: 'domestic' | 'international';
  tripType?: 'one_way' | 'round_trip' | 'multi_city';
  bookingStatus?: BookingStatus;
  /** The customer's id in the booking system, a reference only. */
  userId?: string;
  bookedAt?: Date;
  linkedHotel?: { city?: string; checkInDate?: string; checkOutDate?: string; name?: string };
  /** Absent until the app has sent the customer's yes or no. */
  consent?: { webCheckin: boolean; at: Date; clientId: Types.ObjectId };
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
    legNo: Number,
    journeyLeg: { type: String, required: true },
    baggage: { type: new Schema({ checkin: String, cabin: String }, { _id: false }) },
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
    jobSeed: {
      type: new Schema(
        {
          airline: String,
          fingerprint: String,
          bookingHint: String,
          customerName: String,
          passengerLabel: String,
        },
        { _id: false },
      ),
    },
    jobId: Schema.Types.ObjectId,
  },
  { _id: false },
);

const schema = new Schema(
  {
    bookingId: { type: String, required: true },
    tripKind: { type: String, enum: ['domestic', 'international'], required: true },
    tripType: { type: String, enum: ['one_way', 'round_trip', 'multi_city'] },
    bookingStatus: {
      type: String,
      enum: ['confirmed', 'rescheduled', 'cancelled'],
      default: 'confirmed',
    },
    userId: String,
    bookedAt: Date,
    linkedHotel: {
      type: new Schema(
        { city: String, checkInDate: String, checkOutDate: String, name: String },
        { _id: false },
      ),
    },
    consent: {
      type: new Schema(
        {
          webCheckin: { type: Boolean, required: true },
          at: { type: Date, required: true },
          clientId: { type: Schema.Types.ObjectId, required: true },
        },
        { _id: false },
      ),
    },
    legs: { type: [leg], default: [] },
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
