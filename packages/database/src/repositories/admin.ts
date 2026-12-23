import type { ClientSession, Types } from 'mongoose';
import { AdminSessionModel } from '../models/admin-session';
import { AdminUserModel, type AdminUserRecord } from '../models/admin-user';
import { AuditLogModel, type AuditLogRecord } from '../models/audit-log';

export function findAdminByEmail(email: string) {
  return AdminUserModel.findOne({
    email: email.trim().toLowerCase(),
  }).lean<AdminUserRecord | null>();
}

/** Creates the admin, or replaces the password of an existing one (used by the seed script). */
export async function upsertAdmin(
  email: string,
  passwordHash: string,
): Promise<'created' | 'updated'> {
  const result = await AdminUserModel.updateOne(
    { email: email.trim().toLowerCase() },
    { $set: { passwordHash, role: 'admin', disabledAt: null } },
    { upsert: true },
  );
  return result.upsertedCount > 0 ? 'created' : 'updated';
}

export async function createSession(
  input: { userId: Types.ObjectId; tokenHash: string; expiresAt: Date },
  session?: ClientSession,
): Promise<void> {
  await AdminSessionModel.create([input], { session });
}

export async function markLogin(userId: Types.ObjectId, session?: ClientSession): Promise<void> {
  await AdminUserModel.updateOne(
    { _id: userId },
    { $set: { lastLoginAt: new Date() } },
    { session },
  );
}

export async function findActiveAdminByTokenHash(tokenHash: string) {
  const record = await AdminSessionModel.findOne({
    tokenHash,
    expiresAt: { $gt: new Date() },
  }).lean();
  if (!record) return null;
  const user = await AdminUserModel.findById(record.userId).lean<AdminUserRecord | null>();
  return user && !user.disabledAt ? user : null;
}

export async function deleteSession(tokenHash: string): Promise<void> {
  await AdminSessionModel.deleteOne({ tokenHash });
}

/** Append-only: the repository exposes insert and nothing else. */
export async function recordAudit(
  entry: Omit<AuditLogRecord, 'at'>,
  session?: ClientSession,
): Promise<void> {
  await AuditLogModel.create([{ ...entry, at: new Date() }], { session });
}
