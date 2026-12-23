import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface AuditLogRecord {
  _id?: Types.ObjectId;
  at: Date;
  actorId: Types.ObjectId | null;
  action: string;
  outcome: 'success' | 'failure';
  requestId: string;
  resourceType?: string;
  resourceId?: string;
  /** Short, non-sensitive codes only (never names, PNRs, tokens or raw payloads). */
  detail?: Record<string, string | number | boolean>;
}

const schema = new Schema(
  {
    at: { type: Date, required: true },
    actorId: { type: Schema.Types.ObjectId, default: null },
    action: { type: String, required: true },
    outcome: { type: String, enum: ['success', 'failure'], required: true },
    requestId: { type: String, required: true },
    resourceType: String,
    resourceId: String,
    detail: { type: Schema.Types.Mixed },
  },
  { collection: 'audit_logs', versionKey: false },
);
schema.index({ at: -1 });
schema.index({ actorId: 1, at: -1 });
schema.index({ action: 1, at: -1 });

export const AuditLogModel = (mongoose.models.AuditLog ??
  mongoose.model('AuditLog', schema)) as Model<AuditLogRecord>;
