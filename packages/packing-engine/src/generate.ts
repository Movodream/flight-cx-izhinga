import { collectFields, evaluate, type Resolved } from './condition';
import { fieldSignature, resolveScope, sourceQualityOf, type ScopeDiagnostics } from './context';
import {
  CATEGORIES,
  type BaggageEstimate,
  type BlockedItem,
  type Category,
  type Checklist,
  type ChecklistItem,
  type Evidence,
  type GenerateInput,
  type ItemDef,
  type Progress,
  type Quantity,
  type QuantitySpec,
  type Rule,
  type RuleState,
  type Tri,
  type UserState,
} from './types';

/** The one field the engine reads for allowance checks. Never filled in by the engine. */
export const ALLOWANCE_FIELD = 'trip.checkedAllowanceKg';
export const DURATION_FIELD = 'trip.durationDays';
const UNSPECIFIED_TRAVELLER = 'unspecified';
const DEFAULT_RELEVANCE = 0.5;
const COUNTED: readonly Category[] = ['essential', 'recommended', 'optional'];

const rank = (c: Category) => CATEGORIES.indexOf(c);
const PENDING: UserState = { state: 'pending' };

type View = ReadonlyMap<string, Resolved>;

interface Contribution {
  rule: Rule;
  stateKey: string;
  result: Tri;
  category: Category;
  view: View;
  quantity: Quantity;
}

interface Restriction {
  rule: Rule;
  stateKey: string;
  travellerId: string | undefined;
  result: Tri;
  failed: boolean;
}

interface Accumulator {
  itemKey: string;
  travellerId: string | undefined;
  contributions: Contribution[];
}

const depsCache = new WeakMap<Rule, string[]>();
/** Every field a rule reads, including the ones that only shape its quantity. */
function dependenciesOf(rule: Rule): string[] {
  const cached = depsCache.get(rule);
  if (cached) return cached;
  const set = collectFields(rule.when);
  if (rule.quantity?.dayCapWhen) collectFields(rule.quantity.dayCapWhen, set);
  if (rule.quantity?.perDay !== undefined) set.add(DURATION_FIELD);
  const list = [...set].sort();
  depsCache.set(rule, list);
  return list;
}

/** True once a rule's stated validity has passed, or when the date cannot be read. */
function complianceExpired(rule: Rule, now: Date): boolean {
  const until = rule.compliance?.validUntil;
  if (!until) return false;
  const end = Date.parse(`${until}T23:59:59Z`);
  return Number.isNaN(end) || end < now.getTime();
}

function computeQuantity(spec: QuantitySpec | undefined, view: View): Quantity {
  if (!spec) return { kind: 'exact', value: 1 };
  const bound = (n: number) => {
    let v = Math.max(0, Math.ceil(n));
    if (spec.min !== undefined) v = Math.max(v, spec.min);
    if (spec.max !== undefined) v = Math.min(v, spec.max);
    return v;
  };
  if (spec.perDay === undefined) return { kind: 'exact', value: bound(spec.base) };
  const duration = view.get(DURATION_FIELD);
  if (!duration?.known || typeof duration.value !== 'number' || duration.value <= 0) {
    // Unknown stay: say "about this many per day" instead of inventing a length.
    return { kind: 'flexible', base: spec.base, perDay: spec.perDay };
  }
  let days = duration.value;
  if (spec.dayCap !== undefined) {
    const capApplies = spec.dayCapWhen ? evaluate(spec.dayCapWhen, view) === 'TRUE' : true;
    if (capApplies) days = Math.min(days, spec.dayCap);
  }
  return { kind: 'exact', value: bound(spec.base + spec.perDay * days) };
}

function describe(value: Resolved | undefined): string {
  if (!value?.known) return 'unknown';
  if (value.notApplicable) return 'not applicable';
  if (typeof value.value === 'boolean') return value.value ? 'yes' : 'no';
  return Array.isArray(value.value) ? value.value.join(', ') : String(value.value);
}

