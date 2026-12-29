import { recordAudit } from './admin';
import { CUISINE_MASTER } from '../data/cuisine-master';
import { DuplicateError } from '../errors';
import { CuisineModel, type CuisineGroup, type CuisineRecord } from '../models/cuisine';
import { clearRefCache, refCached } from '../ref-cache';
import type { Types } from 'mongoose';

type Actor = { actorId: Types.ObjectId; requestId: string };

export interface CuisineItem {
  code: string;
  name: string;
  group: CuisineGroup;
  custom: boolean;
}

const toItem = (c: Pick<CuisineRecord, 'code' | 'name' | 'group' | 'source'>): CuisineItem => ({
  code: c.code,
  name: c.name,
  group: c.group,
  custom: c.source === 'custom',
});

const nameKeyOf = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** Loads the master list into an empty collection. Safe to run again: it only adds what is missing. */
export async function seedCuisineMaster(): Promise<number> {
  const res = await CuisineModel.bulkWrite(
    CUISINE_MASTER.map((c) => ({
      updateOne: {
        filter: { code: c.code },
        update: {
          $setOnInsert: {
            code: c.code,
            name: c.name,
            group: c.group,
            source: 'master' as const,
            nameKey: nameKeyOf(c.name),
          },
        },
        upsert: true,
      },
    })),
    { ordered: false },
  );
  return res.upsertedCount;
}

/** The master list is loaded the first time anything needs it, so no setup step can be missed. */
async function ensureMaster(): Promise<void> {
  if ((await CuisineModel.estimatedDocumentCount()) === 0) await seedCuisineMaster();
}

/** Every cuisine, master first (in sheet order), then the ones the team added. */
export async function listCuisines(): Promise<CuisineItem[]> {
  await ensureMaster();
  const rows = await CuisineModel.find({}).sort({ code: 1 }).lean<CuisineRecord[]>();
  const master = rows.filter((r) => r.source === 'master');
  const custom = rows
    .filter((r) => r.source === 'custom')
    .sort((a, b) => a.name.localeCompare(b.name));
  return [...master, ...custom].map(toItem);
}

/** Adds a cuisine the sheet does not have. The same name (any case) returns the existing one. */
export async function addCustomCuisine(
  name: string,
  group: CuisineGroup,
  actor: Actor,
): Promise<{ cuisine: CuisineItem; created: boolean }> {
  await ensureMaster();
  const clean = name.trim().replace(/\s+/g, ' ');
  const nameKey = nameKeyOf(clean);
  const existing = await CuisineModel.findOne({ nameKey }).lean<CuisineRecord | null>();
  if (existing) return { cuisine: toItem(existing), created: false };
  const last = await CuisineModel.countDocuments({ source: 'custom' });
  let code = `CUX${String(last + 1).padStart(3, '0')}`;
  for (let tries = 0; tries < 5; tries++) {
    try {
      const doc = await CuisineModel.create({
        code,
        name: clean,
        group,
        source: 'custom',
        nameKey,
      });
      await recordAudit({
        actorId: actor.actorId,
        action: 'cuisine.create',
        outcome: 'success',
        requestId: actor.requestId,
        resourceType: 'cuisine',
        resourceId: code,
        detail: { name: clean },
      });
      clearRefCache();
      return { cuisine: toItem(doc.toObject() as CuisineRecord), created: true };
    } catch (err) {
      if ((err as { code?: number }).code !== 11000) throw err;
      const again = await CuisineModel.findOne({ nameKey }).lean<CuisineRecord | null>();
      if (again) return { cuisine: toItem(again), created: false };
      code = `CUX${String(last + 2 + tries).padStart(3, '0')}`;
    }
  }
  throw new DuplicateError();
}

async function loadCuisineMap(): Promise<Map<string, CuisineItem>> {
  await ensureMaster();
  const rows = await CuisineModel.find({}).lean<CuisineRecord[]>();
  return new Map(rows.map((r) => [r.code, toItem(r)]));
}

/**
 * code to cuisine, for the app answers. Cached for a few minutes like the other reference data.
 * A code that is not in the cached copy (a cuisine added moments ago on another server) is looked
 * up live once, so a new cuisine shows at once.
 */
export async function cuisineMapRef(needed: string[] = []): Promise<Map<string, CuisineItem>> {
  const cached = await refCached('cuisines', loadCuisineMap);
  if (needed.every((c) => cached.has(c))) return cached;
  const live = await loadCuisineMap();
  clearRefCache();
  return live;
}

/** The codes that do not exist, so a cafe cannot point at a cuisine that is not on the list. */
export async function unknownCuisineCodes(codes: string[]): Promise<string[]> {
  if (codes.length === 0) return [];
  await ensureMaster();
  const found = await CuisineModel.find({ code: { $in: codes } }, { code: 1 }).lean<
    Array<{ code: string }>
  >();
  const have = new Set(found.map((f) => f.code));
  return codes.filter((c) => !have.has(c));
}
