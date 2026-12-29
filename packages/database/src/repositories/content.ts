import type { ClientSession, Types } from 'mongoose';
import { withTransaction } from '../connection';
import { DuplicateError, InvalidStateError, NotFoundError, VersionConflictError } from '../errors';
import { AdminUserModel } from '../models/admin-user';
import { ApiClientModel } from '../models/api-client';
import { AuditLogModel } from '../models/audit-log';
import { PackingItemModel, type PackingItemRecord } from '../models/packing-item';
import { PlaceModel, type PlaceImage, type PlaceRecord } from '../models/place';
import { recordAudit } from './admin';

type Actor = { actorId: Types.ObjectId; requestId: string };

const norm = (v: string | undefined) => (v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
/** Case-insensitive matching that the collated indexes on places can serve (strength 2 ignores case). */
const CI = { locale: 'en', strength: 2 } as const;
const escapeRegex = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function isDuplicateKey(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000;
}

function cursorFilter(cursor: string | undefined, direction: 'desc' | 'asc') {
  if (!cursor) return {};
  return { _id: direction === 'desc' ? { $lt: cursor } : { $gt: cursor } };
}

// ---------- places ----------

export type PlaceFields = Omit<
  PlaceRecord,
  '_id' | 'dedupeKey' | 'createdBy' | 'updatedBy' | '__v' | 'verifiedOn'
> & { verifiedOn?: string };

const PLACE_OPTIONAL_KEYS = [
  'country',
  'locality',
  'address',
  'airportCode',
  'latitude',
  'longitude',
  'zone',
  'priceTier',
  'category',
  'rating',
  'shopCategoryOther',
  'averageSpendInr',
  'signatureItem',
  'hoursNote',
  'description',
  'insight',
  'whatToEat',
  'whatNotToEat',
] as const;

const placeKey = (f: PlaceFields) => [f.kind, norm(f.city), norm(f.name), norm(f.zone)].join('|');
const toDate = (d: string | undefined) => (d ? new Date(`${d}T00:00:00.000Z`) : undefined);

export async function listPlaces(filter: {
  kind?: PlaceRecord['kind'];
  status?: PlaceRecord['status'];
  airportCode?: string;
  city?: string;
  verified?: 'yes' | 'no';
  photos?: 'with' | 'without';
  q?: string;
  page: number;
  limit: number;
}) {
  const query: Record<string, unknown> = {};
  if (filter.kind) query.kind = filter.kind;
  if (filter.status) query.status = filter.status;
  if (filter.airportCode) query.airportCode = filter.airportCode;
  if (filter.city) query.city = new RegExp(`^${escapeRegex(filter.city)}$`, 'i');
  if (filter.verified) query.verifiedOn = { $exists: filter.verified === 'yes' };
  if (filter.photos) query['images.0'] = { $exists: filter.photos === 'with' };
  if (filter.q) {
    const re = new RegExp(escapeRegex(filter.q), 'i');
    query.$or = [{ name: re }, { city: re }, { locality: re }];
  }
  // The page and the total come from the same filter, in parallel. Newest first, by _id, which
  // every filter index ends with, so the sort needs no extra step.
  const [items, total] = await Promise.all([
    PlaceModel.find(query)
      .sort({ _id: -1 })
      .skip((filter.page - 1) * filter.limit)
      .limit(filter.limit)
      .lean<PlaceRecord[]>(),
    PlaceModel.countDocuments(query),
  ]);
  return {
    items,
    page: filter.page,
    limit: filter.limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / filter.limit)),
  };
}

/** The airports and cities that have places, for the filter lists. */
export async function placeFilterOptions() {
  const [airports, cities] = await Promise.all([
    PlaceModel.distinct('airportCode', { airportCode: { $exists: true, $ne: '' } }),
    PlaceModel.distinct('city'),
  ]);
  const sort = (v: unknown[]) => (v as string[]).filter(Boolean).sort((a, b) => a.localeCompare(b));
  return { airports: sort(airports), cities: sort(cities) };
}

function applyPlace(doc: InstanceType<typeof PlaceModel>, fields: PlaceFields) {
  doc.set({
    kind: fields.kind,
    name: fields.name,
    city: fields.city,
    status: fields.status,
    verifiedOn: toDate(fields.verifiedOn),
    dedupeKey: placeKey(fields),
  });
  for (const key of PLACE_OPTIONAL_KEYS) doc.set(key, fields[key]);
  doc.set(
    'shopCategories',
    fields.kind === 'shop' && fields.shopCategories?.length ? fields.shopCategories : undefined,
  );
  // Cuisines belong to cafes: any other kind keeps none.
  doc.set(
    'cuisines',
    fields.kind === 'cafe' && fields.cuisines?.length ? fields.cuisines : undefined,
  );
  // Only an explicit "in the city" is stored; anything else means inside the airport.
  doc.set('inAirport', fields.inAirport === false ? false : undefined);
}

