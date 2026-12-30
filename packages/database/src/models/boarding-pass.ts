import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface BoardingPassRecord {
  _id: Types.ObjectId;
  jobId: Types.ObjectId;
  airline: string;
  /** Links the pass to the customer so the team can recognise it. */
  customerRef: string;
  customerName: string;
  passengerLabel?: string;
  /** The traveller this pass is for (PAX01, PAX02 …) when staff said so. Absent on older passes. */
  passengerId?: string;
  /** Opaque object key in the private bucket. Carries no personal data. */
  objectKey: string;
  /** Readable name shown in the dashboard and used for the download. */
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  /** "manual" when a person uploaded it after checking in by hand. */
  source?: 'manual';
  createdAt: Date;
}

const schema = new Schema(
  {
    jobId: { type: Schema.Types.ObjectId, required: true },
    airline: { type: String, required: true },
    customerRef: { type: String, required: true },
    customerName: { type: String, required: true },
    passengerLabel: String,
    passengerId: String,
    objectKey: { type: String, required: true },
    fileName: { type: String, required: true },
    contentType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    sha256: { type: String, required: true },
    source: { type: String, enum: ['manual'], default: 'manual' },
  },
  {
    collection: 'boarding_passes',
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);
schema.index({ objectKey: 1 }, { unique: true });
schema.index({ jobId: 1 });
// The boarding-pass expiry sweep.
schema.index({ createdAt: 1 });
schema.index({ customerRef: 1, _id: -1 });

export const BoardingPassModel = (mongoose.models.BoardingPass ??
  mongoose.model('BoardingPass', schema)) as Model<BoardingPassRecord>;
