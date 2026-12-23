import {
  DEFAULT_ACCEPTED_STATUSES,
  OPS,
  type Condition,
  type ContextStatus,
  type ContextValue,
  type FieldDef,
  type Op,
  type Scalar,
  type Tri,
} from './types';

export interface Resolved {
  known: boolean;
  value?: Scalar | Scalar[] | undefined;
  status: ContextStatus;
  source: string;
  notApplicable?: boolean;
  /** Why a value could not be used. */
  why?: 'missing' | 'status' | 'stale' | 'type' | 'conflicted';
}

const UNUSABLE: ContextStatus[] = ['unknown', 'unavailable', 'stale', 'conflicted'];
const DAY_MS = 86_400_000;

function matchesType(def: FieldDef, value: Scalar | Scalar[]): boolean {
  if (def.type === 'string[]') {
    return Array.isArray(value) && value.every((v) => typeof v === 'string');
  }
  return !Array.isArray(value) && typeof value === def.type;
}

/** Decides whether a context value can be relied on. Anything doubtful is unknown, not false. */
export function resolveField(
  def: FieldDef | undefined,
  cv: ContextValue | undefined,
  now: Date,
): Resolved {
  if (!cv) return { known: false, status: 'unknown', source: 'none', why: 'missing' };
  if (cv.status === 'not_applicable') {
    return { known: true, status: cv.status, source: cv.source, notApplicable: true };
  }
  if (cv.status === 'conflicted') {
    return { known: false, status: cv.status, source: cv.source, why: 'conflicted' };
  }
  if (cv.status === 'stale')
    return { known: false, status: cv.status, source: cv.source, why: 'stale' };
  if (UNUSABLE.includes(cv.status) || cv.value === undefined) {
    return { known: false, status: cv.status, source: cv.source, why: 'missing' };
  }
  const accepted = def?.acceptedStatuses ?? DEFAULT_ACCEPTED_STATUSES;
  if (!accepted.includes(cv.status)) {
    return { known: false, status: cv.status, source: cv.source, why: 'status' };
  }
  if (def?.maxAgeDays !== undefined) {
    const at = cv.observedAt ? Date.parse(cv.observedAt) : NaN;
    // A freshness limit with no observation time cannot be checked, so it cannot be trusted.
    if (Number.isNaN(at) || now.getTime() - at > def.maxAgeDays * DAY_MS) {
      return { known: false, status: 'stale', source: cv.source, why: 'stale' };
    }
  }
  if (def && !matchesType(def, cv.value)) {
    return { known: false, status: cv.status, source: cv.source, why: 'type' };
  }
  return { known: true, value: cv.value, status: cv.status, source: cv.source };
}

// ---------- three-state logic ----------

export const and = (values: Tri[]): Tri => {
  if (values.includes('FALSE')) return 'FALSE';
  return values.includes('UNKNOWN') ? 'UNKNOWN' : 'TRUE';
};
export const or = (values: Tri[]): Tri => {
  if (values.includes('TRUE')) return 'TRUE';
  return values.includes('UNKNOWN') ? 'UNKNOWN' : 'FALSE';
};
export const not = (v: Tri): Tri => (v === 'UNKNOWN' ? 'UNKNOWN' : v === 'TRUE' ? 'FALSE' : 'TRUE');

function compare(op: Op, actual: Scalar | Scalar[], expected: Scalar | Scalar[] | undefined): Tri {
  const yes = (b: boolean): Tri => (b ? 'TRUE' : 'FALSE');
  switch (op) {
    case 'eq':
      return yes(actual === expected);
    case 'neq':
      return yes(actual !== expected);
    case 'in':
      return Array.isArray(expected) ? yes(expected.includes(actual as Scalar)) : 'UNKNOWN';
    case 'notIn':
      return Array.isArray(expected) ? yes(!expected.includes(actual as Scalar)) : 'UNKNOWN';
    case 'contains':
      return Array.isArray(actual) && !Array.isArray(expected) && expected !== undefined
        ? yes(actual.includes(expected as string))
        : 'UNKNOWN';
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      if (typeof actual !== 'number' || typeof expected !== 'number') return 'UNKNOWN';
      if (op === 'gt') return yes(actual > expected);
      if (op === 'gte') return yes(actual >= expected);
      return yes(op === 'lt' ? actual < expected : actual <= expected);
    }
    default:
      return 'UNKNOWN';
  }
}

