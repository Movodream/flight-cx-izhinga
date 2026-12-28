import mongoose, { Schema, type Model, type Types } from 'mongoose';

export const DESTINATION_CATEGORY_VALUES = [
  'heritage',
  'religious',
  'fort_palace',
  'museum',
  'culture',
  'garden_park',
  'lake',
  'beach',
  'viewpoint',
  'transport',
  'other',
] as const;

export interface PopularDestinationRecord {
  _id: Types.ObjectId;
  /** ISO 3166-1 alpha-2, upper case. */
  country: string;
  city: string;
  name: string;
  category: (typeof DESTINATION_CATEGORY_VALUES)[number];
  latitude: number;
  longitude: number;
  /** Position in the city's list, 1 first. */
  order: number;
  note?: string;
  verified: boolean;
  /** The airports whose passengers get hotel suggestions around this city's destinations. */
  airportCodes: string[];
  /** The hotel search's number for this city. The same on every row of the city. */
  hotelCityCode?: string;
  /** Lower-cased country|city|name, so the same destination cannot be entered twice. */
  dedupeKey: string;
  createdBy: Types.ObjectId;
  updatedBy: Types.ObjectId;
  __v: number;
}

const schema = new Schema(
  {
    country: { type: String, required: true },
    city: { type: String, required: true },
    name: { type: String, required: true },
    category: { type: String, enum: DESTINATION_CATEGORY_VALUES, required: true },
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },
    order: { type: Number, required: true },
    note: String,
    verified: { type: Boolean, required: true, default: true },
    airportCodes: { type: [String], default: [] },
    hotelCityCode: String,
    dedupeKey: { type: String, required: true },
    createdBy: { type: Schema.Types.ObjectId, required: true },
    updatedBy: { type: Schema.Types.ObjectId, required: true },
  },
  { collection: 'popular_destinations', timestamps: true, optimisticConcurrency: true },
);
schema.index({ dedupeKey: 1 }, { unique: true });
// The admin list is city by city, in the team's order; the city filter and the category filter
// narrow it without a separate sort.
schema.index({ city: 1, order: 1, _id: 1 });
schema.index({ category: 1, city: 1, order: 1, _id: 1 });
// FLT-05 reads the destinations of the airport a traveller arrives at.
schema.index({ airportCodes: 1, order: 1 });

export const PopularDestinationModel = (mongoose.models.PopularDestination ??
  mongoose.model('PopularDestination', schema)) as Model<PopularDestinationRecord>;