function explain(rule: Rule, result: Tri, view: View): string {
  const text = rule.reason.replace(/\{([A-Za-z0-9_.]+)\}/g, (_m, key: string) =>
    describe(view.get(key)),
  );
  if (result !== 'UNKNOWN') return text;
  const missing = dependenciesOf(rule)
    .filter((k) => !view.get(k)?.known)
    .map((k) => k.slice(k.lastIndexOf('.') + 1));
  return missing.length ? `${text} (not confirmed: ${missing.join(', ')} unknown)` : text;
}

function evidenceFor(rule: Rule, stateKey: string, result: Tri, view: View): Evidence {
  return {
    ruleKey: stateKey,
    result,
    fields: [...collectFields(rule.when)].sort().map((field) => {
      const r = view.get(field);
      return {
        field,
        status: r?.status ?? 'unknown',
        source: r?.source ?? 'none',
        known: r?.known ?? false,
      };
    }),
  };
}

function hasActivity(u: UserState): boolean {
  return (
    u.state !== 'pending' ||
    u.packedQuantity !== undefined ||
    u.quantityOverride !== undefined ||
    Boolean(u.note) ||
    Boolean(u.removed) ||
    Boolean(u.accepted)
  );
}

/**
 * Does this item count toward packing progress? Unaccepted suggestions and unverified items never
 * do. Packing a suggestion counts as accepting it: it is in the bag, so it must be in the numbers,
 * even if the evidence behind it later disappears.
 */
export function countsTowardProgress(item: ChecklistItem): boolean {
  if (item.stale || item.user.removed || item.user.state === 'not_required') return false;
  if (COUNTED.includes(item.category)) return true;
  return (
    item.category === 'conditional' && (Boolean(item.user.accepted) || item.user.state === 'packed')
  );
}

function progressOf(items: ChecklistItem[]): Progress {
  const counted = items.filter(countsTowardProgress);
  const packed = counted.filter((i) => i.user.state === 'packed').length;
  return {
    packed,
    total: counted.length,
    percent: counted.length === 0 ? null : Math.round((packed / counted.length) * 1000) / 10,
  };
}