function leaf(
  c: { field: string; op: Op; value?: Scalar | Scalar[] },
  r: Resolved | undefined,
): Tri {
  if (c.op === 'known') return r?.known ? 'TRUE' : 'FALSE';
  if (c.op === 'unknown') return r?.known ? 'FALSE' : 'TRUE';
  if (!r || !r.known) return 'UNKNOWN';
  if (r.notApplicable) {
    // The question does not apply, which is a known answer: nothing equals it.
    return c.op === 'neq' || c.op === 'notIn' ? 'TRUE' : 'FALSE';
  }
  return compare(c.op, r.value as Scalar | Scalar[], c.value);
}

/** Evaluates a condition against already-resolved fields. Never throws on well-formed input. */
export function evaluate(cond: Condition, fields: ReadonlyMap<string, Resolved>): Tri {
  if ('all' in cond) return and(cond.all.map((c) => evaluate(c, fields)));
  if ('any' in cond) return or(cond.any.map((c) => evaluate(c, fields)));
  if ('not' in cond) return not(evaluate(cond.not, fields));
  return leaf(cond, fields.get(cond.field));
}

/** Every field a condition refers to. Used for evidence and for re-evaluating only what changed. */
export function collectFields(cond: Condition, into: Set<string> = new Set()): Set<string> {
  // Conditions come from the database. A malformed one must not throw here: it is evaluated
  // later inside a guard, where it is recorded as a failed rule.
  if (typeof cond !== 'object' || cond === null) return into;
  if ('all' in cond) {
    if (Array.isArray(cond.all)) cond.all.forEach((c) => collectFields(c, into));
  } else if ('any' in cond) {
    if (Array.isArray(cond.any)) cond.any.forEach((c) => collectFields(c, into));
  } else if ('not' in cond) collectFields(cond.not, into);
  else if (typeof cond.field === 'string') into.add(cond.field);
  return into;
}

// ---------- validation of conditions that arrive as data ----------

const MAX_DEPTH = 8;
const MAX_NODES = 64;
const MAX_LIST = 50;
const isScalar = (v: unknown): v is Scalar =>
  typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';

/**
 * Checks that a condition from the database only uses allowlisted fields and operators and stays
 * small. Returns a list of problems; empty means it is safe to evaluate.
 */
export function validateCondition(input: unknown, fields: ReadonlyMap<string, FieldDef>): string[] {
  const problems: string[] = [];
  let nodes = 0;
  const visit = (node: unknown, depth: number): void => {
    if (++nodes > MAX_NODES) {
      if (nodes === MAX_NODES + 1) problems.push(`condition has more than ${MAX_NODES} parts`);
      return;
    }
    if (depth > MAX_DEPTH) {
      problems.push(`condition is nested deeper than ${MAX_DEPTH} levels`);
      return;
    }
    if (typeof node !== 'object' || node === null) {
      problems.push('condition part is not an object');
      return;
    }
    const n = node as Record<string, unknown>;
    if ('all' in n || 'any' in n) {
      const list = (n.all ?? n.any) as unknown;
      if (!Array.isArray(list)) problems.push('"all"/"any" must be a list');
      else list.forEach((c) => visit(c, depth + 1));
      return;
    }
    if ('not' in n) return visit(n.not, depth + 1);
    const { field, op, value } = n;
    if (typeof field !== 'string' || !fields.has(field)) {
      problems.push(`unknown field "${String(field)}"`);
      return;
    }
    if (typeof op !== 'string' || !(OPS as readonly string[]).includes(op)) {
      problems.push(`operator "${String(op)}" is not allowed`);
      return;
    }
    const def = fields.get(field)!;
    const scalarField = def.type !== 'string[]';
    const typeOk = (v: unknown) => isScalar(v) && typeof v === def.type;
    if (op === 'known' || op === 'unknown') {
      if (value !== undefined) problems.push(`"${op}" takes no value (${field})`);
    } else if (op === 'in' || op === 'notIn') {
      if (
        !scalarField ||
        !Array.isArray(value) ||
        value.length === 0 ||
        value.length > MAX_LIST ||
        !value.every(typeOk)
      ) {
        problems.push(`"${op}" on ${field} needs a short list of ${def.type} values`);
      }
    } else if (op === 'contains') {
      if (def.type !== 'string[]' || typeof value !== 'string') {
        problems.push(`"contains" needs a text-list field and a text value (${field})`);
      }
    } else if (op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte') {
      if (def.type !== 'number' || typeof value !== 'number') {
        problems.push(`"${op}" needs a number field and a number (${field})`);
      }
    } else if (!scalarField || !typeOk(value)) {
      problems.push(`"${op}" on ${field} needs a ${def.type} value`);
    }
  };
  visit(input, 1);
  return problems;
}