export async function createPlace(fields: PlaceFields, actor: Actor): Promise<PlaceRecord> {
  try {
    return await withTransaction(async (session) => {
      const doc = new PlaceModel({ createdBy: actor.actorId, updatedBy: actor.actorId });
      applyPlace(doc, fields);
      await doc.save({ session });
      await recordAudit(
        {
          actorId: actor.actorId,
          action: 'place.create',
          outcome: 'success',
          requestId: actor.requestId,
          resourceType: 'place',
          resourceId: String(doc._id),
          detail: { name: doc.name, ...(doc.airportCode ? { airport: doc.airportCode } : {}) },
        },
        session,
      );
      return doc.toObject() as PlaceRecord;
    });
  } catch (err) {
    throw isDuplicateKey(err) ? new DuplicateError() : err;
  }
}

export async function updatePlace(
  id: string,
  fields: PlaceFields,
  expectedVersion: number,
  actor: Actor,
): Promise<PlaceRecord> {
  try {
    return await withTransaction(async (session) => {
      const doc = await PlaceModel.findById(id).session(session);
      if (!doc) throw new NotFoundError();
      if (doc.__v !== expectedVersion) throw new VersionConflictError();
      const before = doc.toObject() as unknown as Record<string, unknown>;
      applyPlace(doc, fields);
      doc.updatedBy = actor.actorId;
      // Which fields changed, by name only, so a reviewer sees what was edited.
      const after = doc.toObject() as unknown as Record<string, unknown>;
      const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])]
        .filter(
          (k) => !['_id', '__v', 'updatedAt', 'updatedBy', 'createdAt', 'createdBy'].includes(k),
        )
        .filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
      await doc.save({ session });
      await recordAudit(
        {
          actorId: actor.actorId,
          action: 'place.update',
          outcome: 'success',
          requestId: actor.requestId,
          resourceType: 'place',
          resourceId: id,
          detail: {
            name: doc.name,
            changed: changed.length ? changed.slice(0, 12).join(', ') : 'nothing',
          },
        },
        session,
      );
      return doc.toObject() as PlaceRecord;
    });
  } catch (err) {
    if (isDuplicateKey(err)) throw new DuplicateError();
    if ((err as Error)?.name === 'VersionError') throw new VersionConflictError();
    throw err;
  }
}

/** Deletes a place and returns it, so the caller can remove its photo files. */
export async function deletePlace(id: string, actor: Actor): Promise<PlaceRecord> {
  return withTransaction(async (session) => {
    const removed = await PlaceModel.findByIdAndDelete(id, { session }).lean<PlaceRecord>();
    if (!removed) throw new NotFoundError();
    await recordAudit(
      {
        actorId: actor.actorId,
        action: 'place.delete',
        outcome: 'success',
        requestId: actor.requestId,
        resourceType: 'place',
        resourceId: id,
        detail: {
          name: removed.name,
          ...(removed.airportCode ? { airport: removed.airportCode } : {}),
        },
      },
      session,
    );
    return removed;
  });
}

/** Adds a photo to a place. Refuses once the place already has `max` photos. */
export async function addPlaceImage(
  id: string,
  image: Omit<PlaceImage, '_id'>,
  max: number,
  actor: Actor,
): Promise<PlaceRecord> {
  return withTransaction(async (session) => {
    // One atomic step, so two uploads at once cannot go past the limit.
    const updated = await PlaceModel.findOneAndUpdate(
      { _id: id, [`images.${max - 1}`]: { $exists: false } },
      { $push: { images: image }, $set: { updatedBy: actor.actorId } },
      { new: true, session },
    ).lean<PlaceRecord>();
    if (!updated) {
      if (await PlaceModel.exists({ _id: id }).session(session)) {
        throw new InvalidStateError(
          `A place can have up to ${max} photos. Remove one to add another.`,
        );
      }
      throw new NotFoundError();
    }
    await recordAudit(
      {
        actorId: actor.actorId,
        action: 'place.image_add',
        outcome: 'success',
        requestId: actor.requestId,
        resourceType: 'place',
        resourceId: id,
      },
      session,
    );
    return updated;
  });
}

