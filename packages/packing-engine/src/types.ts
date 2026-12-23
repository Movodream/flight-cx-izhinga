/**
 * Types for the packing engine. The engine is pure: no network, no database, no clock except
 * the `now` it is given. Everything it needs arrives as a context and a master bundle.
 */

export type Scalar = string | number | boolean;
export type FieldType = 'string' | 'number' | 'boolean' | 'string[]';

/** How much we trust a piece of context. Missing information is never "false". */
export const CONTEXT_STATUSES = [
  'confirmed',
  'user_provided',
  'derived',
  'inferred',
  'defaulted',
  'unknown',
  'stale',
  'conflicted',
  'unavailable',
  'not_applicable',
] as const;
export type ContextStatus = (typeof CONTEXT_STATUSES)[number];

/** Statuses a rule may rely on unless a field says otherwise. */
export const DEFAULT_ACCEPTED_STATUSES: readonly ContextStatus[] = [
  'confirmed',
  'user_provided',
  'derived',
];

export interface ContextValue {
  value?: Scalar | Scalar[] | undefined;
  status: ContextStatus;
  /** Where it came from, for example "customer", "booking", "engine:latitude". */
  source: string;
  /** ISO 8601. Needed when the field has a freshness limit. */
  observedAt?: string | undefined;
}

/** One value, or several candidates from different sources. The conflict resolver picks one. */
export type FieldInput = ContextValue | ContextValue[];

export interface TravellerContext {
  id: string;
  fields: Record<string, FieldInput>;
}

export interface TripContext {
  /** Trip-wide fields, keyed "trip.*". */
  trip: Record<string, FieldInput>;
  /** Known travellers. May be empty: the engine then plans for one unspecified traveller. */
  travellers: TravellerContext[];
}

export type Tri = 'TRUE' | 'FALSE' | 'UNKNOWN';

export const OPS = [
  'eq',
  'neq',
  'in',
  'notIn',
  'gt',
  'gte',
  'lt',
  'lte',
  'contains',
  'known',
  'unknown',
] as const;
export type Op = (typeof OPS)[number];

/** The restricted rule language. Data only: there is no way to run code from a rule. */
export type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | { field: string; op: Op; value?: Scalar | Scalar[] };

export interface FieldDef {
  /** "trip.*" or "traveller.*". */
  key: string;
  type: FieldType;
  /** Plain-language name for forms. */
  label?: string;
  /** Allowed values, for forms. Does not restrict what a source may send. */
  options?: string[];
  /** Defaults to confirmed, user_provided and derived. */
  acceptedStatuses?: ContextStatus[];
  /** A value older than this is treated as stale, which counts as unknown. */
  maxAgeDays?: number;
}

export const CATEGORIES = [
  'essential',
  'recommended',
  'optional',
  'conditional',
  'verification',
] as const;
export type Category = (typeof CATEGORIES)[number];

export type BagKind = 'cabin' | 'checked' | 'either' | 'digital' | 'worn';

export interface ItemDef {
  key: string;
  label: string;
  bag: BagKind;
  /** One for the whole group (for example a first-aid kit), not one per traveller. */
  shareable?: boolean;
  /** Estimated weight of one unit, in grams. Absent means "not estimated". */
  weightGrams?: { min: number; max: number };
  /** Documents, prescribed medical supplies and safety gear are never dropped for weight. */
  protectedFromWeightLimit?: boolean;
}

export interface QuantitySpec {
  base: number;
  /** Extra units per day of stay. Needs a known duration to become a number. */
  perDay?: number;
  min?: number;
  max?: number;
  /** Cap the days counted, for example when laundry is available. */
  dayCap?: number;
  dayCapWhen?: Condition;
}

export type OnUnknown = 'omit' | 'as_conditional' | 'as_verification' | 'include';

export interface Rule {
  key: string;
  itemKey: string;
  /** Independent evaluation group. A failure in one group never stops another. */
  group: string;
  scope: 'trip' | 'traveller';
  /** "restriction" rules override recommendations. */
  kind: 'recommend' | 'restriction';
  /** For "recommend": the group the item lands in when the condition is TRUE. */
  category: Category;
  when: Condition;
  /** What to do when the condition is UNKNOWN. Every rule must say. */
  onUnknown: OnUnknown;
  /** For "restriction" rules when TRUE. */
  effect?: 'block' | 'warn';
  quantity?: QuantitySpec;
  /** 0 to 1. Reported as relevance. Never changes the group. */
  weight?: number;
  /** Human-readable reason. {field.key} placeholders are filled from known values. */
  reason: string;
  /**
   * Where a legal or safety rule comes from. When "validUntil" has passed, the rule can no longer
   * be trusted either way, so the item is flagged for verification.
   */
  compliance?: {
    source: string;
    jurisdiction: string;
    verifiedOn: string;
    validUntil?: string | undefined;
  };
}

