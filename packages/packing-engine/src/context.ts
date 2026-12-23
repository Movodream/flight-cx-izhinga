import { resolveField, type Resolved } from './condition';
import type { ContextValue, FieldDef, FieldInput, MasterBundle, Scalar } from './types';

const DAY_MS = 86_400_000;
const MAX_STAY_DAYS = 366;

const asList = (input: FieldInput): ContextValue[] => (Array.isArray(input) ? input : [input]);
const sameValue = (a: ContextValue, b: ContextValue) =>
  JSON.stringify(a.value) === JSON.stringify(b.value);
const observed = (c: ContextValue) => (c.observedAt ? Date.parse(c.observedAt) || 0 : 0);

export function sourceQualityOf(
  source: string,
  quality: Record<string, number> | undefined,
): number {
  // An unrated source is neither trusted nor distrusted: the middle value, reported as such.
  return quality?.[source] ?? quality?.[source.split(':')[0] ?? ''] ?? 0.5;
}

/**
 * Picks one value when several sources disagree. Only values that could actually be used take
 * part, so an "unknown" from a high-ranked source never beats a real value from a lower one.
 * Order: source rank, then freshness, then source quality. A tie between different values is
 * a conflict, and a conflicted field counts as unknown.
 */
export function resolveConflicts(
  def: FieldDef | undefined,
  candidates: ContextValue[],
  bundle: Pick<MasterBundle, 'sourceRanks' | 'sourceQuality'>,
  now: Date,
): { picked: ContextValue | undefined; conflicted: boolean } {
  if (candidates.length === 0) return { picked: undefined, conflicted: false };
  const usable = candidates.filter((c) => resolveField(def, c, now).known);
  if (usable.length === 0) {
    const flagged = candidates.find((c) => c.status === 'conflicted');
    return { picked: flagged ?? candidates[0], conflicted: flagged !== undefined };
  }
  const rank = (c: ContextValue) =>
    bundle.sourceRanks?.[c.source] ?? bundle.sourceRanks?.[c.source.split(':')[0] ?? ''] ?? 0;
  const quality = (c: ContextValue) => sourceQualityOf(c.source, bundle.sourceQuality);
  const sorted = [...usable].sort(
    (a, b) => rank(b) - rank(a) || observed(b) - observed(a) || quality(b) - quality(a),
  );
  const top = sorted[0]!;
  const tied = sorted.filter(
    (c) => rank(c) === rank(top) && observed(c) === observed(top) && quality(c) === quality(top),
  );
  if (tied.some((c) => !sameValue(c, top))) {
    return {
      picked: { status: 'conflicted', source: top.source, value: undefined },
      conflicted: true,
    };
  }
  return { picked: top, conflicted: false };
}

/** Stay length from start and end dates, counting both days. Never guessed: needs both dates. */
function deriveDuration(map: Map<string, Resolved>): Resolved | undefined {
  const start = map.get('trip.startDate');
  const end = map.get('trip.endDate');
  if (!start?.known || !end?.known) return undefined;
  if (typeof start.value !== 'string' || typeof end.value !== 'string') return undefined;
  const a = Date.parse(start.value);
  const b = Date.parse(end.value);
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return undefined;
  const days = Math.round((b - a) / DAY_MS) + 1;
  if (days > MAX_STAY_DAYS) return undefined;
  return { known: true, value: days, status: 'derived', source: 'engine:dates' };
}

export interface ScopeDiagnostics {
  conflictedFields: string[];
  fallbacksUsed: string[];
}

/**
 * Turns raw context into a usable view of every field in one scope. Order of preference:
 * what the customer or a source told us, then a derivation, then an approved assumption. If none
 * of those apply the field stays unknown. Nothing is invented.
 */
export function resolveScope(
  inputs: Record<string, FieldInput>,
  prefix: 'trip.' | 'traveller.',
  bundle: MasterBundle,
  defs: ReadonlyMap<string, FieldDef>,
  now: Date,
  diag: ScopeDiagnostics,
  travellerId?: string,
): Map<string, Resolved> {
  const label = (key: string) => (travellerId ? `${key}@${travellerId}` : key);
  const keys = new Set<string>();
  for (const k of defs.keys()) if (k.startsWith(prefix)) keys.add(k);
  for (const k of Object.keys(inputs)) if (k.startsWith(prefix)) keys.add(k);

  const out = new Map<string, Resolved>();
  for (const key of keys) {
    const def = defs.get(key);
    const raw = inputs[key];
    const { picked, conflicted } = resolveConflicts(def, raw ? asList(raw) : [], bundle, now);
    if (conflicted && !diag.conflictedFields.includes(label(key))) {
      diag.conflictedFields.push(label(key));
    }
    out.set(key, resolveField(def, picked, now));
  }

  if (prefix === 'trip.') {
    const duration = out.get('trip.durationDays');
    if (!duration?.known) {
      const derived = deriveDuration(out);
      if (derived) {
        out.set('trip.durationDays', derived);
        diag.fallbacksUsed.push('trip.durationDays');
      }
    }
  }

  for (const fb of bundle.fallbacks ?? []) {
    if (!fb.field.startsWith(prefix) || out.get(fb.field)?.known) continue;
    // A conflict is not "missing": do not paper over it with an assumption.
    if (diag.conflictedFields.includes(label(fb.field))) continue;
    const resolved = resolveField(
      defs.get(fb.field),
      {
        value: fb.value as Scalar | Scalar[],
        status: 'defaulted',
        source: `assumption:${fb.key}`,
      },
      now,
    );
    // Usable only when the field says it accepts "defaulted". Otherwise it stays unknown.
    if (resolved.known) {
      out.set(fb.field, resolved);
      diag.fallbacksUsed.push(label(fb.field));
    }
  }
  return out;
}

export const fieldSignature = (r: Resolved | undefined): string =>
  r ? `${r.known ? 1 : 0}|${r.status}|${r.source}|${JSON.stringify(r.value ?? null)}` : '-';
