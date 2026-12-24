import {
  AIRLINE_CATALOG,
  airlineCheckinUrl,
  airlineTiming,
  type AirlineTiming,
  type TimingRuleRowDto,
} from '@izhinga/contracts';
import type { CheckinTimingRuleRecord } from '@izhinga/database';

/** The saved rule as the shared rule shape: no nulls, only the parts that are set. */
function fromRecord(r: CheckinTimingRuleRecord): AirlineTiming {
  const out: AirlineTiming = { code: r.code };
  if (r.name) out.name = r.name;
  if (r.kind) out.kind = r.kind;
  if (r.domestic) out.domestic = withNote(r.domestic);
  if (r.international) out.international = withNote(r.international);
  if (r.domesticOnly) out.domesticOnly = true;
  if (r.autoCheckin) out.autoCheckin = true;
  if (r.note) out.note = r.note;
  if (r.checkinUrl) out.checkinUrl = r.checkinUrl;
  return out;
}

function withNote(r: NonNullable<CheckinTimingRuleRecord['domestic']>) {
  return {
    opensMinutesBefore: r.opensMinutesBefore,
    closesMinutesBefore: r.closesMinutesBefore,
    confirmed: r.confirmed,
    ...(r.note ? { note: r.note } : {}),
  };
}

/** The airline's rules in force: the team's saved version, else the built-in one. */
export function effectiveTiming(
  code: string,
  saved: ReadonlyMap<string, CheckinTimingRuleRecord>,
): AirlineTiming | undefined {
  const row = saved.get(code.toUpperCase());
  return row ? fromRecord(row) : airlineTiming(code);
}

/** Every airline with its rules in force, built-in ones first in catalogue order, then added ones. */
export function timingRows(saved: CheckinTimingRuleRecord[]): TimingRuleRowDto[] {
  const byCode = new Map(saved.map((r) => [r.code, r]));
  const rows: TimingRuleRowDto[] = [];
  for (const a of AIRLINE_CATALOG) {
    const rec = byCode.get(a.code);
    const timing = rec ? fromRecord(rec) : (airlineTiming(a.code) ?? { code: a.code });
    const url = rec?.checkinUrl ?? airlineCheckinUrl(a.code);
    rows.push({
      code: a.code,
      name: rec?.name ?? a.name,
      kind: rec?.kind ?? a.kind,
      source: rec ? 'edited' : 'default',
      timing,
      ...(url ? { checkinUrl: url } : {}),
      ...(rec ? { updatedAt: rec.updatedAt.toISOString() } : {}),
    });
  }
  for (const rec of saved) {
    if (!rec.added) continue;
    rows.push({
      code: rec.code,
      name: rec.name ?? rec.code,
      kind: rec.kind ?? 'foreign',
      source: 'added',
      timing: fromRecord(rec),
      ...(rec.checkinUrl ? { checkinUrl: rec.checkinUrl } : {}),
      updatedAt: rec.updatedAt.toISOString(),
    });
  }
  return rows;
}

export function isBuiltIn(code: string): boolean {
  return AIRLINE_CATALOG.some((a) => a.code === code);
}