function baggageOf(
  items: ChecklistItem[],
  defs: ReadonlyMap<string, ItemDef>,
  view: View,
): BaggageEstimate {
  const included = items.filter(
    (i) =>
      !i.user.removed &&
      i.user.state !== 'not_required' &&
      (countsTowardProgress(i) || (i.stale === true && i.user.state === 'packed')),
  );
  const all = { min: 0, max: 0, incomplete: false, weighted: false };
  const checked = { min: 0, max: 0, incomplete: false };
  for (const item of included) {
    const weight = defs.get(item.itemKey)?.weightGrams;
    const qty =
      item.user.packedQuantity ??
      item.user.quantityOverride ??
      (item.quantity.kind === 'exact' ? item.quantity.value : undefined);
    const inChecked = item.bag === 'checked' || item.bag === 'either';
    if (!weight || qty === undefined) {
      all.incomplete = true;
      if (inChecked) checked.incomplete = true;
      continue;
    }
    all.weighted = true;
    all.min += (weight.min * qty) / 1000;
    all.max += (weight.max * qty) / 1000;
    if (inChecked) {
      checked.min += (weight.min * qty) / 1000;
      checked.max += (weight.max * qty) / 1000;
    }
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  const base: BaggageEstimate = {
    weightKg: all.weighted ? { min: round(all.min), max: round(all.max) } : null,
    incomplete: all.incomplete,
    allowance: 'not_checked',
  };
  const allowance = view.get(ALLOWANCE_FIELD);
  // No confirmed allowance means no limit check. The checklist itself is unaffected.
  if (!allowance?.known || typeof allowance.value !== 'number' || allowance.value <= 0) return base;
  base.allowanceKg = allowance.value;
  if (checked.min > allowance.value) base.allowance = 'over';
  else if (checked.incomplete) base.allowance = 'unknown_weight';
  else base.allowance = checked.max <= allowance.value ? 'within' : 'may_exceed';
  return base;
}

/**
 * Builds the checklist. Pure and deterministic: the same input always gives the same output.
 * It never throws because of missing context; a rule that cannot be evaluated is recorded and
 * treated as unknown.
 */
export function generateChecklist(input: GenerateInput): Checklist {
  const { bundle, context, now } = input;
  const defs = new Map(bundle.fields.map((f) => [f.key, f]));
  const itemDefs = new Map(bundle.items.map((i) => [i.key, i]));
  const diag: Checklist['diagnostics'] = {
    failedRules: [],
    conflictedFields: [],
    fallbacksUsed: [],
    rulesEvaluated: 0,
    rulesReused: 0,
  };
  const scopeDiag: ScopeDiagnostics = diag;

  const tripView = resolveScope(context.trip, 'trip.', bundle, defs, now, scopeDiag);
  const seen = new Set<string>();
  const travellerList = context.travellers.filter((t) => !seen.has(t.id) && seen.add(t.id));
  if (travellerList.length === 0) travellerList.push({ id: UNSPECIFIED_TRAVELLER, fields: {} });
  const views = travellerList.map((t) => {
    const own = resolveScope(t.fields, 'traveller.', bundle, defs, now, scopeDiag, t.id);
    return { id: t.id, view: new Map([...tripView, ...own]) as View };
  });

  const reusable =
    input.previous?.bundleVersion === bundle.version ? input.previous.ruleStates : {};
  const ruleStates: Record<string, RuleState> = {};
  const acc = new Map<string, Accumulator>();
  const restrictions = new Map<string, Restriction[]>();

  const evaluateRule = (
    rule: Rule,
    view: View,
    stateKey: string,
  ): { result: Tri; failed: boolean } => {
    const sig = dependenciesOf(rule)
      .map((k) => `${k}=${fieldSignature(view.get(k))}`)
      .join(';');
    const cached = reusable[stateKey];
    if (cached && cached.sig === sig) {
      ruleStates[stateKey] = cached;
      diag.rulesReused++;
      return { result: cached.result, failed: false };
    }
    diag.rulesEvaluated++;
    try {
      const result = evaluate(rule.when, view);
      ruleStates[stateKey] = { result, sig };
      return { result, failed: false };
    } catch {
      // A broken rule must not take the checklist down with it. It counts as unknown.
      diag.failedRules.push(stateKey);
      ruleStates[stateKey] = { result: 'UNKNOWN', sig: 'failed' };
      return { result: 'UNKNOWN', failed: true };
    }
  };

  for (const rule of bundle.rules) {
    const def = itemDefs.get(rule.itemKey);
    if (!def) {
      diag.failedRules.push(rule.key);
      continue;
    }
    const targets =
      rule.scope === 'trip'
        ? [{ id: undefined as string | undefined, view: tripView as View }]
        : views.map((v) => ({ id: v.id as string | undefined, view: v.view }));
    for (const target of targets) {
      const stateKey = target.id ? `${rule.key}@${target.id}` : rule.key;
      const { result, failed } = evaluateRule(rule, target.view, stateKey);

      if (rule.kind === 'restriction') {
        const list = restrictions.get(rule.itemKey) ?? [];
        list.push({ rule, stateKey, travellerId: target.id, result, failed });
        restrictions.set(rule.itemKey, list);
        continue;
      }
      let category: Category | undefined;
      if (result === 'TRUE') category = rule.category;
      else if (result === 'UNKNOWN') {
        if (rule.onUnknown === 'as_conditional') category = 'conditional';
        else if (rule.onUnknown === 'as_verification') category = 'verification';
        // "include" keeps the rule's group, but never essential: unknown cannot make it so.
        else if (rule.onUnknown === 'include') {
          category = rule.category === 'essential' ? 'recommended' : rule.category;
        }
      }
      if (!category) continue;
      // Shared items (one first-aid kit) become one group item, however many travellers need it.
      const grouped = def.shareable === true || rule.scope === 'trip';
      const travellerId = grouped ? undefined : target.id;
      const id = travellerId ? `${rule.itemKey}@${travellerId}` : rule.itemKey;
      const slot = acc.get(id) ?? { itemKey: rule.itemKey, travellerId, contributions: [] };
      slot.contributions.push({
        rule,
        stateKey,
        result,
        category,
        view: target.view,
        quantity: computeQuantity(rule.quantity, target.view),
      });
      acc.set(id, slot);
    }
  }

  const previousById = new Map((input.previous?.items ?? []).map((i) => [i.id, i]));
  const userFor = (id: string): UserState =>
    input.userState?.[id] ?? previousById.get(id)?.user ?? PENDING;

  const items: ChecklistItem[] = [];
  const blocked: BlockedItem[] = [];
  const blockedKeys = new Set<string>();

  for (const [id, slot] of acc) {
    const def = itemDefs.get(slot.itemKey)!;
    const warnings: string[] = [];
    const evidence: Evidence[] = [];
    let verification = slot.contributions.some((c) => c.category === 'verification');
    let isBlocked = false;

    for (const r of restrictions.get(slot.itemKey) ?? []) {
      const applies =
        r.travellerId === undefined ||
        slot.travellerId === undefined ||
        r.travellerId === slot.travellerId;
      if (!applies) continue;
      const view = r.travellerId ? views.find((v) => v.id === r.travellerId)!.view : tripView;
      // Out-of-date rules cannot vouch that something is allowed, so a clear "no" becomes unknown.
      const expired = complianceExpired(r.rule, now);
      const result: Tri = expired && r.result === 'FALSE' ? 'UNKNOWN' : r.result;
      evidence.push(evidenceFor(r.rule, r.stateKey, result, view));
      if (expired) {
        verification = true;
        warnings.push(
          `Check before you travel: the source for this rule (${r.rule.compliance?.jurisdiction ?? 'unknown'}) is out of date.`,
        );
      }
      if (result === 'TRUE') {
        const reason = explain(r.rule, result, view);
        if (r.rule.effect === 'block') {
          isBlocked = true;
          if (!blockedKeys.has(`${slot.itemKey}|${r.rule.key}`)) {
            blockedKeys.add(`${slot.itemKey}|${r.rule.key}`);
            blocked.push({ itemKey: slot.itemKey, ruleKey: r.rule.key, reason });
          }
        } else warnings.push(reason);
      } else if (result === 'UNKNOWN' && !expired) {
        // A restriction we could not check, or whose checker failed, is never silently skipped.
        const flag =
          r.failed ||
          r.rule.onUnknown === 'as_verification' ||
          r.rule.onUnknown === 'as_conditional';
        if (flag) {
          verification = true;
          warnings.push(explain(r.rule, result, view));
        }
      }
    }
    if (isBlocked) continue;

    const best = slot.contributions.reduce(
      (a, c) => (rank(c.category) < rank(a) ? c.category : a),
      slot.contributions[0]!.category,
    );
    const needed = new Map<string, Resolved | undefined>();
    let weight = 0;
    for (const c of slot.contributions) {
      evidence.push(evidenceFor(c.rule, c.stateKey, c.result, c.view));
      for (const f of collectFields(c.rule.when)) needed.set(f, c.view.get(f));
      weight = Math.max(weight, c.rule.weight ?? DEFAULT_RELEVANCE);
    }
    const knownNeeded = [...needed.values()].filter((r) => r?.known);
    const quality =
      needed.size === 0
        ? 1
        : knownNeeded.length === 0
          ? 0
          : knownNeeded.reduce((s, r) => s + sourceQualityOf(r!.source, bundle.sourceQuality), 0) /
            knownNeeded.length;
    const firm = slot.contributions.find((c) => c.result === 'TRUE' && c.rule.quantity);
    const any = slot.contributions.find((c) => c.rule.quantity);
    const quantity = (firm ?? any)?.quantity ?? ({ kind: 'exact', value: 1 } as Quantity);

    items.push({
      id,
      itemKey: slot.itemKey,
      label: def.label,
      scope: slot.travellerId ? 'traveller' : 'group',
      ...(slot.travellerId ? { travellerId: slot.travellerId } : {}),
      category: best,
      bag: def.bag,
      quantity,
      reasons: [...new Set(slot.contributions.map((c) => explain(c.rule, c.result, c.view)))],
      warnings,
      verificationRequired: verification,
      evidence,
      metrics: {
        relevance: weight,
        evidenceCoverage:
          needed.size === 0 ? 1 : Math.round((knownNeeded.length / needed.size) * 100) / 100,
        evidenceQuality: Math.round(quality * 100) / 100,
      },
      origin: 'generated',
      user: userFor(id),
    });
  }

  // Keep anything the customer had acted on, even if it is no longer recommended. An item the
  // customer never touched simply goes away.
  const generatedIds = new Set(items.map((i) => i.id));
  for (const prev of input.previous?.items ?? []) {
    if (generatedIds.has(prev.id) || prev.origin === 'custom') continue;
    // A restriction wins over anything the customer had packed, even if the item is no longer
    // being recommended.
    const restricted = (restrictions.get(prev.itemKey) ?? []).some(
      (r) =>
        r.result === 'TRUE' &&
        r.rule.effect === 'block' &&
        (r.travellerId === undefined ||
          prev.travellerId === undefined ||
          r.travellerId === prev.travellerId),
    );
    if (restricted) continue;
    const user = userFor(prev.id);
    if (!hasActivity(user)) continue;
    items.push({
      ...prev,
      stale: true,
      user,
      reasons: [
        'No longer recommended for your current trip details. Kept because you had marked it.',
      ],
    });
  }

  for (const custom of input.customItems ?? []) {
    items.push({
      id: custom.id,
      itemKey: custom.id,
      label: custom.label,
      scope: custom.travellerId ? 'traveller' : 'group',
      ...(custom.travellerId ? { travellerId: custom.travellerId } : {}),
      category: 'optional',
      bag: custom.bag,
      quantity: { kind: 'exact', value: custom.quantity },
      reasons: ['Added by you.'],
      warnings: [],
      verificationRequired: false,
      evidence: [],
      metrics: { relevance: 1, evidenceCoverage: 1, evidenceQuality: 1 },
      origin: 'custom',
      user:
        input.userState?.[custom.id] ?? custom.user ?? previousById.get(custom.id)?.user ?? PENDING,
    });
  }

  items.sort(
    (a, b) =>
      rank(a.category) - rank(b.category) ||
      a.label.localeCompare(b.label) ||
      a.id.localeCompare(b.id),
  );

  const isKnown = (key: string): boolean =>
    key.startsWith('trip.')
      ? tripView.get(key)?.known === true
      : views.length > 0 && views.every((v) => v.view.get(key)?.known === true);
  const fieldKeys = bundle.fields.map((f) => f.key);
  const capabilities = bundle.capabilities ?? [];

  return {
    bundleVersion: bundle.version,
    items,
    blocked,
    progress: progressOf(items),
    baggage: baggageOf(items, itemDefs, tripView),
    knownFields: fieldKeys.filter((k) =>
      k.startsWith('trip.') ? isKnown(k) : views.some((v) => v.view.get(k)?.known === true),
    ),
    unknownFields: fieldKeys.filter((k) => !isKnown(k)),
    activeCapabilities: capabilities.filter((c) => c.requires.every(isKnown)).map((c) => c.key),
    inactiveCapabilities: capabilities.filter((c) => !c.requires.every(isKnown)).map((c) => c.key),
    diagnostics: diag,
    ruleStates,
  };
}
