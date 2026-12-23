import type {
  Category,
  Condition,
  FieldDef,
  FieldType,
  MasterBundle,
  Op,
  OnUnknown,
  Scalar,
} from '@izhinga/packing-engine';

export type Draft = Omit<MasterBundle, 'version'>;

export const OP_LABEL: Record<Op, string> = {
  eq: 'is',
  neq: 'is not',
  in: 'is one of',
  notIn: 'is not one of',
  gt: 'is above',
  gte: 'is at least',
  lt: 'is below',
  lte: 'is at most',
  contains: 'includes',
  known: 'is known',
  unknown: 'is not known',
};

export const OPS_BY_TYPE: Record<FieldType, Op[]> = {
  boolean: ['eq', 'neq', 'known', 'unknown'],
  number: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'notIn', 'known', 'unknown'],
  string: ['eq', 'neq', 'in', 'notIn', 'known', 'unknown'],
  'string[]': ['contains', 'known', 'unknown'],
};

export const CATEGORY_LABEL: Record<Category, string> = {
  essential: 'Essential',
  recommended: 'Recommended',
  optional: 'Nice to have',
  conditional: 'Suggestion',
  verification: 'Check before you go',
};

export const ON_UNKNOWN: Record<OnUnknown, { label: string; help: string }> = {
  omit: { label: 'Leave it out', help: 'Show nothing until the answer is known.' },
  as_conditional: {
    label: 'Show as a suggestion',
    help: 'Offer it, but do not count it until the customer adds it.',
  },
  as_verification: {
    label: 'Ask them to check',
    help: 'Show under "Check before you go". Never counted.',
  },
  include: {
    label: 'Include anyway',
    help: 'Show it in the rule’s group. Never as essential, because unknown cannot make it essential.',
  },
};

export const fieldLabel = (fields: FieldDef[], key: string): string =>
  fields.find((f) => f.key === key)?.label ?? key;

const show = (v: Scalar | Scalar[] | undefined): string =>
  Array.isArray(v)
    ? v.join(', ')
    : v === undefined
      ? ''
      : typeof v === 'boolean'
        ? v
          ? 'yes'
          : 'no'
        : String(v);

/** A sentence a team member can read, for example "Climate is monsoon and Flying is yes". */
export function describeCondition(c: Condition, fields: FieldDef[]): string {
  if (typeof c !== 'object' || c === null) return 'Invalid condition';
  if ('all' in c) {
    if (!Array.isArray(c.all)) return 'Invalid condition';
    return c.all.length === 0
      ? 'Always'
      : c.all.map((x) => describeCondition(x, fields)).join(' and ');
  }
  if ('any' in c) {
    if (!Array.isArray(c.any)) return 'Invalid condition';
    return `(${c.any.map((x) => describeCondition(x, fields)).join(' or ')})`;
  }
  if ('not' in c) return `not (${describeCondition(c.not, fields)})`;
  const value = c.op === 'known' || c.op === 'unknown' ? '' : ` ${show(c.value)}`;
  return `${fieldLabel(fields, c.field)} ${OP_LABEL[c.op] ?? c.op}${value}`;
}

export function csv(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export const newKey = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
