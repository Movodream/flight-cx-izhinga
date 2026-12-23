import { createHash } from 'node:crypto';
import { parseEnv } from '@izhinga/config';
import { loadRootEnvFile } from '@izhinga/config/load-env';
import {
  connectMongo,
  disconnectMongo,
  ensureIndexes,
  importAirports,
  importCountries,
  importSubdivisions,
  removePlaceholderRegions,
} from '@izhinga/database';

/**
 * Loads open geography into the database. Nothing is generated: every row comes from one of the
 * three public files below, and each import records the URL, licence and SHA-256 of the file.
 *
 *   OurAirports (public domain): airports.csv, regions.csv
 *   mledoze/countries (ODbL 1.0): countries.json
 */
const SOURCES = {
  airports: {
    key: 'ourairports-airports',
    url: 'https://davidmegginson.github.io/ourairports-data/airports.csv',
    licence: 'Public Domain (OurAirports)',
  },
  regions: {
    key: 'ourairports-regions',
    url: 'https://davidmegginson.github.io/ourairports-data/regions.csv',
    licence: 'Public Domain (OurAirports)',
  },
  countries: {
    key: 'mledoze-countries',
    url: 'https://raw.githubusercontent.com/mledoze/countries/master/countries.json',
    licence: 'ODbL 1.0 (mledoze/countries)',
  },
} as const;

async function download(url: string): Promise<{ text: string; sha256: string }> {
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`Could not download ${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  return { text: buf.toString('utf8'), sha256: createHash('sha256').update(buf).digest('hex') };
}

/** RFC 4180 CSV: quoted fields, doubled quotes, commas and newlines inside quotes. */
function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  const header = rows.shift() ?? [];
  return rows.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

const num = (s: string | undefined): number | undefined => {
  if (s === undefined || s.trim() === '') return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
};
const text = (s: string | undefined): string | undefined =>
  s && s.trim() !== '' ? s.trim() : undefined;

loadRootEnvFile();
const env = parseEnv();
await connectMongo({ uri: env.MONGODB_URI, dbName: env.MONGODB_DB });
await ensureIndexes();

// Countries
{
  const src = SOURCES.countries;
  const { text: body, sha256 } = await download(src.url);
  const raw = JSON.parse(body) as Array<{
    cca2?: string;
    cca3?: string;
    name?: { common?: string };
    region?: string;
    subregion?: string;
  }>;
  const rows = raw
    .filter((c) => c.cca2 && c.name?.common)
    .map((c) => ({
      code: c.cca2!.toUpperCase(),
      ...(c.cca3 ? { code3: c.cca3 } : {}),
      name: c.name!.common!,
      ...(c.region ? { region: c.region } : {}),
      ...(c.subregion ? { subregion: c.subregion } : {}),
      dataset: src.key,
    }));
  const kept = await importCountries({
    dataset: { key: src.key, url: src.url, licence: src.licence, sha256, rows: raw.length },
    rows,
  });
  console.log(`Countries: ${kept} of ${raw.length} loaded.`);
}

// Subdivisions
{
  const src = SOURCES.regions;
  const { text: body, sha256 } = await download(src.url);
  const raw = parseCsv(body);
  const rows = raw
    // "U-A" is the source's placeholder for "unassigned". It is not a real place.
    .filter(
      (r) => text(r.code) && text(r.name) && text(r.iso_country) && text(r.local_code) !== 'U-A',
    )
    .map((r) => ({
      code: r.code!.trim(),
      name: r.name!.trim(),
      country: r.iso_country!.trim().toUpperCase(),
      dataset: src.key,
    }));
  const kept = await importSubdivisions({
    dataset: { key: src.key, url: src.url, licence: src.licence, sha256, rows: raw.length },
    rows,
  });
  console.log(`Subdivisions: ${kept} of ${raw.length} loaded.`);
}

// Airports: only those a traveller can name by IATA code, and never closed ones.
{
  const src = SOURCES.airports;
  const { text: body, sha256 } = await download(src.url);
  const raw = parseCsv(body);
  const KINDS = new Set(['large_airport', 'medium_airport', 'small_airport']);
  const seen = new Set<string>();
  const rows = [];
  for (const r of raw) {
    const iata = text(r.iata_code)?.toUpperCase();
    const lat = num(r.latitude_deg);
    const lon = num(r.longitude_deg);
    const country = text(r.iso_country)?.toUpperCase();
    if (!iata || !/^[A-Z]{3}$/.test(iata) || seen.has(iata)) continue;
    if (!KINDS.has(r.type ?? '') || lat === undefined || lon === undefined || !country) continue;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    seen.add(iata);
    const ft = num(r.elevation_ft);
    const rawSub = text(r.iso_region);
    const sub = rawSub && !rawSub.endsWith('-U-A') ? rawSub : undefined;
    const city = text(r.municipality);
    rows.push({
      iata,
      name: r.name!.trim(),
      latitude: lat,
      longitude: lon,
      ...(ft !== undefined ? { elevationM: Math.round(ft * 0.3048) } : {}),
      country,
      ...(sub ? { subdivision: sub } : {}),
      ...(city ? { municipality: city } : {}),
      kind: r.type!,
      dataset: src.key,
    });
  }
  const kept = await importAirports({
    dataset: { key: src.key, url: src.url, licence: src.licence, sha256, rows: raw.length },
    rows,
  });
  console.log(`Airports: ${kept} of ${raw.length} rows loaded (IATA code, open to passengers).`);
}

// Earlier imports stored the placeholder regions. Remove them, and unset them on airports.
{
  const cleaned = await removePlaceholderRegions();
  console.log(
    `Placeholder regions: ${cleaned.regionsRemoved} removed, ${cleaned.airportsUpdated} airports now have no region.`,
  );
}

await disconnectMongo();
