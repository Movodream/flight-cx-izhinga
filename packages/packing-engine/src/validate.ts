import { validateCondition } from './condition';
import { generateChecklist } from './generate';
import type { FieldDef, MasterBundle } from './types';

const ON_UNKNOWN = ['omit', 'as_conditional', 'as_verification', 'include'];
const KINDS = ['recommend', 'restriction'];
const SCOPES = ['trip', 'traveller'];

function duplicates(keys: string[]): string[] {
  const seen = new Set<string>();
  return keys.filter((k) => (seen.has(k) ? true : (seen.add(k), false)));
}

/**
 * Checks a bundle before it may be published. Returns every problem found; an empty list means
 * the bundle is safe to publish. The last check runs the bundle against an empty context, which
 * must still produce a usable universal checklist.
 */
export function validateBundle(bundle: MasterBundle, now: Date = new Date()): string[] {
  const problems: string[] = [];
  const fields = new Map<string, FieldDef>(bundle.fields.map((f) => [f.key, f]));
  const itemKeys = new Set(bundle.items.map((i) => i.key));

  for (const d of duplicates(bundle.fields.map((f) => f.key)))
    problems.push(`duplicate field "${d}"`);
  for (const d of duplicates(bundle.items.map((i) => i.key)))
    problems.push(`duplicate item "${d}"`);
  for (const d of duplicates(bundle.rules.map((r) => r.key)))
    problems.push(`duplicate rule "${d}"`);
  for (const f of bundle.fields) {
    if (!f.key.startsWith('trip.') && !f.key.startsWith('traveller.')) {
      problems.push(`field "${f.key}" must start with "trip." or "traveller."`);
    }
  }
  for (const i of bundle.items) {
    const w = i.weightGrams;
    if (w && (w.min < 0 || w.max < w.min))
      problems.push(`item "${i.key}" has an invalid weight range`);
  }

  for (const rule of bundle.rules) {
    const at = `rule "${rule.key}"`;
    if (!itemKeys.has(rule.itemKey))
      problems.push(`${at} refers to unknown item "${rule.itemKey}"`);
    if (!ON_UNKNOWN.includes(rule.onUnknown))
      problems.push(`${at} must say what to do when data is missing`);
    if (!KINDS.includes(rule.kind)) problems.push(`${at} has an unknown kind`);
    if (!SCOPES.includes(rule.scope)) problems.push(`${at} has an unknown scope`);
    if (rule.kind === 'restriction' && rule.effect !== 'block' && rule.effect !== 'warn') {
      problems.push(`${at} is a restriction and needs an effect (block or warn)`);
    }
    if (rule.weight !== undefined && (rule.weight < 0 || rule.weight > 1)) {
      problems.push(`${at} has a weight outside 0 to 1`);
    }
    const q = rule.quantity;
    if (
      q &&
      (q.base < 0 ||
        (q.perDay ?? 0) < 0 ||
        (q.min ?? 0) < 0 ||
        (q.max !== undefined && q.max < (q.min ?? 0)))
    ) {
      problems.push(`${at} has an invalid quantity`);
    }
    const conditions = [rule.when, ...(q?.dayCapWhen ? [q.dayCapWhen] : [])];
    for (const c of conditions) {
      for (const p of validateCondition(c, fields)) problems.push(`${at}: ${p}`);
    }
    if (rule.scope === 'trip') {
      const text = JSON.stringify(conditions);
      if (text.includes('"traveller.'))
        problems.push(`${at} is trip-wide but reads a traveller field`);
    }
  }

  for (const fb of bundle.fallbacks ?? []) {
    const def = fields.get(fb.field);
    if (!def) problems.push(`fallback "${fb.key}" refers to unknown field "${fb.field}"`);
    else if (
      def.type === 'string[]'
        ? !Array.isArray(fb.value)
        : Array.isArray(fb.value) || typeof fb.value !== def.type
    ) {
      problems.push(`fallback "${fb.key}" does not match the type of ${fb.field}`);
    }
  }
  for (const c of bundle.capabilities ?? []) {
    for (const f of c.requires)
      if (!fields.has(f)) problems.push(`capability "${c.key}" needs unknown field "${f}"`);
  }
  for (const q of bundle.questions ?? []) {
    if (!fields.has(q.fieldKey))
      problems.push(`question "${q.key}" asks about unknown field "${q.fieldKey}"`);
  }
  for (const [source, value] of Object.entries(bundle.sourceQuality ?? {})) {
    if (value < 0 || value > 1) problems.push(`source quality for "${source}" is outside 0 to 1`);
  }

  // Only worth running once the structure is sound.
  if (problems.length === 0) {
    const dry = generateChecklist({ bundle, context: { trip: {}, travellers: [] }, now });
    if (dry.diagnostics.failedRules.length > 0) {
      problems.push(`rules failed on an empty context: ${dry.diagnostics.failedRules.join(', ')}`);
    }
    if (!dry.items.some((i) => ['essential', 'recommended', 'optional'].includes(i.category))) {
      problems.push('an empty context produces no universal checklist items');
    }
  }
  return problems;
}
