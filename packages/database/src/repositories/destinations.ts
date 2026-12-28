import type { Types } from 'mongoose';
import { withTransaction } from '../connection';
import { DuplicateError, NotFoundError, VersionConflictError } from '../errors';
import {
  PopularDestinationModel,
  type PopularDestinationRecord,
} from '../models/popular-destination';
import { recordAudit } from './admin';

type Actor = { actorId: Types.ObjectId; requestId: string };

export interface DestinationFields {
  country: string;
  city: string;
  name: string;
  category: PopularDestinationRecord['category'];
  latitude: number;
  longitude: number;
  order?: number | undefined;
  note?: string | undefined;
  verified: boolean;
  airportCodes: string[];
  /** Only set by imports. Otherwise a destination takes the code its city already has. */
  hotelCityCode?: string | undefined;
}

const norm = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ');
const escapeRegex = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const dedupeKeyOf = (f: Pick<DestinationFields, 'country' | 'city' | 'name'>) =>
  [f.country.toUpperCase(), norm(f.city), norm(f.name)].join('|');
const isDuplicateKey = (err: unknown) => (err as { code?: number })?.code === 11000;

/** The next free position at the end of a city's list. */
async function nextOrder(country: string, city: string): Promise<number> {
  const last = await PopularDestinationModel.findOne({ country, city }, { order: 1 })
    .sort({ order: -1 })
    .lean<{ order: number }>();
  return (last?.order ?? 0) + 1;
}

export async function listDestinations(filter: {
  country?: string | undefined;
  city?: string | undefined;
  category?: PopularDestinationRecord['category'] | undefined;
  verified?: 'yes' | 'no' | undefined;
  q?: string | undefined;
  page: number;
  limit: number;
}) {
  const query: Record<string, unknown> = {};
  if (filter.country) query.country = filter.country;
  if (filter.city) query.city = filter.city;
  if (filter.category) query.category = filter.category;
  if (filter.verified) query.verified = filter.verified === 'yes';
  if (filter.q) {
    const re = new RegExp(escapeRegex(filter.q), 'i');
    query.$or = [{ name: re }, { city: re }];
  }
  // The page and the total come from the same filter, in parallel. City by city, in the team's order.
  const [items, total] = await Promise.all([
    PopularDestinationModel.find(query)
      .sort({ city: 1, order: 1, _id: 1 })
      .skip((filter.page - 1) * filter.limit)
      .limit(filter.limit)
      .lean<PopularDestinationRecord[]>(),
    PopularDestinationModel.countDocuments(query),
  ]);
  return {
    items,
    page: filter.page,
    limit: filter.limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / filter.limit)),
  };
}

/** Every city that has destinations, with how many and which airports they serve. */
export async function destinationCities() {
  const rows = await PopularDestinationModel.aggregate<{
    _id: { country: string; city: string };
    count: number;
    codes: string[][];
    hotel: Array<string | null>;
  }>([
    {
      $group: {
        _id: { country: '$country', city: '$city' },
        count: { $sum: 1 },
        codes: { $push: '$airportCodes' },
        hotel: { $addToSet: '$hotelCityCode' },
      },
    },
    { $sort: { '_id.city': 1 } },
  ]);
  return rows.map((r) => {
    const hotelCityCode = r.hotel.find((c): c is string => typeof c === 'string' && c !== '');
    return {
      city: r._id.city,
      country: r._id.country,
      count: r.count,
      airportCodes: [...new Set(r.codes.flat())].sort(),
      ...(hotelCityCode ? { hotelCityCode } : {}),
    };
  });
}

function applyFields(
  doc: {
    set: (path: string, value: unknown) => unknown;
    $unset?: unknown;
  },
  f: DestinationFields,
) {
  doc.set('country', f.country);
  doc.set('city', f.city);
  doc.set('name', f.name);
  doc.set('category', f.category);
  doc.set('latitude', f.latitude);
  doc.set('longitude', f.longitude);
  doc.set('note', f.note ?? undefined);
  doc.set('verified', f.verified);
  doc.set('airportCodes', f.airportCodes);
  doc.set('dedupeKey', dedupeKeyOf(f));
}

/** The hotel city code the city's other rows already carry, so a new row joins them. */
async function cityHotelCode(country: string, city: string): Promise<string | undefined> {
  const sibling = await PopularDestinationModel.findOne(
    { country, city, hotelCityCode: { $exists: true, $ne: '' } },
    { hotelCityCode: 1 },
  ).lean();
  return sibling?.hotelCityCode;
}

