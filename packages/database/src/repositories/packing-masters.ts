import type { Types } from 'mongoose';
import { refCached } from '../ref-cache';
import {
  emptyBundleContent,
  validateBundle,
  type Condition,
  type ItemDef,
  type MasterBundle,
  type Rule,
} from '@izhinga/packing-engine';
import { withTransaction } from '../connection';
import { BundleInvalidError, NotFoundError, VersionConflictError } from '../errors';
import {
  PackingBundleModel,
  PackingDraftModel,
  type BundleContent,
  type PackingBundleRecord,
  type PackingDraftRecord,
} from '../models/packing-master';
import { PackingItemModel, type PackingItemRecord } from '../models/packing-item';
import { recordAudit } from './admin';

type Actor = { actorId: Types.ObjectId; requestId: string };
const DRAFT_ID = 'main';

export async function getDraft(): Promise<PackingDraftRecord> {
  const doc = await PackingDraftModel.findOneAndUpdate(
    { _id: DRAFT_ID },
    { $setOnInsert: { content: emptyBundleContent(), revision: 1, importedLegacyIds: [] } },
    { upsert: true, returnDocument: 'after' },
  ).lean<PackingDraftRecord>();
  return doc!;
}

/** Saves the working copy. Fails if someone else saved since `expectedRevision`. */
export async function saveDraft(
  content: BundleContent,
  expectedRevision: number,
  actor: Actor,
): Promise<PackingDraftRecord> {
  return withTransaction(async (session) => {
    await getDraft();
    const updated = await PackingDraftModel.findOneAndUpdate(
      { _id: DRAFT_ID, revision: expectedRevision },
      { $set: { content, updatedBy: actor.actorId }, $inc: { revision: 1 } },
      { returnDocument: 'after', session },
    ).lean<PackingDraftRecord>();
    if (!updated) throw new VersionConflictError();
    await recordAudit(
      {
        actorId: actor.actorId,
        action: 'packing_draft.save',
        outcome: 'success',
        requestId: actor.requestId,
        resourceType: 'packing_draft',
        resourceId: DRAFT_ID,
        detail: {
          revision: updated.revision,
          rules: content.rules.length,
          items: content.items.length,
        },
      },
      session,
    );
    return updated;
  });
}

/** Checks the working copy without publishing. */
export async function validateDraft(): Promise<string[]> {
  const draft = await getDraft();
  return validateBundle({ ...draft.content, version: 0 });
}

async function nextVersion(session?: import('mongoose').ClientSession): Promise<number> {
  const last = await PackingBundleModel.findOne({}, { version: 1 }, { session })
    .sort({ version: -1 })
    .lean<{ version: number }>();
  return (last?.version ?? 0) + 1;
}

async function insertBundle(
  content: BundleContent,
  origin: string,
  note: string,
  actor: Actor,
  session: import('mongoose').ClientSession,
): Promise<PackingBundleRecord> {
  const version = await nextVersion(session);
  const problems = validateBundle({ ...content, version });
  if (problems.length > 0) throw new BundleInvalidError(problems);
  const [doc] = await PackingBundleModel.create(
    [{ version, content, note, origin, retired: false, publishedBy: actor.actorId }],
    { session },
  );
  await recordAudit(
    {
      actorId: actor.actorId,
      action: origin === 'draft' ? 'packing_bundle.publish' : 'packing_bundle.rollback',
      outcome: 'success',
      requestId: actor.requestId,
      resourceType: 'packing_bundle',
      resourceId: String(version),
      detail: { version, origin, rules: content.rules.length, items: content.items.length },
    },
    session,
  );
  return doc!.toObject() as PackingBundleRecord;
}

/** Freezes the working copy as the next version. Refuses if it does not validate. */
export async function publishDraft(note: string, actor: Actor): Promise<PackingBundleRecord> {
  return withTransaction(async (session) => {
    const draft = await PackingDraftModel.findOne({ _id: DRAFT_ID }, null, {
      session,
    }).lean<PackingDraftRecord>();
    if (!draft) throw new BundleInvalidError(['There is nothing to publish yet.']);
    return insertBundle(draft.content, 'draft', note, actor, session);
  });
}

/** Publishes an old version again as a new one. History is never edited. */
export async function rollbackTo(
  version: number,
  note: string,
  actor: Actor,
): Promise<PackingBundleRecord> {
  return withTransaction(async (session) => {
    const old = await PackingBundleModel.findOne({ version }, null, {
      session,
    }).lean<PackingBundleRecord>();
    if (!old) throw new NotFoundError();
    return insertBundle(old.content, `rollback:${version}`, note, actor, session);
  });
}

export async function setBundleRetired(
  version: number,
  retired: boolean,
  actor: Actor,
): Promise<void> {
  await withTransaction(async (session) => {
    const res = await PackingBundleModel.updateOne({ version }, { $set: { retired } }, { session });
    if (res.matchedCount === 0) throw new NotFoundError();
    await recordAudit(
      {
        actorId: actor.actorId,
        action: retired ? 'packing_bundle.retire' : 'packing_bundle.restore',
        outcome: 'success',
        requestId: actor.requestId,
        resourceType: 'packing_bundle',
        resourceId: String(version),
      },
      session,
    );
  });
}