/** Removes a photo from a place and returns it, so the stored file can be deleted. */
export async function removePlaceImage(
  id: string,
  imageId: string,
  actor: Actor,
): Promise<PlaceImage> {
  return withTransaction(async (session) => {
    const before = await PlaceModel.findOneAndUpdate(
      { _id: id, 'images._id': imageId },
      { $pull: { images: { _id: imageId } }, $set: { updatedBy: actor.actorId } },
      { new: false, session },
    ).lean<PlaceRecord>();
    const removed = before?.images?.find((i) => String(i._id) === imageId);
    if (!before || !removed) throw new NotFoundError();
    await recordAudit(
      {
        actorId: actor.actorId,
        action: 'place.image_remove',
        outcome: 'success',
        requestId: actor.requestId,
        resourceType: 'place',
        resourceId: id,
      },
      session,
    );
    return removed;
  });
}

// ---------- packing items ----------

export type PackingFields = Omit<
  PackingItemRecord,
  '_id' | 'dedupeKey' | 'createdBy' | 'updatedBy' | '__v'
>;

const packingKey = (f: PackingFields) => [f.profile, f.route, norm(f.label)].join('|');

export async function listPackingItems(filter: { limit: number; cursor?: string }) {
  const rows = await PackingItemModel.find(cursorFilter(filter.cursor, 'asc'))
    .sort({ _id: 1 })
    .limit(filter.limit + 1)
    .lean<PackingItemRecord[]>();
  const hasMore = rows.length > filter.limit;
  const items = hasMore ? rows.slice(0, filter.limit) : rows;
  return { items, nextCursor: hasMore ? String(items[items.length - 1]?._id) : null };
}

function applyPacking(doc: InstanceType<typeof PackingItemModel>, fields: PackingFields) {
  doc.set({
    label: fields.label,
    profile: fields.profile,
    route: fields.route,
    active: fields.active,
    note: fields.note,
    dedupeKey: packingKey(fields),
  });
}

export async function createPackingItem(
  fields: PackingFields,
  actor: Actor,
): Promise<PackingItemRecord> {
  try {
    return await withTransaction(async (session) => {
      const doc = new PackingItemModel({ createdBy: actor.actorId, updatedBy: actor.actorId });
      applyPacking(doc, fields);
      await doc.save({ session });
      await recordAudit(
        {
          actorId: actor.actorId,
          action: 'packing_item.create',
          outcome: 'success',
          requestId: actor.requestId,
          resourceType: 'packing_item',
          resourceId: String(doc._id),
        },
        session,
      );
      return doc.toObject() as PackingItemRecord;
    });
  } catch (err) {
    throw isDuplicateKey(err) ? new DuplicateError() : err;
  }
}

export async function updatePackingItem(
  id: string,
  fields: PackingFields,
  expectedVersion: number,
  actor: Actor,
): Promise<PackingItemRecord> {
  try {
    return await withTransaction(async (session: ClientSession) => {
      const doc = await PackingItemModel.findById(id).session(session);
      if (!doc) throw new NotFoundError();
      if (doc.__v !== expectedVersion) throw new VersionConflictError();
      applyPacking(doc, fields);
      doc.updatedBy = actor.actorId;
      await doc.save({ session });
      await recordAudit(
        {
          actorId: actor.actorId,
          action: 'packing_item.update',
          outcome: 'success',
          requestId: actor.requestId,
          resourceType: 'packing_item',
          resourceId: id,
        },
        session,
      );
      return doc.toObject() as PackingItemRecord;
    });
  } catch (err) {
    if (isDuplicateKey(err)) throw new DuplicateError();
    if ((err as Error)?.name === 'VersionError') throw new VersionConflictError();
    throw err;
  }
}

// ---------- audit + overview ----------

