import mongoose, { Schema, type Model } from 'mongoose';

export type CuisineGroup = 'Indian' | 'International' | 'Other';

/**
 * One cuisine a cafe can be linked to. The master list is loaded from the cuisine sheet; the team
 * can add more from the cafe form, and those are marked `custom`. A cafe stores the `code`.
 */
export interface CuisineRecord {
  code: string;
  name: string;
  group: CuisineGroup;
  source: 'master' | 'custom';
  /** Lower-cased name: the same cuisine cannot be entered twice. */
  nameKey: string;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema(
  {
    code: { type: String, required: true },
    name: { type: String, required: true },
    group: { type: String, enum: ['Indian', 'International', 'Other'], required: true },
    source: { type: String, enum: ['master', 'custom'], required: true },
    nameKey: { type: String, required: true },
  },
  { collection: 'cuisines', timestamps: true, versionKey: false },
);
schema.index({ code: 1 }, { unique: true });
schema.index({ nameKey: 1 }, { unique: true });

export const CuisineModel = (mongoose.models.Cuisine ??
  mongoose.model('Cuisine', schema)) as Model<CuisineRecord>;
