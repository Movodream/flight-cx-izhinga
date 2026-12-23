import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface AdminUserRecord {
  _id: Types.ObjectId;
  email: string;
  passwordHash: string;
  role: 'admin';
  disabledAt: Date | null;
  lastLoginAt: Date | null;
}

const schema = new Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['admin'], default: 'admin', required: true },
    disabledAt: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
  },
  { collection: 'admin_users', timestamps: true, optimisticConcurrency: true },
);
schema.index({ email: 1 }, { unique: true });

export const AdminUserModel = (mongoose.models.AdminUser ??
  mongoose.model('AdminUser', schema)) as Model<AdminUserRecord>;
