import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface ApiClientRecord {
  _id: Types.ObjectId;
  name: string;
  /** SHA-256 of the key. The key itself is shown once and never stored. */
  keyHash: string;
  /** First characters of the key, so people can tell keys apart. */
  prefix: string;
  active: boolean;
  lastUsedAt?: Date;
  revokedAt?: Date;
  createdBy: Types.ObjectId;
  createdAt: Date;
}

const schema = new Schema(
  {
    name: { type: String, required: true },
    keyHash: { type: String, required: true },
    prefix: { type: String, required: true },
    active: { type: Boolean, default: true, required: true },
    lastUsedAt: Date,
    revokedAt: Date,
    createdBy: { type: Schema.Types.ObjectId, required: true },
  },
  {
    collection: 'api_clients',
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);
schema.index({ keyHash: 1 }, { unique: true });

export const ApiClientModel = (mongoose.models.ApiClient ??
  mongoose.model('ApiClient', schema)) as Model<ApiClientRecord>;