export async function createDestination(
  fields: DestinationFields,
  actor: Actor,
): Promise<PopularDestinationRecord> {
  const order = fields.order ?? (await nextOrder(fields.country, fields.city));
  const hotelCityCode = fields.hotelCityCode ?? (await cityHotelCode(fields.country, fields.city));
  try {
    return await withTransaction(async (session) => {
      const doc = new PopularDestinationModel({
        createdBy: actor.actorId,
        updatedBy: actor.actorId,
        order,
      });
      applyFields(doc, fields);
      if (hotelCityCode) doc.set('hotelCityCode', hotelCityCode);
      await doc.save({ session });
      await recordAudit(
        {
          actorId: actor.actorId,
          action: 'destination.create',
          outcome: 'success',
          requestId: actor.requestId,
          resourceType: 'destination',
          resourceId: String(doc._id),
          detail: { name: doc.name, city: doc.city },
        },
        session,
      );
      return doc.toObject() as PopularDestinationRecord;
    });
  } catch (err) {
    throw isDuplicateKey(err) ? new DuplicateError() : err;
  }
}

export async function updateDestination(
  id: string,
  fields: DestinationFields,
  expectedVersion: number,
  actor: Actor,
): Promise<PopularDestinationRecord> {
  // Moving a destination to another city, it takes that city's code (or none).
  const current = await PopularDestinationModel.findById(id, { country: 1, city: 1 }).lean();
  const cityChanged =
    !!current && (current.country !== fields.country || current.city !== fields.city);
  const movedCode = cityChanged ? await cityHotelCode(fields.country, fields.city) : undefined;
  try {
    return await withTransaction(async (session) => {
      const doc = await PopularDestinationModel.findById(id).session(session);
      if (!doc) throw new NotFoundError();
      if (doc.__v !== expectedVersion) throw new VersionConflictError();
      const before = doc.toObject() as unknown as Record<string, unknown>;
      applyFields(doc, fields);
      if (cityChanged) doc.set('hotelCityCode', movedCode);
      if (fields.order !== undefined) doc.order = fields.order;
      doc.updatedBy = actor.actorId;
      const after = doc.toObject() as unknown as Record<string, unknown>;
      // Which fields changed, by name only, so a reviewer sees what was edited.
      const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])]
        .filter(
          (k) =>
            ![
              '_id',
              '__v',
              'updatedAt',
              'updatedBy',
              'createdAt',
              'createdBy',
              'dedupeKey',
            ].includes(k),
        )
        .filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
      await doc.save({ session });
      await recordAudit(
        {
          actorId: actor.actorId,
          action: 'destination.update',
          outcome: 'success',
          requestId: actor.requestId,
          resourceType: 'destination',
          resourceId: id,
          detail: {
            name: doc.name,
            city: doc.city,
            changed: changed.length ? changed.slice(0, 12).join(', ') : 'nothing',
          },
        },
        session,
      );
      return doc.toObject() as PopularDestinationRecord;
    });
  } catch (err) {
    if (isDuplicateKey(err)) throw new DuplicateError();
    if ((err as Error)?.name === 'VersionError') throw new VersionConflictError();
    throw err;
  }
}

export async function deleteDestination(id: string, actor: Actor): Promise<void> {
  await withTransaction(async (session) => {
    const removed = await PopularDestinationModel.findByIdAndDelete(id, {
      session,
    }).lean<PopularDestinationRecord>();
    if (!removed) throw new NotFoundError();
    await recordAudit(
      {
        actorId: actor.actorId,
        action: 'destination.delete',
        outcome: 'success',
        requestId: actor.requestId,
        resourceType: 'destination',
        resourceId: id,
        detail: { name: removed.name, city: removed.city },
      },
      session,
    );
  });
}

/** Sets the airports for every destination of one city, so they never disagree with each other. */
export async function setCityAirports(
  country: string,
  city: string,
  airportCodes: string[],
  /** A number sets it, null clears it, undefined keeps what is there. */
  hotelCityCode: string | null | undefined,
  actor: Actor,
): Promise<number> {
  return withTransaction(async (session) => {
    const res = await PopularDestinationModel.updateMany(
      { country, city },
      {
        $set: {
          airportCodes,
          updatedBy: actor.actorId,
          ...(typeof hotelCityCode === 'string' ? { hotelCityCode } : {}),
        },
        ...(hotelCityCode === null ? { $unset: { hotelCityCode: '' } } : {}),
      },
      { session },
    );
    if (res.matchedCount === 0) throw new NotFoundError();
    await recordAudit(
      {
        actorId: actor.actorId,
        action: 'destination.city_airports',
        outcome: 'success',
        requestId: actor.requestId,
        resourceType: 'destination_city',
        resourceId: `${country}:${city}`,
        detail: {
          name: city,
          airports: airportCodes.join(', ') || 'none',
          ...(hotelCityCode !== undefined ? { hotelCityCode: hotelCityCode ?? 'cleared' } : {}),
          rows: res.matchedCount,
        },
      },
      session,
    );
    return res.matchedCount;
  });
}

