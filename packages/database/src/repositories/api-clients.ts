import type { Types } from 'mongoose';
import { NotFoundError } from '../errors';
import { ApiClientModel, type ApiClientRecord } from '../models/api-client';
import { recordAudit } from './admin';

type Actor = { actorId: Types.ObjectId; requestId: string };
const LAST_USED_EVERY_MS = 60_000;

export async function createApiClient(
  name: string,
  keyHash: string,
  prefix: string,
  actor: Actor,
): Promise<ApiClientRecord> {
  const doc = await ApiClientModel.create({ name, keyHash, prefix, createdBy: actor.actorId });
  await recordAudit({
    actorId: actor.actorId,
    action: 'api_client.create',
    outcome: 'success',
    requestId: actor.requestId,
    resourceType: 'api_client',
    resourceId: String(doc._id),
  });
  return doc.toObject() as ApiClientRecord;
}

export async function listApiClients(): Promise<ApiClientRecord[]> {
  return ApiClientModel.find({}, { keyHash: 0 }).sort({ _id: -1 }).lean<ApiClientRecord[]>();
}

export async function revokeApiClient(id: string, actor: Actor): Promise<void> {
  const res = await ApiClientModel.updateOne(
    { _id: id, active: true },
    { $set: { active: false, revokedAt: new Date() } },
  );
  if (res.matchedCount === 0) throw new NotFoundError();
  await recordAudit({
    actorId: actor.actorId,
    action: 'api_client.revoke',
    outcome: 'success',
    requestId: actor.requestId,
    resourceType: 'api_client',
    resourceId: id,
  });
}

/** Finds the active client for a key hash and notes when it was last used (at most once a minute). */
export async function findActiveApiClient(keyHash: string): Promise<ApiClientRecord | null> {
  const client = await ApiClientModel.findOne({ keyHash, active: true }).lean<ApiClientRecord>();
  if (!client) return null;
  if (!client.lastUsedAt || Date.now() - client.lastUsedAt.getTime() > LAST_USED_EVERY_MS) {
    await ApiClientModel.updateOne({ _id: client._id }, { $set: { lastUsedAt: new Date() } });
  }
  return client;
}
