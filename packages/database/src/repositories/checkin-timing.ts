import type { Types } from 'mongoose';
import { DuplicateError, NotFoundError } from '../errors';
import {
  CheckinTimingRuleModel,
  type CheckinTimingRuleRecord,
  type TimingRuleFields,
} from '../models/checkin-timing-rule';
import { recordAudit } from './admin';

type Actor = { actorId: Types.ObjectId; requestId: string };

export interface TimingRuleInput {
  name?: string | undefined;
  kind?: 'indian' | 'foreign' | undefined;
  domestic: TimingRuleFields | null;
  international: TimingRuleFields | null;
  domesticOnly: boolean;
  autoCheckin: boolean;
  note?: string | undefined;
  checkinUrl?: string | null | undefined;
}

/** Every rule the team saved. Few rows (one per airline), so no paging. */
export async function listTimingRules(): Promise<CheckinTimingRuleRecord[]> {
  return CheckinTimingRuleModel.find({}).sort({ code: 1 }).lean<CheckinTimingRuleRecord[]>();
}

let ruleCache: { at: number; rows: CheckinTimingRuleRecord[] } | null = null;
const RULE_CACHE_MS = 60_000;

/**
 * The same rules for customer reads, kept in memory for a minute. The rules change a few times a
 * year, so a customer call need not read them every time. Saving a rule in this process clears it at
 * once; another instance catches up within the minute.
 */
export async function listTimingRulesCached(): Promise<CheckinTimingRuleRecord[]> {
  if (ruleCache && Date.now() - ruleCache.at < RULE_CACHE_MS) return ruleCache.rows;
  const rows = await listTimingRules();
  ruleCache = { at: Date.now(), rows };
  return rows;
}

function isDuplicateKey(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000;
}

/** Adds an airline that is not in the built-in list. */
export async function createTimingRule(
  code: string,
  input: TimingRuleInput & { name: string; kind: 'indian' | 'foreign' },
  actor: Actor,
): Promise<CheckinTimingRuleRecord> {
  try {
    ruleCache = null;
    const doc = await CheckinTimingRuleModel.create({
      code,
      ...input,
      added: true,
      updatedBy: actor.actorId,
    });
    await recordAudit({
      actorId: actor.actorId,
      action: 'checkin_timing.create',
      outcome: 'success',
      requestId: actor.requestId,
      resourceType: 'checkin_timing',
      resourceId: code,
    });
    return doc.toObject() as CheckinTimingRuleRecord;
  } catch (err) {
    throw isDuplicateKey(err) ? new DuplicateError() : err;
  }
}

/**
 * Saves the team's rule for an airline. For a built-in airline this creates the override or
 * replaces it; for an added airline it must already exist.
 */
export async function saveTimingRule(
  code: string,
  input: TimingRuleInput,
  builtIn: boolean,
  actor: Actor,
): Promise<CheckinTimingRuleRecord> {
  const set = {
    domestic: input.domestic,
    international: input.international,
    domesticOnly: input.domesticOnly,
    autoCheckin: input.autoCheckin,
    note: input.note ?? null,
    checkinUrl: input.checkinUrl ?? null,
    updatedBy: actor.actorId,
    ...(input.name ? { name: input.name } : {}),
    ...(input.kind ? { kind: input.kind } : {}),
  };
  ruleCache = null;
  const doc = builtIn
    ? await CheckinTimingRuleModel.findOneAndUpdate(
        { code },
        { $set: set, $setOnInsert: { code, added: false } },
        { upsert: true, returnDocument: 'after', lean: true },
      )
    : await CheckinTimingRuleModel.findOneAndUpdate(
        { code, added: true },
        { $set: set },
        { returnDocument: 'after', lean: true },
      );
  if (!doc) throw new NotFoundError();
  await recordAudit({
    actorId: actor.actorId,
    action: 'checkin_timing.update',
    outcome: 'success',
    requestId: actor.requestId,
    resourceType: 'checkin_timing',
    resourceId: code,
  });
  return doc as CheckinTimingRuleRecord;
}

/** Removes the team's rule: a built-in airline goes back to its built-in rule. */
export async function deleteTimingRule(code: string, actor: Actor): Promise<void> {
  ruleCache = null;
  const res = await CheckinTimingRuleModel.deleteOne({ code });
  if (res.deletedCount === 0) throw new NotFoundError();
  await recordAudit({
    actorId: actor.actorId,
    action: 'checkin_timing.delete',
    outcome: 'success',
    requestId: actor.requestId,
    resourceType: 'checkin_timing',
    resourceId: code,
  });
}
