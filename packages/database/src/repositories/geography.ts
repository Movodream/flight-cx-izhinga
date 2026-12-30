import type { Model, Types } from 'mongoose';
import { refCached } from '../ref-cache';
import type {
  AirportRef,
  ClimateProfile,
  CountryRef,
  ElectricalProfile,
  GeoRefs,
} from '@izhinga/packing-engine';
import { DuplicateError, NotFoundError } from '../errors';
import {
  GeoAirportCorrectionModel,
  GeoAirportModel,
  GeoClimateModel,
  GeoCountryModel,
  GeoDatasetModel,
  GeoElectricalModel,
  GeoSubdivisionModel,
  type GeoAirportCorrectionRecord,
  type GeoAirportRecord,
  type GeoClimateRecord,
  type GeoCountryRecord,
  type GeoDatasetRecord,
  type GeoElectricalRecord,
  type GeoSubdivisionRecord,
} from '../models/geography';
import { recordAudit } from './admin';

type Actor = { actorId: Types.ObjectId; requestId: string };

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------- import (used by the import script, never by web requests) ----------

export interface ImportBatch<T> {
  dataset: Omit<GeoDatasetRecord, '_id' | 'importedAt' | 'kept'>;
  rows: T[];
}

async function replaceAll<T extends object>(
  model: { bulkWrite: (ops: never[], opts: { ordered: boolean }) => Promise<unknown> },
  keyField: string,
  rows: T[],
): Promise<void> {
  // Upsert in chunks so a failure part-way leaves every row either old or new, never half-written.
  for (let i = 0; i < rows.length; i += 1000) {
    const ops = rows.slice(i, i + 1000).map((row) => ({
      updateOne: {
        filter: { [keyField]: (row as Record<string, unknown>)[keyField] },
        update: { $set: row },
        upsert: true,
      },
    }));
    await model.bulkWrite(ops as never[], { ordered: false });
  }
}

export async function importCountries(batch: ImportBatch<GeoCountryRecord>): Promise<number> {
  await replaceAll(GeoCountryModel, 'code', batch.rows);
  await GeoDatasetModel.create({
    ...batch.dataset,
    kept: batch.rows.length,
    importedAt: new Date(),
  });
  return batch.rows.length;
}
export async function importSubdivisions(
  batch: ImportBatch<GeoSubdivisionRecord>,
): Promise<number> {
  await replaceAll(GeoSubdivisionModel, 'code', batch.rows);
  await GeoDatasetModel.create({
    ...batch.dataset,
    kept: batch.rows.length,
    importedAt: new Date(),
  });
  return batch.rows.length;
}
export async function importAirports(batch: ImportBatch<GeoAirportRecord>): Promise<number> {
  await replaceAll(GeoAirportModel, 'iata', batch.rows);
  await GeoDatasetModel.create({
    ...batch.dataset,
    kept: batch.rows.length,
    importedAt: new Date(),
  });
  return batch.rows.length;
}

// ---------- reading ----------

export interface GeoStatus {
  countries: number;
  subdivisions: number;
  airports: number;
  climateProfiles: number;
  electricalProfiles: number;
  datasets: GeoDatasetRecord[];
}

export async function geoStatus(): Promise<GeoStatus> {
  const [countries, subdivisions, airports, climateProfiles, electricalProfiles, all] =
    await Promise.all([
      GeoCountryModel.estimatedDocumentCount(),
      GeoSubdivisionModel.estimatedDocumentCount(),
      GeoAirportModel.estimatedDocumentCount(),
      GeoClimateModel.estimatedDocumentCount(),
      GeoElectricalModel.estimatedDocumentCount(),
      GeoDatasetModel.find().sort({ importedAt: -1 }).limit(50).lean<GeoDatasetRecord[]>(),
    ]);
  // Newest import per dataset key.
  const seen = new Set<string>();
  const datasets = all.filter((d) => (seen.has(d.key) ? false : (seen.add(d.key), true)));
  return { countries, subdivisions, airports, climateProfiles, electricalProfiles, datasets };
}

export async function listCountries(): Promise<GeoCountryRecord[]> {
  return GeoCountryModel.find().sort({ name: 1 }).lean<GeoCountryRecord[]>();
}

/** An airport as the team sees it: the dataset's record with any correction laid over it. */
export interface AirportView extends GeoAirportRecord {
  /** True when a team correction changed what is shown. */
  corrected?: boolean;
  /** The name in the open dataset, kept so the change stays visible. */
  importedName?: string;
  aliases?: string[];
}

