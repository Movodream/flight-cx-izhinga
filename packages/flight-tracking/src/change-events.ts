import type { ChangeEventDraft } from '@izhinga/database';

type Fields = Record<string, string | null>;

const minutesBetween = (a: string | null | undefined, b: string | null | undefined) =>
  a && b ? Math.round((Date.parse(a) - Date.parse(b)) / 60_000) : null;

/**
 * Turns what changed in a flight snapshot into the material events worth recording. Only a real
 * transition makes an event: the first value of a field the ticket already carried (a terminal) and
 * a missing value are not changes. Each event has a key so the same transition is stored once, even
 * if the update arrives twice.
 */
export function describeChanges(
  before: Fields,
  after: Fields,
  changed: string[],
  delayThresholdMin = 15,
): ChangeEventDraft[] {
  const out: ChangeEventDraft[] = [];
  const has = (f: string) => changed.includes(f);
  const add = (type: string, key: string, from: string | null, to: string | null) =>
    out.push({ type, dedupeKey: `${type}:${key}`, detail: { from, to } });

  // The airline moved the schedule (not a delay): a separate event from a delay.
  for (const f of ['scheduled_departure_at', 'scheduled_arrival_at'] as const) {
    if (has(f) && before[f] && after[f])
      add('FLIGHT_TIME_CHANGED', `${f}:${after[f]}`, before[f]!, after[f]!);
  }

  if (has('estimated_departure_at') && after.estimated_departure_at) {
    const late = minutesBetween(
      after.estimated_departure_at,
      after.scheduled_departure_at ?? before.scheduled_departure_at,
    );
    if (late !== null && late >= delayThresholdMin) {
      add(
        'FLIGHT_DELAYED',
        after.estimated_departure_at,
        before.estimated_departure_at ?? null,
        after.estimated_departure_at,
      );
    }
  }

  for (const [f, side] of [
    ['departure_terminal', 'departure'],
    ['arrival_terminal', 'arrival'],
  ] as const) {
    if (has(f) && before[f] && after[f])
      add('TERMINAL_CHANGED', `${side}:${after[f]}`, before[f]!, after[f]!);
  }

  for (const [f, side] of [
    ['departure_gate', 'departure'],
    ['arrival_gate', 'arrival'],
  ] as const) {
    if (!has(f) || !after[f]) continue;
    if (!before[f]) add('GATE_ASSIGNED', `${side}:${after[f]}`, null, after[f]!);
    else add('GATE_CHANGED', `${side}:${before[f]}>${after[f]}`, before[f]!, after[f]!);
  }

  if (has('baggage_claim') && after.baggage_claim) {
    if (!before.baggage_claim)
      add('BAGGAGE_ASSIGNED', after.baggage_claim, null, after.baggage_claim);
    else
      add(
        'BAGGAGE_CHANGED',
        `${before.baggage_claim}>${after.baggage_claim}`,
        before.baggage_claim,
        after.baggage_claim,
      );
  }

  if (has('operational_status')) {
    const from = before.operational_status ?? null;
    const to = after.operational_status ?? null;
    const wasCritical = from === 'CANCELLED' || from === 'DIVERTED' || from === 'REDIRECTED';
    if (wasCritical && to && to !== from) add('FLIGHT_STATUS_CORRECTED', `${from}>${to}`, from, to);
    else if (to === 'ACTIVE') add('FLIGHT_DEPARTED', 'departed', from, to);
    else if (to === 'LANDED') add('FLIGHT_LANDED', 'landed', from, to);
    else if (to === 'CANCELLED') add('FLIGHT_CANCELLED', 'cancelled', from, to);
    else if (to === 'DIVERTED')
      add('FLIGHT_DIVERTED', `diverted:${after.diverted_to ?? ''}`, from, to);
  }

  // Landing and arriving at the gate are two moments.
  if (has('actual_gate_arrival_at') && after.actual_gate_arrival_at) {
    add('FLIGHT_ARRIVED', 'arrived', null, after.actual_gate_arrival_at);
  }
  return out;
}