export async function listAudit(filter: { limit: number; cursor?: string }) {
  const rows = await AuditLogModel.find(cursorFilter(filter.cursor, 'desc'))
    .sort({ _id: -1 })
    .limit(filter.limit + 1)
    .lean();
  const hasMore = rows.length > filter.limit;
  const items = hasMore ? rows.slice(0, filter.limit) : rows;
  const actorIds = [...new Set(items.flatMap((r) => (r.actorId ? [String(r.actorId)] : [])))];
  const placeIds = [
    ...new Set(
      items.flatMap((r) =>
        r.resourceType === 'place' && r.resourceId && /^[a-f\d]{24}$/i.test(r.resourceId)
          ? [r.resourceId]
          : [],
      ),
    ),
  ];
  // One small lookup per kind, for the whole page: admins, then app API keys, then place names.
  const [users, clients, places] = await Promise.all([
    actorIds.length
      ? AdminUserModel.find({ _id: { $in: actorIds } }, { email: 1 }).lean()
      : Promise.resolve([]),
    actorIds.length
      ? ApiClientModel.find({ _id: { $in: actorIds } }, { name: 1 }).lean()
      : Promise.resolve([]),
    placeIds.length
      ? PlaceModel.find({ _id: { $in: placeIds } }, { name: 1 }).lean()
      : Promise.resolve([]),
  ]);
  const emailById = new Map(users.map((u) => [String(u._id), u.email]));
  const clientById = new Map(clients.map((c) => [String(c._id), c.name]));
  const placeById = new Map(places.map((p) => [String(p._id), p.name]));
  return {
    items: items.map((r) => ({
      id: String((r as { _id: unknown })._id),
      at: r.at,
      action: r.action,
      outcome: r.outcome,
      actor: r.actorId
        ? (emailById.get(String(r.actorId)) ?? clientById.get(String(r.actorId)) ?? null)
        : null,
      actorKind: (r.actorId && emailById.has(String(r.actorId))
        ? 'admin'
        : r.actorId && clientById.has(String(r.actorId))
          ? 'app'
          : 'unknown') as 'admin' | 'app' | 'unknown',
      ...(r.resourceType && r.resourceId
        ? {
            target: {
              type: r.resourceType,
              id: r.resourceId,
              ...(() => {
                // A place shows its current name; anything else shows the name saved with the entry.
                const name =
                  (r.resourceType === 'place' ? placeById.get(r.resourceId) : undefined) ??
                  r.detail?.name;
                return typeof name === 'string' ? { name } : {};
              })(),
            },
          }
        : {}),
      ...(() => {
        // The name is shown as the target, so it is not repeated as a detail.
        const rest = Object.fromEntries(
          Object.entries(r.detail ?? {}).filter(([k]) => !(r.resourceId && k === 'name')),
        );
        return Object.keys(rest).length
          ? { detail: rest as Record<string, string | number | boolean> }
          : {};
      })(),
      requestId: r.requestId,
    })),
    nextCursor: hasMore ? String((items[items.length - 1] as { _id: unknown })._id) : null,
  };
}

export async function countContent() {
  const [places, packing] = await Promise.all([
    PlaceModel.aggregate<{ _id: { kind: string; status: string }; n: number }>([
      { $group: { _id: { kind: '$kind', status: '$status' }, n: { $sum: 1 } } },
    ]),
    PackingItemModel.aggregate<{ _id: boolean; n: number }>([
      { $group: { _id: '$active', n: { $sum: 1 } } },
    ]),
  ]);
  return { places, packing };
}

/**
 * Published cafés, shops, places of interest and lounges for an airport: those the team
 * filed under the airport itself, plus those filed under the same city. Airport outlets come first.
 */
export async function listLocalGuruPlaces(
  airportCode: string,
  city: string | undefined,
  kinds: Array<PlaceRecord['kind']>,
  limit: number,
  /** Cafes serving at least one of these cuisine codes. Applied before the limit. */
  cuisines?: string[],
  /** Shops selling at least one of these category codes. Applied before the limit. */
  shopCategories?: string[],
): Promise<PlaceRecord[]> {
  const code = airportCode.toUpperCase();
  // An exact, case-insensitive match served by the collated indexes on the place model.
  const or: Array<Record<string, unknown>> = [{ airportCode: code }];
  if (city) or.push({ city });
  const rows = await PlaceModel.find({
    kind: { $in: kinds },
    status: 'published',
    $or: or,
    ...(cuisines?.length ? { cuisines: { $in: cuisines } } : {}),
    ...(shopCategories?.length ? { shopCategories: { $in: shopCategories } } : {}),
  })
    .collation(CI)
    .sort({ verifiedOn: -1, name: 1 })
    .limit(limit)
    .lean<PlaceRecord[]>();
  // Outlets inside the airport first, then the rest of the city; order otherwise unchanged.
  return [
    ...rows.filter((r) => r.airportCode === code && r.inAirport !== false),
    ...rows.filter((r) => !(r.airportCode === code && r.inAirport !== false)),
  ];
}

/**
 * Published hotels for a destination: the ones filed under the arrival airport, or in the same
 * city. Most recently checked first. There is no "popularity" signal in the data yet, so nothing
 * here claims one.
 */
export async function listHotelsForDestination(
  airportCode: string,
  city: string | undefined,
  limit: number,
): Promise<PlaceRecord[]> {
  const or: Array<Record<string, unknown>> = [{ airportCode: airportCode.toUpperCase() }];
  if (city) {
    or.push({ city: new RegExp(`^${city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
  }
  return PlaceModel.find({ kind: 'hotel', status: 'published', $or: or })
    .sort({ verifiedOn: -1, name: 1 })
    .limit(limit)
    .lean<PlaceRecord[]>();
}