/** Lays team corrections over imported airports. The stored records are never changed. */
async function overlayCorrections(rows: GeoAirportRecord[]): Promise<AirportView[]> {
  if (rows.length === 0) return rows;
  const found = await GeoAirportCorrectionModel.find({ iata: { $in: rows.map((r) => r.iata) } })
    .select('iata name municipality aliases')
    .lean<GeoAirportCorrectionRecord[]>();
  if (found.length === 0) return rows;
  const by = new Map(found.map((c) => [c.iata, c]));
  return rows.map((r) => {
    const c = by.get(r.iata);
    if (!c) return r;
    const view: AirportView = { ...r, corrected: true, importedName: r.name, aliases: c.aliases };
    if (c.name) view.name = c.name;
    if (c.municipality) view.municipality = c.municipality;
    return view;
  });
}

/** Airports whose correction mentions the text, so a current or former name finds them. */
async function correctedMatches(rx: RegExp): Promise<string[]> {
  const found = await GeoAirportCorrectionModel.find({
    $or: [{ name: rx }, { municipality: rx }, { aliases: rx }],
  })
    .select('iata')
    .lean<Array<{ iata: string }>>();
  return found.map((c) => c.iata);
}

export async function searchAirports(query: string, limit = 20): Promise<AirportView[]> {
  const q = query.trim().slice(0, 60);
  if (q.length < 2) return [];
  const rx = new RegExp(escapeRegex(q), 'i');
  const exact = /^[a-z]{3}$/i.test(q)
    ? await GeoAirportModel.findOne({ iata: q.toUpperCase() }).lean<GeoAirportRecord>()
    : null;
  const viaCorrection = await correctedMatches(rx);
  const rest = await GeoAirportModel.find({
    $or: [{ name: rx }, { municipality: rx }, { iata: rx }, { iata: { $in: viaCorrection } }],
  })
    // Larger airports first: a traveller searching "Delhi" means the main one.
    .sort({ kind: 1, name: 1 })
    .limit(limit)
    .lean<GeoAirportRecord[]>();
  return overlayCorrections(exact ? [exact, ...rest.filter((a) => a.iata !== exact.iata)] : rest);
}

/**
 * Airports in a country, narrowed to a city when one is given, for the place form's dropdown. Only
 * airports with a code are useful there. Larger airports come first.
 */
export async function airportsInPlace(
  country: string,
  city: string | undefined,
  limit = 40,
): Promise<AirportView[]> {
  const q = city?.trim().slice(0, 60);
  const filter: Record<string, unknown> = { country: country.toUpperCase(), iata: /^[A-Z]{3}$/ };
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ municipality: rx }, { name: rx }];
  }
  const rows = await GeoAirportModel.find(filter)
    .sort({ kind: 1, name: 1 })
    .limit(limit)
    .lean<GeoAirportRecord[]>();
  return overlayCorrections(rows);
}

