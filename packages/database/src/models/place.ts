import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface PlaceImage {
  _id: Types.ObjectId;
  key: string;
  contentType: string;
  sizeBytes: number;
}

export interface PlaceRecord {
  _id: Types.ObjectId;
  kind: 'hotel' | 'cafe' | 'shop' | 'poi' | 'lounge';
  name: string;
  country?: string;
  city: string;
  locality?: string;
  address?: string;
  airportCode?: string;
  /** False for an outlet in the city near the airport. Absent (older records) means inside. */
  inAirport?: boolean;
  /** The place's position, when the team has it. Both or neither. */
  latitude?: number;
  longitude?: number;
  zone?: string;
  priceTier?: 'budget' | 'balanced' | 'premium';
  category?: string;
  /** Cafes only: codes from the cuisine list, in the order the team chose them. */
  cuisines?: string[];
  /** Cafes only: the team's rating, 0.0 to 10.0 with one decimal. */
  rating?: number;
  /** Shops only: codes from the shop category list. */
  shopCategories?: string[];
  /** Shops only: the category in the team's words, when Others is chosen. */
  shopCategoryOther?: string;
  averageSpendInr?: number;
  signatureItem?: string;
  hoursNote?: string;
  description?: string;
  insight?: string;
  whatToEat?: string;
  whatNotToEat?: string;
  images?: PlaceImage[];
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
    kind: { type: String, enum: ['hotel', 'cafe', 'shop', 'poi', 'lounge'], required: true },
    name: { type: String, required: true },
    country: String,
    city: { type: String, required: true },
    locality: String,
    address: String,
    airportCode: String,
    inAirport: Boolean,
    latitude: Number,
    longitude: Number,
    zone: String,
    priceTier: { type: String, enum: ['budget', 'balanced', 'premium'] },
    category: String,
    cuisines: [String],
    rating: Number,
    shopCategories: [String],
    shopCategoryOther: String,
    averageSpendInr: Number,
    signatureItem: String,
    hoursNote: String,
    description: String,
    insight: String,
    whatToEat: String,
    whatNotToEat: String,
    images: [
      {
        key: { type: String, required: true },
        contentType: { type: String, required: true },
        sizeBytes: { type: Number, required: true },
      },
    ],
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
schema.index({ airportCode: 1, kind: 1, status: 1 });
// The admin list: newest first, narrowed by airport or by status alone.
schema.index({ airportCode: 1, _id: -1 });
schema.index({ status: 1, _id: -1 });
// Local Guru: published outlets of an airport, or of its city by name regardless of case. The query
// uses the same collation, which is what lets these indexes serve it.
const CASE_INSENSITIVE = { locale: 'en', strength: 2 } as const;
schema.index(
  { airportCode: 1, kind: 1, status: 1 },
  { name: 'guru_airport_ci', collation: CASE_INSENSITIVE },
);
schema.index(
  { city: 1, kind: 1, status: 1 },
  { name: 'guru_city_ci', collation: CASE_INSENSITIVE },
);

export const PlaceModel = (mongoose.models.Place ??
  mongoose.model('Place', schema)) as Model<PlaceRecord>;