/**
 * Adds destinations from a file. A destination already in the list (same country, city and name)
 * is left exactly as it is, so importing again never overwrites what the team has corrected.
 */
export async function importDestinations(
  rows: DestinationFields[],
  actor: Actor,
  invalid: number,
): Promise<{ inserted: number; skipped: number }> {
  // Rows without a position go to the end of their city, counting the ones added in this file.
  const next = new Map<string, number>();
  const ops = [];
  for (const f of rows) {
    const cityKey = `${f.country}|${f.city}`;
    let order = f.order;
    if (order === undefined) {
      const base = next.get(cityKey) ?? (await nextOrder(f.country, f.city)) - 1;
      order = base + 1;
      next.set(cityKey, order);
    }
    ops.push({
      updateOne: {
        filter: { dedupeKey: dedupeKeyOf(f) },
        update: {
          $setOnInsert: {
            country: f.country,
            city: f.city,
            name: f.name,
            category: f.category,
            latitude: f.latitude,
            longitude: f.longitude,
            order,
            ...(f.note ? { note: f.note } : {}),
            verified: f.verified,
            airportCodes: f.airportCodes,
            ...(f.hotelCityCode ? { hotelCityCode: f.hotelCityCode } : {}),
            dedupeKey: dedupeKeyOf(f),
            createdBy: actor.actorId,
            updatedBy: actor.actorId,
          },
        },
        upsert: true,
      },
    });
  }
  const res = ops.length
    ? await PopularDestinationModel.bulkWrite(ops, { ordered: false })
    : { upsertedCount: 0 };
  const inserted = res.upsertedCount;
  const skipped = rows.length - inserted;
  await recordAudit({
    actorId: actor.actorId,
    action: 'destination.import',
    outcome: 'success',
    requestId: actor.requestId,
    detail: { inserted, skipped, invalid },
  });
  return { inserted, skipped };
}

/** The popular destinations of the city an airport serves, in the team's order (FLT-05). */
export async function destinationsForAirport(airportCode: string) {
  const rows = await PopularDestinationModel.find(
    { airportCodes: airportCode.toUpperCase() },
    {
      country: 1,
      city: 1,
      name: 1,
      category: 1,
      latitude: 1,
      longitude: 1,
      hotelCityCode: 1,
      order: 1,
    },
  )
    .sort({ order: 1, _id: 1 })
    .limit(300)
    .lean<
      Array<
        Pick<
          PopularDestinationRecord,
          | 'country'
          | 'city'
          | 'name'
          | 'category'
          | 'latitude'
          | 'longitude'
          | 'hotelCityCode'
          | 'order'
        > & { _id: Types.ObjectId }
      >
    >();
  // An airport normally serves one city. If a team entry ever says otherwise, the city with most
  // destinations wins, so the answer never mixes two cities.
  const byCity = new Map<string, typeof rows>();
  for (const r of rows) byCity.set(r.city, [...(byCity.get(r.city) ?? []), r]);
  const best = [...byCity.values()].sort((a, b) => b.length - a.length)[0] ?? [];
  const code = best.find((r) => r.hotelCityCode)?.hotelCityCode;
  return {
    city: best[0]?.city,
    country: best[0]?.country,
    hotelCityCode: code,
    destinations: best.map((r) => ({
      id: String(r._id),
      name: r.name,
      category: r.category,
      latitude: r.latitude,
      longitude: r.longitude,
    })),
  };
}

/** The destinations of one city with their positions, and the city's hotel code (dashboard hotel check). */
export async function destinationsOfCity(country: string, city: string) {
  const rows = await PopularDestinationModel.find(
    { country: country.toUpperCase(), city },
    { name: 1, latitude: 1, longitude: 1, hotelCityCode: 1, order: 1 },
  )
    .sort({ order: 1, _id: 1 })
    .limit(300)
    .lean<
      Array<
        Pick<PopularDestinationRecord, 'name' | 'latitude' | 'longitude' | 'hotelCityCode'> & {
          _id: Types.ObjectId;
        }
      >
    >();
  return {
    hotelCityCode: rows.find((r) => r.hotelCityCode)?.hotelCityCode,
    destinations: rows.map((r) => ({
      id: String(r._id),
      name: r.name,
      latitude: r.latitude,
      longitude: r.longitude,
    })),
  };
}