export interface Capability {
  key: string;
  /** Active only while every one of these fields is known. */
  requires: string[];
}

export interface Question {
  key: string;
  fieldKey: string;
  text: string;
}

/**
 * An approved assumption for a field nobody has told us about. It is recorded with the status
 * "defaulted", which a rule can only use if the field lists "defaulted" as accepted.
 */
export interface FallbackPolicy {
  field: string;
  value: Scalar | Scalar[];
  /** Why the team approved it. Shown as the source, for example "assumption:solo-default". */
  key: string;
}

export interface MasterBundle {
  version: number;
  fallbacks?: FallbackPolicy[];
  fields: FieldDef[];
  items: ItemDef[];
  rules: Rule[];
  capabilities?: Capability[];
  questions?: Question[];
  /** Higher wins when two sources disagree about one field. */
  sourceRanks?: Record<string, number>;
  /** 0 to 1. Quality of a source, used for the evidence-quality number. */
  sourceQuality?: Record<string, number>;
}

export type ItemState = 'pending' | 'packed' | 'not_required';

/** Everything the customer has decided. Regeneration never overwrites it. */
export interface UserState {
  state: ItemState;
  packedQuantity?: number;
  quantityOverride?: number;
  note?: string;
  /** The customer removed this item. It stays removed. */
  removed?: boolean;
  /** The customer accepted a conditional suggestion, so it now counts. */
  accepted?: boolean;
}

export type Quantity =
  { kind: 'exact'; value: number } | { kind: 'flexible'; base: number; perDay: number };

export interface EvidenceField {
  field: string;
  status: ContextStatus;
  source: string;
  known: boolean;
}

export interface Evidence {
  ruleKey: string;
  result: Tri;
  fields: EvidenceField[];
}

export interface ItemMetrics {
  /** The rule's declared weight. Reported only. */
  relevance: number;
  /** Share of the fields the rules needed that were known. */
  evidenceCoverage: number;
  /** Average trust in the known fields. */
  evidenceQuality: number;
}

export interface ChecklistItem {
  /** Stable across regenerations: itemKey, or itemKey@travellerId. */
  id: string;
  itemKey: string;
  label: string;
  scope: 'group' | 'traveller';
  travellerId?: string;
  category: Category;
  bag: BagKind;
  quantity: Quantity;
  reasons: string[];
  warnings: string[];
  verificationRequired: boolean;
  evidence: Evidence[];
  metrics: ItemMetrics;
  origin: 'generated' | 'custom';
  /** Kept because the customer had acted on it, though it is no longer recommended. */
  stale?: boolean;
  user: UserState;
}

export interface BlockedItem {
  itemKey: string;
  ruleKey: string;
  reason: string;
}

export interface Diagnostics {
  /** Rules whose evaluator threw. Their result is UNKNOWN and compliance rules flag verification. */
  failedRules: string[];
  /** Fields whose candidates disagreed with equal standing. */
  conflictedFields: string[];
  /** Fields filled by an approved assumption or a derivation. */
  fallbacksUsed: string[];
  rulesEvaluated: number;
  rulesReused: number;
}

export interface Progress {
  packed: number;
  total: number;
  /** Null when nothing counts yet. */
  percent: number | null;
}

export interface BaggageEstimate {
  /** Null when no counted item has a weight estimate. */
  weightKg: { min: number; max: number } | null;
  /** True when some counted items have no weight or an unknown quantity. */
  incomplete: boolean;
  allowance: 'not_checked' | 'within' | 'may_exceed' | 'over' | 'unknown_weight';
  allowanceKg?: number;
}

export interface Checklist {
  bundleVersion: number;
  items: ChecklistItem[];
  blocked: BlockedItem[];
  progress: Progress;
  baggage: BaggageEstimate;
  knownFields: string[];
  unknownFields: string[];
  activeCapabilities: string[];
  inactiveCapabilities: string[];
  diagnostics: Diagnostics;
  /** Cached rule results, used to re-evaluate only what changed. */
  ruleStates: Record<string, RuleState>;
}

export interface RuleState {
  result: Tri;
  /** Fingerprint of the context the result was computed from. */
  sig: string;
}

export interface CustomItem {
  id: string;
  label: string;
  quantity: number;
  bag: BagKind;
  travellerId?: string;
  user?: UserState;
}

export interface GenerateInput {
  bundle: MasterBundle;
  context: TripContext;
  now: Date;
  /** The last checklist. Lets the engine keep stale items and reuse unchanged rule results. */
  previous?: Checklist | undefined;
  /** What the customer has decided, by item id. Wins over anything in `previous`. */
  userState?: Record<string, UserState>;
  customItems?: CustomItem[];
}
