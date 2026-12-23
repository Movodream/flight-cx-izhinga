import { collectFields } from './condition';
import type { Checklist, MasterBundle, Question } from './types';

export interface RankedQuestion extends Question {
  /** How many currently unknown rule results an answer could settle. */
  settles: number;
}

/**
 * Picks the few optional questions whose answers would settle the most unknown results.
 * Questions never block anything. A question already answered, skipped by the customer, or
 * unable to settle anything is not asked.
 */
export function selectQuestions(
  bundle: MasterBundle,
  checklist: Checklist,
  options: { limit?: number; skipped?: readonly string[] } = {},
): RankedQuestion[] {
  const limit = options.limit ?? 3;
  const skipped = new Set(options.skipped ?? []);
  const unknownRules = new Set(
    Object.entries(checklist.ruleStates)
      .filter(([, s]) => s.result === 'UNKNOWN')
      .map(([key]) => key.split('@')[0]!),
  );
  const needing = bundle.rules.filter((r) => unknownRules.has(r.key));
  const asked = new Set<string>();

  return (bundle.questions ?? [])
    .filter((q) => !skipped.has(q.key) && checklist.unknownFields.includes(q.fieldKey))
    .map((q) => ({
      ...q,
      settles: needing.filter((r) => collectFields(r.when).has(q.fieldKey)).length,
    }))
    .filter((q) => q.settles > 0)
    .sort((a, b) => b.settles - a.settles || a.key.localeCompare(b.key))
    .filter((q) => {
      // One question per field, even if the master lists it twice.
      if (asked.has(q.fieldKey)) return false;
      asked.add(q.fieldKey);
      return true;
    })
    .slice(0, limit);
}
