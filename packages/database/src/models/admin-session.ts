import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface AdminSessionRecord {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  tokenHash: string;
  expiresAt: Date;
}

const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  {
    collection: 'admin_sessions',
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);
schema.index({ tokenHash: 1 }, { unique: true });
// Sessions are approved temporary data, so TTL cleanup is acceptable here (expiry is also checked on read).
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
schema.index({ userId: 1 });

export const AdminSessionModel = (mongoose.models.AdminSession ??
  mongoose.model('AdminSession', schema)) as Model<AdminSessionRecord>;
