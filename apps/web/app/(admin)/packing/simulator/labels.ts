import { STANDARD_FIELDS, type FieldDef } from '@izhinga/packing-engine';

const STANDARD = new Map(STANDARD_FIELDS.map((f) => [f.key, f.label ?? '']));

/** "Departure country (ISO 3166-1 alpha-2)" becomes "Departure country". */
export const shortLabel = (label: string) => label.replace(/\s*\([^)]*\)\s*$/, '').trim();

function humanize(key: string): string {
  const bare = key.replace(/^(trip|traveller)\./, '');
  const words = bare
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_.]+/g, ' ')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A person-readable name for a field, capability or question key. Never shows a raw code name. */
export function fieldLabel(key: string, defs?: FieldDef[], short = false): string {
  const label = defs?.find((d) => d.key === key)?.label || STANDARD.get(key) || humanize(key);
  return short ? shortLabel(label) : label;
}

/** Where a fact came from, in words. */
export function sourceLabel(source: string): string {
  if (source === 'geo:ourairports') return 'Airport data';
  if (source === 'geo:countries') return 'Country data';
  if (source.startsWith('engine:')) return 'Worked out';
  if (source.startsWith('climate:') || source.startsWith('Open-Meteo')) return 'Weather data';
  if (source === 'weather:open-meteo') return 'Forecast';
  if (source.startsWith('electrical:')) return 'Plug data';
  if (source === 'customer') return 'Entered here';
  if (source === 'import') return 'Imported';
  return source;
}

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;