/** The cities that have an airport in a country, for the place form's city list. */
export async function citiesInCountry(country: string): Promise<string[]> {
  const names = (await GeoAirportModel.distinct('municipality', {
    country: country.toUpperCase(),
    iata: /^[A-Z]{3}$/,
    municipality: { $nin: [null, ''] },
  })) as string[];
  return [...new Set(names.map((n) => n.trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  );
}

/**
 * Lets the team add an airport the open data does not have. It is stored with the dataset name
 * "team", so it is never mistaken for imported data, and a code that already exists is refused.
 */
export async function addAirport(
  input: {
    iata: string;
    name: string;
    city: string;
    country: string;
    latitude: number;
    longitude: number;
  },
  actor: Actor,
): Promise<AirportView> {
  if (!(await GeoCountryModel.exists({ code: input.country }))) throw new NotFoundError();
  let row: GeoAirportRecord;
  try {
    row = (
      await GeoAirportModel.create({
        iata: input.iata,
        name: input.name,
        municipality: input.city,
        country: input.country,
        latitude: input.latitude,
        longitude: input.longitude,
        kind: 'small_airport',
        dataset: 'team',
      })
    ).toObject() as GeoAirportRecord;
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw new DuplicateError();
    throw err;
  }
  await recordAudit({
    actorId: actor.actorId,
    action: 'geo_airport.create',
    outcome: 'success',
    requestId: actor.requestId,
    resourceType: 'geo_airport',
    resourceId: input.iata,
    detail: { country: input.country },
  });
  return row;
}

export async function getAirport(iata: string): Promise<AirportView | null> {
  const row = await GeoAirportModel.findOne({ iata: iata.toUpperCase() }).lean<GeoAirportRecord>();
  if (!row) return null;
  return (await overlayCorrections([row]))[0] ?? null;
}

// ---------- team corrections to airport names ----------

export async function listCorrections(): Promise<GeoAirportCorrectionRecord[]> {
  return GeoAirportCorrectionModel.find().sort({ iata: 1 }).lean<GeoAirportCorrectionRecord[]>();
}

export async function saveCorrection(
  input: Omit<GeoAirportCorrectionRecord, 'updatedBy' | 'updatedAt'>,
  actor: Actor,
): Promise<void> {
  // A correction must lay over a real airport. Inventing a new airport is not what this is for.
  if (!(await GeoAirportModel.exists({ iata: input.iata }))) throw new NotFoundError();
  // Unset fields are removed rather than stored empty, so "no correction here" stays honest.
  const set: Record<string, unknown> = {
    aliases: input.aliases,
    source: input.source,
    verifiedOn: input.verifiedOn,
    updatedBy: actor.actorId,
  };
  const unset: Record<string, 1> = {};
  if (input.name) set.name = input.name;
  else unset.name = 1;
  if (input.municipality) set.municipality = input.municipality;
  else unset.municipality = 1;
  await GeoAirportCorrectionModel.updateOne(
    { iata: input.iata },
    { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
    { upsert: true },
  );
  await recordAudit({
    actorId: actor.actorId,
    action: 'geo_airport_correction.save',
    outcome: 'success',
    requestId: actor.requestId,
    resourceType: 'geo_airport_correction',
    resourceId: input.iata,
    detail: { source: input.source, verifiedOn: input.verifiedOn },
  });
}

export async function deleteCorrection(iata: string, actor: Actor): Promise<void> {
  const res = await GeoAirportCorrectionModel.deleteOne({ iata });
  if (res.deletedCount === 0) throw new NotFoundError();
  await recordAudit({
    actorId: actor.actorId,
    action: 'geo_airport_correction.delete',
    outcome: 'success',
    requestId: actor.requestId,
    resourceType: 'geo_airport_correction',
    resourceId: iata,
  });
}

// ---------- cleaning up placeholder regions ----------

/**
 * OurAirports files airports with no known region under a placeholder "unassigned" region
 * (code ending -U-A). It is not a real place, so it is removed, and airports that pointed at it
 * simply have no region. Safe to run again.
 */
export async function removePlaceholderRegions(): Promise<{
  regionsRemoved: number;
  airportsUpdated: number;
}> {
  const placeholder = /-U-A$/;
  const airports = await GeoAirportModel.updateMany(
    { subdivision: placeholder },
    { $unset: { subdivision: 1 } },
  );
  const regions = await GeoSubdivisionModel.deleteMany({ code: placeholder });
  return { regionsRemoved: regions.deletedCount, airportsUpdated: airports.modifiedCount };
}

// ---------- team-entered climate and electrical profiles ----------

export async function listClimate(): Promise<GeoClimateRecord[]> {
  return GeoClimateModel.find().sort({ scope: 1, ref: 1 }).lean<GeoClimateRecord[]>();
}
export async function saveClimate(
  input: Omit<GeoClimateRecord, 'updatedBy'>,
  actor: Actor,
): Promise<void> {
  await GeoClimateModel.updateOne(
    { scope: input.scope, ref: input.ref },
    { $set: { ...input, updatedBy: actor.actorId } },
    { upsert: true },
  );
  await recordAudit({
    actorId: actor.actorId,
    action: 'geo_climate.save',
    outcome: 'success',
    requestId: actor.requestId,
    resourceType: 'geo_climate',
    resourceId: `${input.scope}:${input.ref}`,
    detail: { source: input.source, verifiedOn: input.verifiedOn },
  });
}
export async function deleteClimate(
  scope: 'airport' | 'country',
  ref: string,
  actor: Actor,
): Promise<void> {
  const res = await GeoClimateModel.deleteOne({ scope, ref });
  if (res.deletedCount === 0) throw new NotFoundError();
  await recordAudit({
    actorId: actor.actorId,
    action: 'geo_climate.delete',
    outcome: 'success',
    requestId: actor.requestId,
    resourceType: 'geo_climate',
    resourceId: `${scope}:${ref}`,
  });
}

export async function listElectrical(): Promise<GeoElectricalRecord[]> {
  return GeoElectricalModel.find().sort({ country: 1 }).lean<GeoElectricalRecord[]>();
}
export async function saveElectrical(
  input: Omit<GeoElectricalRecord, 'updatedBy'>,
  actor: Actor,
): Promise<void> {
  await GeoElectricalModel.updateOne(
    { country: input.country },
    { $set: { ...input, updatedBy: actor.actorId } },
    { upsert: true },
  );
  await recordAudit({
    actorId: actor.actorId,
    action: 'geo_electrical.save',
    outcome: 'success',
    requestId: actor.requestId,
    resourceType: 'geo_electrical',
    resourceId: input.country,
    detail: { source: input.source, verifiedOn: input.verifiedOn },
  });
}
export async function deleteElectrical(country: string, actor: Actor): Promise<void> {
  const res = await GeoElectricalModel.deleteOne({ country });
  if (res.deletedCount === 0) throw new NotFoundError();
  await recordAudit({
    actorId: actor.actorId,
    action: 'geo_electrical.delete',
    outcome: 'success',
    requestId: actor.requestId,
    resourceType: 'geo_electrical',
    resourceId: country,
  });
}

// ---------- the resolver ----------

export interface DestinationQuery {
  airport?: string | undefined;
  country?: string | undefined;
}

export interface Resolved {
  refs: GeoRefs;
  /** What matched, in plain words, so the dashboard can show how far we got. */
  trail: string[];
}

/**
 * Finds what we know about a destination: IATA airport first, then country. Anything not found is
 * simply absent. A destination we cannot resolve is not an error, the caller carries on with a
 * neutral list.
 */
export async function resolveDestination(q: DestinationQuery): Promise<Resolved> {
  const refs: GeoRefs = {};
  const trail: string[] = [];
  let countryCode = q.country?.toUpperCase();

  if (q.airport) {
    const a = await getAirport(q.airport);
    if (a) {
      const ref: AirportRef = {
        iata: a.iata,
        name: a.name,
        latitude: a.latitude,
        longitude: a.longitude,
        country: a.country,
        elevationM: a.elevationM,
        subdivision: a.subdivision,
        municipality: a.municipality,
      };
      refs.airport = ref;
      countryCode = a.country;
      trail.push(`Airport ${a.iata} found (${a.name}).`);
    } else trail.push(`Airport ${q.airport.toUpperCase()} is not in the reference data.`);
  }

  if (countryCode) {
    const c = await GeoCountryModel.findOne({ code: countryCode }).lean<GeoCountryRecord>();
    if (c) {
      const ref: CountryRef = {
        code: c.code,
        name: c.name,
        region: c.region,
        subregion: c.subregion,
      };
      refs.country = ref;
      trail.push(`Country ${c.code} found (${c.name}).`);
    } else trail.push(`Country ${countryCode} is not in the reference data.`);
  }

  const toClimate = (r: GeoClimateRecord): ClimateProfile => ({
    months: r.months,
    wetMonths: r.wetMonths && r.wetMonths.length > 0 ? r.wetMonths : undefined,
    source: r.source,
    verifiedOn: r.verifiedOn,
    validUntil: r.validUntil,
  });
  const byAirport = refs.airport
    ? await GeoClimateModel.findOne({
        scope: 'airport',
        ref: refs.airport.iata,
      }).lean<GeoClimateRecord>()
    : null;
  const byCountry =
    !byAirport && countryCode
      ? await GeoClimateModel.findOne({
          scope: 'country',
          ref: countryCode,
        }).lean<GeoClimateRecord>()
      : null;
  const climate = byAirport ?? byCountry;
  if (climate) {
    refs.climate = toClimate(climate);
    trail.push(`Climate profile found for the ${climate.scope} (${climate.ref}).`);
  } else trail.push('No climate profile entered for this place.');

  if (countryCode) {
    const e = await GeoElectricalModel.findOne({
      country: countryCode,
    }).lean<GeoElectricalRecord>();
    if (e) {
      const ref: ElectricalProfile = {
        plugTypes: e.plugTypes,
        voltageV: e.voltageV,
        frequencyHz: e.frequencyHz,
        source: e.source,
        verifiedOn: e.verifiedOn,
        validUntil: e.validUntil,
      };
      refs.electrical = ref;
      trail.push(`Plug and voltage profile found for ${countryCode}.`);
    } else trail.push(`No plug and voltage profile entered for ${countryCode}.`);
  }
  return { refs, trail };
}

// ---------- browsing and quality checks (admin dashboard) ----------

export type BrowseKind = 'countries' | 'regions' | 'airports';

export interface BrowseQuery {
  kind: BrowseKind;
  q?: string | undefined;
  /** ISO alpha-2 country filter for regions and airports. */
  country?: string | undefined;
  /** Continent filter for countries, for example Asia. */
  continent?: string | undefined;
  /** Airport size filter: large_airport, medium_airport or small_airport. */
  size?: string | undefined;
  /** Airport region code filter, for example IN-MH. */
  region?: string | undefined;
  /** Countries only: show those with or without team-entered data. */
  climate?: 'yes' | 'no' | undefined;
  plugs?: 'yes' | 'no' | undefined;
  /** Airports only: show those with or without a team correction. */
  corrected?: 'yes' | 'no' | undefined;
  sort?: string | undefined;
  dir?: 'asc' | 'desc' | undefined;
  page: number;
  pageSize: number;
}

export interface BrowseResult {
  kind: BrowseKind;
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  rows: Array<Record<string, unknown>>;
  /** Choices for the filter drop-downs. Only sent for countries. */
  facets?: { continents: string[] };
}

const SORTS: Record<BrowseKind, string[]> = {
  countries: ['name', 'code', 'region'],
  regions: ['name', 'code', 'country'],
  airports: ['iata', 'name', 'municipality', 'country', 'elevationM'],
};

/** Pages through the imported reference data so every record can be inspected. */
export async function browseGeo(input: BrowseQuery): Promise<BrowseResult> {
  const page = Math.max(1, Math.floor(input.page));
  const pageSize = Math.min(100, Math.max(1, Math.floor(input.pageSize)));
  const skip = (page - 1) * pageSize;
  const q = (input.q ?? '').trim().slice(0, 60);
  const rx = q ? new RegExp(escapeRegex(q), 'i') : null;
  const country = input.country?.trim().toUpperCase();
  const sortKey = SORTS[input.kind].includes(input.sort ?? '')
    ? (input.sort as string)
    : SORTS[input.kind][0]!;
  const dir = input.dir === 'desc' ? -1 : 1;
  // A second key keeps the order stable when many rows share the first.
  const tie = input.kind === 'airports' ? 'iata' : 'code';
  const sort = { [sortKey]: dir, [tie]: 1 } as Record<string, 1 | -1>;
  const done = (
    total: number,
    rows: Array<Record<string, unknown>>,
    facets?: BrowseResult['facets'],
  ): BrowseResult => ({
    kind: input.kind,
    total,
    page,
    pageSize,
    pages: Math.max(1, Math.ceil(total / pageSize)),
    rows,
    ...(facets ? { facets } : {}),
  });

  if (input.kind === 'countries') {
    const filter: Record<string, unknown> = {};
    const and: Record<string, unknown>[] = [];
    if (rx)
      and.push({
        $or: [{ name: rx }, { code: rx }, { code3: rx }, { region: rx }, { subregion: rx }],
      });
    if (input.continent) and.push({ region: input.continent });
    if (input.climate) {
      const have = (await GeoClimateModel.find({ scope: 'country' }).distinct('ref')) as string[];
      and.push({ code: input.climate === 'yes' ? { $in: have } : { $nin: have } });
    }
    if (input.plugs) {
      const have = (await GeoElectricalModel.distinct('country')) as string[];
      and.push({ code: input.plugs === 'yes' ? { $in: have } : { $nin: have } });
    }
    if (and.length) filter.$and = and;
    const [total, rows, continents] = await Promise.all([
      GeoCountryModel.countDocuments(filter),
      GeoCountryModel.find(filter).sort(sort).skip(skip).limit(pageSize).lean<GeoCountryRecord[]>(),
      GeoCountryModel.distinct('region') as Promise<string[]>,
    ]);
    const codes = rows.map((r) => r.code);
    const [air, reg, clim, elec] = await Promise.all([
      GeoAirportModel.aggregate<{ _id: string; n: number }>([
        { $match: { country: { $in: codes } } },
        { $group: { _id: '$country', n: { $sum: 1 } } },
      ]),
      GeoSubdivisionModel.aggregate<{ _id: string; n: number }>([
        { $match: { country: { $in: codes } } },
        { $group: { _id: '$country', n: { $sum: 1 } } },
      ]),
      GeoClimateModel.find({ scope: 'country', ref: { $in: codes } })
        .select('ref')
        .lean<Array<{ ref: string }>>(),
      GeoElectricalModel.find({ country: { $in: codes } })
        .select('country')
        .lean<Array<{ country: string }>>(),
    ]);
    const airN = new Map(air.map((x) => [x._id, x.n]));
    const regN = new Map(reg.map((x) => [x._id, x.n]));
    const hasClim = new Set(clim.map((c) => c.ref));
    const hasElec = new Set(elec.map((e) => e.country));
    return done(
      total,
      rows.map((r) => ({
        ...r,
        airports: airN.get(r.code) ?? 0,
        regions: regN.get(r.code) ?? 0,
        hasClimate: hasClim.has(r.code),
        hasElectrical: hasElec.has(r.code),
      })),
      { continents: continents.filter(Boolean).sort() },
    );
  }

  if (input.kind === 'regions') {
    const filter: Record<string, unknown> = {};
    if (country) filter.country = country;
    if (rx) filter.$or = [{ name: rx }, { code: rx }];
    const [total, rows] = await Promise.all([
      GeoSubdivisionModel.countDocuments(filter),
      GeoSubdivisionModel.find(filter)
        .sort(sort)
        .skip(skip)
        .limit(pageSize)
        .lean<GeoSubdivisionRecord[]>(),
    ]);
    return done(total, rows as unknown as Array<Record<string, unknown>>);
  }

  const filter: Record<string, unknown> = {};
  if (country) filter.country = country;
  if (input.size) filter.kind = input.size;
  if (input.region) filter.subdivision = input.region.toUpperCase();
  if (rx) {
    // A current or former name entered as a correction finds the airport too.
    filter.$or = [
      { name: rx },
      { municipality: rx },
      { iata: rx },
      { iata: { $in: await correctedMatches(rx) } },
    ];
  }
  if (input.corrected) {
    const have = (await GeoAirportCorrectionModel.distinct('iata')) as string[];
    const existing = filter.iata;
    const rule = input.corrected === 'yes' ? { $in: have } : { $nin: have };
    if (existing) filter.$and = [{ iata: existing }, { iata: rule }];
    else filter.iata = rule;
  }
  const [total, rows] = await Promise.all([
    GeoAirportModel.countDocuments(filter),
    GeoAirportModel.find(filter).sort(sort).skip(skip).limit(pageSize).lean<GeoAirportRecord[]>(),
  ]);
  return done(total, (await overlayCorrections(rows)) as unknown as Array<Record<string, unknown>>);
}

export interface QualityCheck {
  key: string;
  label: string;
  /** Records that fail the check. Zero is a pass. */
  failing: number;
  checked: number;
  /** A few offending records so the cause can be inspected. */
  examples: string[];
  severity: 'problem' | 'note';
}

/**
 * Cross-checks the imported data against itself. A failing check does not stop anything; it tells
 * the team where the reference data is thin or inconsistent.
 */
export async function geoQuality(): Promise<QualityCheck[]> {
  const [countryCodes, regionCodes] = await Promise.all([
    GeoCountryModel.distinct('code') as Promise<string[]>,
    GeoSubdivisionModel.distinct('code') as Promise<string[]>,
  ]);

  const [airportsTotal, regionsTotal, countriesTotal] = await Promise.all([
    GeoAirportModel.estimatedDocumentCount(),
    GeoSubdivisionModel.estimatedDocumentCount(),
    GeoCountryModel.estimatedDocumentCount(),
  ]);

  /** How many records match, plus a few of them by `field`. The database does the filtering. */
  const probe = async <T>(
    model: Model<T>,
    filter: Record<string, unknown>,
    field: string,
  ): Promise<{ count: number; examples: string[] }> => {
    const [count, rows] = await Promise.all([
      model.countDocuments(filter),
      model.find(filter).select(field).limit(6).lean<Array<Record<string, string>>>(),
    ]);
    return { count, examples: rows.map((r) => String(r[field])) };
  };
  const blank = (field: string) => ({
    $or: [{ [field]: { $exists: false } }, { [field]: null }, { [field]: '' }],
  });

  const corrections = await GeoAirportCorrectionModel.find()
    .select('iata')
    .lean<Array<{ iata: string }>>();
  const correctionCodes = corrections.map((c) => c.iata);

  const [
    badCountry,
    badRegion,
    badCoords,
    noCity,
    noRegion,
    orphanRegions,
    mismatched,
    knownCorrected,
    airportCountries,
  ] = await Promise.all([
    probe(GeoAirportModel, { country: { $nin: countryCodes } }, 'iata'),
    probe(GeoAirportModel, { subdivision: { $nin: [...regionCodes, '', null] } }, 'iata'),
    probe(
      GeoAirportModel,
      {
        $or: [
          { latitude: { $not: { $gte: -90, $lte: 90 } } },
          { longitude: { $not: { $gte: -180, $lte: 180 } } },
          { latitude: 0, longitude: 0 },
        ],
      },
      'iata',
    ),
    probe(GeoAirportModel, blank('municipality'), 'iata'),
    probe(GeoAirportModel, blank('subdivision'), 'iata'),
    probe(GeoSubdivisionModel, { country: { $nin: countryCodes } }, 'code'),
    // A region code starts with its country code (IN-MH belongs to IN).
    probe(
      GeoSubdivisionModel,
      {
        $expr: {
          $ne: [
            { $substrCP: ['$code', 0, { $add: [{ $strLenCP: '$country' }, 1] }] },
            { $concat: ['$country', '-'] },
          ],
        },
      },
      'code',
    ),
    correctionCodes.length
      ? (GeoAirportModel.distinct('iata', { iata: { $in: correctionCodes } }) as Promise<string[]>)
      : Promise.resolve([] as string[]),
    GeoAirportModel.distinct('country') as Promise<string[]>,
  ]);
  const known = new Set(knownCorrected);
  const strayCorrections = correctionCodes.filter((c) => !known.has(c));
  const withAirport = new Set(airportCountries);
  const noAirports = countryCodes.filter((c) => !withAirport.has(c)).sort();

  const check = (
    key: string,
    label: string,
    found: { count: number; examples: string[] },
    checked: number,
    severity: QualityCheck['severity'],
  ): QualityCheck => ({
    key,
    label,
    failing: found.count,
    checked,
    examples: found.examples,
    severity,
  });
  const fromList = (list: string[]) => ({ count: list.length, examples: list.slice(0, 6) });

  return [
    check(
      'airport-country',
      'Every airport belongs to a known country',
      badCountry,
      airportsTotal,
      'problem',
    ),
    check(
      'airport-region',
      'Every airport region exists in the regions list',
      badRegion,
      airportsTotal,
      'problem',
    ),
    check(
      'airport-coordinates',
      'Every airport has valid coordinates',
      badCoords,
      airportsTotal,
      'problem',
    ),
    check(
      'region-country',
      'Every region belongs to a known country',
      orphanRegions,
      regionsTotal,
      'problem',
    ),
    check(
      'region-prefix',
      'Every region code starts with its country code',
      mismatched,
      regionsTotal,
      'problem',
    ),
    check(
      'correction-target',
      'Every name correction belongs to an airport in the data',
      fromList(strayCorrections),
      corrections.length,
      'problem',
    ),
    check(
      'airport-city',
      'Airports with a city name (used to find them by city)',
      noCity,
      airportsTotal,
      'note',
    ),
    check('airport-no-region', 'Airports with a region recorded', noRegion, airportsTotal, 'note'),
    check(
      'country-airports',
      'Countries that have at least one airport in the data',
      fromList(noAirports),
      countriesTotal,
      'note',
    ),
  ];
}

export interface PlaceDetail {
  airport?: AirportView | null;
  /** The team correction laid over the airport, if there is one. */
  correction?: GeoAirportCorrectionRecord | null;
  country?: GeoCountryRecord | null;
  region?: GeoSubdivisionRecord | null;
  climate: GeoClimateRecord | null;
  electrical: GeoElectricalRecord | null;
  /** Counts that show how the record connects to the rest of the data. */
  counts: { airports?: number; regions?: number };
}

/** Everything held for one airport or one country, for the inspection panel. */
export async function placeDetail(input: {
  airport?: string | undefined;
  country?: string | undefined;
}): Promise<PlaceDetail> {
  const airport = input.airport ? await getAirport(input.airport) : null;
  const code = (airport?.country ?? input.country ?? '').toUpperCase();
  const country = code ? await GeoCountryModel.findOne({ code }).lean<GeoCountryRecord>() : null;
  const region = airport?.subdivision
    ? await GeoSubdivisionModel.findOne({ code: airport.subdivision }).lean<GeoSubdivisionRecord>()
    : null;
  const climate = airport
    ? ((await GeoClimateModel.findOne({
        scope: 'airport',
        ref: airport.iata,
      }).lean<GeoClimateRecord>()) ??
      (code
        ? await GeoClimateModel.findOne({ scope: 'country', ref: code }).lean<GeoClimateRecord>()
        : null))
    : code
      ? await GeoClimateModel.findOne({ scope: 'country', ref: code }).lean<GeoClimateRecord>()
      : null;
  const electrical = code
    ? await GeoElectricalModel.findOne({ country: code }).lean<GeoElectricalRecord>()
    : null;
  const counts: PlaceDetail['counts'] = {};
  if (!airport && code) {
    counts.airports = await GeoAirportModel.countDocuments({ country: code });
    counts.regions = await GeoSubdivisionModel.countDocuments({ country: code });
  }
  const correction = airport
    ? await GeoAirportCorrectionModel.findOne({
        iata: airport.iata,
      }).lean<GeoAirportCorrectionRecord>()
    : null;
  return { airport, correction, country, region, climate, electrical, counts };
}

/** Prefix of the source on profiles the system fetched itself, as opposed to ones the team entered. */
const FETCHED_PREFIX = 'Open-Meteo';

/**
 * Saves typical weather fetched for an airport. A profile the team entered is never touched: only
 * a missing one is created, and only one the system fetched earlier is refreshed. Returns false
 * when a team-entered profile already exists, so the caller keeps using that one.
 */
export async function storeFetchedClimate(
  iata: string,
  profile: {
    months: Array<{ tMaxC: number; tMinC: number; rainMm: number }>;
    source: string;
    verifiedOn: string;
    validUntil: string;
  },
): Promise<boolean> {
  const ref = iata.toUpperCase();
  const fields = {
    months: profile.months,
    source: profile.source,
    verifiedOn: profile.verifiedOn,
    validUntil: profile.validUntil,
    wetMonths: [] as number[],
  };
  const refreshed = await GeoClimateModel.updateOne(
    { scope: 'airport', ref, source: { $regex: `^${FETCHED_PREFIX}` } },
    { $set: fields },
  );
  if (refreshed.matchedCount > 0) return true;
  try {
    await GeoClimateModel.create({ scope: 'airport', ref, ...fields });
    return true;
  } catch (e) {
    if ((e as { code?: number }).code === 11000) return false; // the team's own profile is there
    throw e;
  }
}

/** The country code of each airport we know, by IATA code. Unknown airports are left out. */
export async function airportCountries(codes: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(codes.map((c) => c.toUpperCase()))];
  if (unique.length === 0) return new Map();
  const rows = await GeoAirportModel.find({ iata: { $in: unique } })
    .select('iata country')
    .lean<Array<Pick<GeoAirportRecord, 'iata' | 'country'>>>();
  return new Map(rows.map((r) => [r.iata, r.country]));
}

/** Where each airport is and which country it is in: what a time zone is worked out from. */
export async function airportPositions(
  codes: string[],
): Promise<Map<string, { country: string; latitude: number; longitude: number }>> {
  const unique = [...new Set(codes.map((c) => c.toUpperCase()))];
  if (unique.length === 0) return new Map();
  const rows = await GeoAirportModel.find({ iata: { $in: unique } })
    .select('iata country latitude longitude')
    .lean<Array<Pick<GeoAirportRecord, 'iata' | 'country' | 'latitude' | 'longitude'>>>();
  return new Map(
    rows.map((r) => [r.iata, { country: r.country, latitude: r.latitude, longitude: r.longitude }]),
  );
}

// ---------- cached reads for the customer-facing endpoints (see ref-cache.ts) ----------

/** getAirport for the apps: the airport and its team corrections, kept for a few minutes. */
export function getAirportRef(iata: string): Promise<AirportView | null> {
  const code = iata.toUpperCase();
  return refCached(`airport:${code}`, () => getAirport(code));
}

/** resolveDestination for the apps: airport, country, climate and electrical in one cached read. */
export function resolveDestinationRef(q: DestinationQuery): Promise<Resolved> {
  return refCached(
    `destination:${(q.airport ?? '').toUpperCase()}|${(q.country ?? '').toUpperCase()}`,
    () => resolveDestination(q),
  );
}

/** airportPositions for the apps, kept for a few minutes. */
export function airportPositionsRef(codes: string[]) {
  const key = [...new Set(codes.map((c) => c.toUpperCase()))].sort().join(',');
  return refCached(`positions:${key}`, () => airportPositions(codes));
}

/** airportCountries for the apps. */
export function airportCountriesRef(codes: string[]): Promise<Map<string, string>> {
  const key = [...new Set(codes.map((c) => c.toUpperCase()))].sort().join(',');
  return refCached(`countries:${key}`, () => airportCountries(codes));
}
