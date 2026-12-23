import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface PackingItemRecord {
  _id: Types.ObjectId;
  label: string;
  profile: 'shared' | 'adult' | 'child' | 'senior' | 'international';
  route: 'any' | 'domestic' | 'international';
  note?: string;
  active: boolean;
  dedupeKey: string;
  createdBy: Types.ObjectId;
  updatedBy: Types.ObjectId;
  __v: number;
}

const schema = new Schema(
  {
    label: { type: String, required: true },
    profile: {
      type: String,
      enum: ['shared', 'adult', 'child', 'senior', 'international'],
      required: true,
    },
    route: {
      type: String,
      enum: ['any', 'domestic', 'international'],
      default: 'any',
      required: true,
    },
    note: String,
    active: { type: Boolean, default: true, required: true },
    dedupeKey: { type: String, required: true },
    createdBy: { type: Schema.Types.ObjectId, required: true },
    updatedBy: { type: Schema.Types.ObjectId, required: true },
  },
  { collection: 'packing_items', timestamps: true, optimisticConcurrency: true },
);
schema.index({ dedupeKey: 1 }, { unique: true });
schema.index({ profile: 1, _id: 1 });

export const PackingItemModel = (mongoose.models.PackingItem ??
  mongoose.model('PackingItem', schema)) as Model<PackingItemRecord>;
