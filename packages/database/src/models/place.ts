import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface PlaceRecord {
  _id: Types.ObjectId;
  kind: 'hotel' | 'cafe' | 'poi';
  name: string;
  city: string;
  locality?: string;
  address?: string;
  airportCode?: string;
  zone?: string;
  priceTier?: 'budget' | 'balanced' | 'premium';
  category?: string;
  averageSpendInr?: number;
  signatureItem?: string;
  hoursNote?: string;
  insight?: string;
  verifiedOn?: Date;
  status: 'draft' | 'published' | 'archived';
  /** Lower-cased kind|city|name|zone, so the same place cannot be entered twice. */
  dedupeKey: string;
  createdBy: Types.ObjectId;
  updatedBy: Types.ObjectId;
  __v: number;
}

const schema = new Schema(
  {
    kind: { type: String, enum: ['hotel', 'cafe', 'poi'], required: true },
    name: { type: String, required: true },
    city: { type: String, required: true },
    locality: String,
    address: String,
    airportCode: String,
    zone: String,
    priceTier: { type: String, enum: ['budget', 'balanced', 'premium'] },
    category: String,
    averageSpendInr: Number,
    signatureItem: String,
    hoursNote: String,
    insight: String,
    verifiedOn: Date,
    status: {
      type: String,
      enum: ['draft', 'published', 'archived'],
      default: 'draft',
      required: true,
    },
    dedupeKey: { type: String, required: true },
    createdBy: { type: Schema.Types.ObjectId, required: true },
    updatedBy: { type: Schema.Types.ObjectId, required: true },
  },
  { collection: 'places', timestamps: true, optimisticConcurrency: true },
);
schema.index({ dedupeKey: 1 }, { unique: true });
schema.index({ kind: 1, status: 1, _id: -1 });
schema.index({ city: 1 });

export const PlaceModel = (mongoose.models.Place ??
  mongoose.model('Place', schema)) as Model<PlaceRecord>;
