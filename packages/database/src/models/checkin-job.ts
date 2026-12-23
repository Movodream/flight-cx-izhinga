import mongoose, { Schema, type Model, type Types } from 'mongoose';

const STATUSES = ['waiting', 'completed', 'cancelled'] as const;
const ACTIVE = ['waiting'];

export interface CheckinJobRecord {
  _id: Types.ObjectId;
  airline: string;
  status: (typeof STATUSES)[number];
  reason?: string;
  /** Keyed hash of airline + booking reference. Detects duplicates without storing the PNR. */
  fingerprint: string;
  /** AES-GCM sealed { pnr, contact }. Removed once the job reaches a final state. */
  sealed?: string;
  /** Masked reference such as "••••AB", for recognition only. */
  bookingHint: string;
  customerRef: string;
  customerName: string;
  passengerLabel?: string;
  route?: string;
  travelDate?: string;
  finishedAt?: Date;
  /** Finished by a person who checked in by hand and uploaded the pass. */
  manual?: boolean;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema(
  {
    airline: { type: String, required: true },
    status: { type: String, enum: STATUSES, required: true, default: 'waiting' },
    reason: String,
    fingerprint: { type: String, required: true },
    sealed: String,
    bookingHint: { type: String, required: true },
    customerRef: { type: String, required: true },
    customerName: { type: String, required: true },
    passengerLabel: String,
    route: String,
    travelDate: String,
    finishedAt: Date,
    manual: Boolean,
    createdBy: { type: Schema.Types.ObjectId, required: true },
  },
  { collection: 'checkin_jobs', timestamps: true, versionKey: false },
);
// One live job per booking. Finished jobs do not block a new request.
schema.index(
  { fingerprint: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ACTIVE } } },
);
schema.index({ customerRef: 1, _id: -1 });
// The dashboard list filtered by status, newest first.
schema.index({ status: 1, _id: -1 });

export const CheckinJobModel = (mongoose.models.CheckinJob ??
  mongoose.model('CheckinJob', schema)) as Model<CheckinJobRecord>;