export type BundleSummary = Pick<
  PackingBundleRecord,
  'version' | 'note' | 'origin' | 'retired' | 'createdAt'
> & {
  rules: number;
  items: number;
};

export async function listBundles(): Promise<BundleSummary[]> {
  const rows = await PackingBundleModel.find({})
    .sort({ version: -1 })
    .limit(100)
    .lean<PackingBundleRecord[]>();
  return rows.map((r) => ({
    version: r.version,
    note: r.note,
    origin: r.origin,
    retired: r.retired,
    createdAt: r.createdAt,
    rules: r.content.rules.length,
    items: r.content.items.length,
  }));
}

export async function getBundle(version: number): Promise<MasterBundle | null> {
  const row = await PackingBundleModel.findOne({ version }).lean<PackingBundleRecord>();
  return row ? { ...row.content, version: row.version } : null;
}

/** The version customers get: the newest one that is not retired. Null when none exists. */
export async function getActiveBundle(): Promise<MasterBundle | null> {
  const row = await PackingBundleModel.findOne({ retired: false })
    .sort({ version: -1 })
    .lean<PackingBundleRecord>();
  return row ? { ...row.content, version: row.version } : null;
}

// ---------- bring the existing packing list across ----------

const ALWAYS: Condition = { all: [] };

function legacyCondition(item: PackingItemRecord): Condition {
  const parts: Condition[] = [];
  if (item.profile === 'adult')
    parts.push({ field: 'traveller.ageBand', op: 'eq', value: 'adult' });
  if (item.profile === 'child')
    parts.push({ field: 'traveller.ageBand', op: 'in', value: ['infant', 'child'] });
  if (item.profile === 'senior')
    parts.push({ field: 'traveller.ageBand', op: 'eq', value: 'senior' });
  if (item.profile === 'international' || item.route === 'international') {
    parts.push({ field: 'trip.international', op: 'eq', value: true });
  }
  if (item.route === 'domestic')
    parts.push({ field: 'trip.international', op: 'eq', value: false });
  return parts.length === 0 ? ALWAYS : { all: parts };
}

/**
 * Copies the active items from the old flat packing list into the working copy as items and
 * rules. Everything lands as "recommended", never essential, and conditions the team has not yet
 * confirmed stay suggestions. Safe to run twice: items already copied are skipped.
 */
export async function importLegacyItems(actor: Actor): Promise<{ added: number; skipped: number }> {
  return withTransaction(async (session) => {
    const draft = await getDraft();
    const legacy = await PackingItemModel.find({ active: true }, null, { session }).lean<
      PackingItemRecord[]
    >();
    const done = new Set(draft.importedLegacyIds);
    const content: BundleContent = JSON.parse(JSON.stringify(draft.content)) as BundleContent;
    const itemKeys = new Set(content.items.map((i) => i.key));
    const ruleKeys = new Set(content.rules.map((r) => r.key));
    const imported: string[] = [];
    for (const row of legacy) {
      const id = String(row._id);
      if (done.has(id)) continue;
      const key = `legacy-${id}`;
      if (itemKeys.has(key) || ruleKeys.has(key)) continue;
      const when = legacyCondition(row);
      const item: ItemDef = {
        key,
        label: row.label,
        bag: 'either',
        ...(row.profile === 'shared' ? { shareable: true } : {}),
      };
      const rule: Rule = {
        key,
        itemKey: key,
        group: 'imported',
        scope: row.profile === 'shared' ? 'trip' : 'traveller',
        kind: 'recommend',
        category: 'recommended',
        when,
        onUnknown: 'as_conditional',
        reason: row.note?.trim() || 'Commonly packed for this kind of trip.',
      };
      content.items.push(item);
      content.rules.push(rule);
      imported.push(id);
    }
    if (imported.length > 0) {
      await PackingDraftModel.updateOne(
        { _id: DRAFT_ID },
        {
          $set: { content, updatedBy: actor.actorId },
          $inc: { revision: 1 },
          $addToSet: { importedLegacyIds: { $each: imported } },
        },
        { session },
      );
    }
    await recordAudit(
      {
        actorId: actor.actorId,
        action: 'packing_draft.import_legacy',
        outcome: 'success',
        requestId: actor.requestId,
        resourceType: 'packing_draft',
        resourceId: DRAFT_ID,
        detail: { added: imported.length, skipped: legacy.length - imported.length },
      },
      session,
    );
    return { added: imported.length, skipped: legacy.length - imported.length };
  });
}

/** getActiveBundle for the apps: the published packing rules, kept for a few minutes. */
export function getActiveBundleRef(): Promise<MasterBundle | null> {
  return refCached('packing-bundle', getActiveBundle);
}
