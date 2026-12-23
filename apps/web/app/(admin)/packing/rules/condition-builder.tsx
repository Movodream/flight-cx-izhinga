'use client';

import type { Condition, FieldDef, Op, Scalar } from '@izhinga/packing-engine';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { csv, OP_LABEL, OPS_BY_TYPE } from './common';

interface Clause {
  field: string;
  op: Op;
  value: string;
}
type Model =
  { mode: 'always' | 'all' | 'any'; clauses: Clause[] } | { mode: 'advanced'; json: string };

const text = (v: Scalar | Scalar[] | undefined) =>
  Array.isArray(v) ? v.join(', ') : v === undefined ? '' : String(v);

function isLeaf(c: unknown): c is { field: string; op: Op; value?: Scalar | Scalar[] } {
  return typeof c === 'object' && c !== null && 'field' in c && 'op' in c;
}

function toModel(c: Condition): Model {
  const toClause = (l: { field: string; op: Op; value?: Scalar | Scalar[] }): Clause => ({
    field: l.field,
    op: l.op,
    value: text(l.value),
  });
  if ('all' in c && Array.isArray(c.all) && c.all.length === 0)
    return { mode: 'always', clauses: [] };
  if ('all' in c && Array.isArray(c.all) && c.all.every(isLeaf))
    return { mode: 'all', clauses: c.all.map(toClause) };
  if ('any' in c && Array.isArray(c.any) && c.any.every(isLeaf))
    return { mode: 'any', clauses: c.any.map(toClause) };
  if (isLeaf(c)) return { mode: 'all', clauses: [toClause(c)] };
  return { mode: 'advanced', json: JSON.stringify(c, null, 2) };
}

function parseValue(clause: Clause, def: FieldDef | undefined): Scalar | Scalar[] | undefined {
  if (clause.op === 'known' || clause.op === 'unknown') return undefined;
  const one = (s: string): Scalar =>
    def?.type === 'boolean' ? s === 'true' : def?.type === 'number' ? Number(s) : s;
  return clause.op === 'in' || clause.op === 'notIn'
    ? csv(clause.value).map(one)
    : one(clause.value.trim());
}

function fromModel(m: Model, fields: FieldDef[]): Condition | null {
  if (m.mode === 'advanced') {
    try {
      return JSON.parse(m.json) as Condition;
    } catch {
      return null;
    }
  }
  if (m.mode === 'always') return { all: [] };
  const leaves: Condition[] = m.clauses
    .filter((c) => c.field)
    .map((c) => {
      const value = parseValue(
        c,
        fields.find((f) => f.key === c.field),
      );
      return { field: c.field, op: c.op, ...(value === undefined ? {} : { value }) };
    });
  return m.mode === 'all' ? { all: leaves } : { any: leaves };
}

const MODE_LABEL = {
  always: 'Always applies',
  all: 'All of these are true',
  any: 'Any of these is true',
};

export function ConditionBuilder({
  value,
  fields,
  onChange,
}: {
  value: Condition;
  fields: FieldDef[];
  onChange: (c: Condition) => void;
}) {
  const [model, setModel] = useState<Model>(() => toModel(value));
  const [jsonError, setJsonError] = useState(false);

  const update = (next: Model) => {
    setModel(next);
    const c = fromModel(next, fields);
    setJsonError(c === null);
    if (c) onChange(c);
  };

  if (model.mode === 'advanced') {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-xs text-muted-foreground">
          This condition is more complex than the form can show. Edit it as data; it is checked
          before publishing.
        </p>
        <Textarea
          rows={8}
          className="font-mono text-xs"
          value={model.json}
          aria-invalid={jsonError}
          onChange={(e) => update({ mode: 'advanced', json: e.target.value })}
        />
        {jsonError && (
          <p className="text-xs font-semibold text-destructive">This is not valid data yet.</p>
        )}
      </div>
    );
  }

  const clauses = model.clauses;
  const setClause = (i: number, patch: Partial<Clause>) =>
    update({ ...model, clauses: clauses.map((c, at) => (at === i ? { ...c, ...patch } : c)) });

  return (
    <div className="flex flex-col gap-3">
      <Select
        value={model.mode}
        onValueChange={(v) =>
          update({
            mode: v as 'always' | 'all' | 'any',
            clauses:
              v === 'always' ? [] : clauses.length ? clauses : [{ field: '', op: 'eq', value: '' }],
          })
        }
      >
        <SelectTrigger aria-label="How the conditions combine" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(Object.keys(MODE_LABEL) as Array<keyof typeof MODE_LABEL>).map((k) => (
            <SelectItem key={k} value={k}>
              {MODE_LABEL[k]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {clauses.map((c, i) => {
        const def = fields.find((f) => f.key === c.field);
        const ops = OPS_BY_TYPE[def?.type ?? 'string'];
        const needsValue = c.op !== 'known' && c.op !== 'unknown';
        return (
          <div key={i} className="flex flex-col gap-2 rounded-lg border border-border p-3">
            <Select
              value={c.field || undefined}
              onValueChange={(f) => {
                const d = fields.find((x) => x.key === f);
                const allowed = OPS_BY_TYPE[d?.type ?? 'string'];
                setClause(i, {
                  field: f,
                  op: allowed.includes(c.op) ? c.op : allowed[0]!,
                  value: '',
                });
              }}
            >
              <SelectTrigger aria-label="Detail to check" className="w-full">
                <SelectValue placeholder="Choose a detail" />
              </SelectTrigger>
              <SelectContent>
                {fields.map((f) => (
                  <SelectItem key={f.key} value={f.key}>
                    {f.label ?? f.key}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex gap-2">
              <Select value={c.op} onValueChange={(op) => setClause(i, { op: op as Op })}>
                <SelectTrigger aria-label="Comparison" className="w-44 shrink-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ops.map((op) => (
                    <SelectItem key={op} value={op}>
                      {OP_LABEL[op]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {needsValue &&
                (def?.type === 'boolean' ? (
                  <Select
                    value={c.value || undefined}
                    onValueChange={(v) => setClause(i, { value: v })}
                  >
                    <SelectTrigger aria-label="Value" className="w-full">
                      <SelectValue placeholder="Choose" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="true">Yes</SelectItem>
                      <SelectItem value="false">No</SelectItem>
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    aria-label="Value"
                    value={c.value}
                    inputMode={def?.type === 'number' ? 'decimal' : undefined}
                    placeholder={
                      c.op === 'in' || c.op === 'notIn'
                        ? 'a, b, c'
                        : (def?.options?.join(' / ') ?? '')
                    }
                    onChange={(e) => setClause(i, { value: e.target.value })}
                  />
                ))}
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Remove this condition"
                onClick={() => update({ ...model, clauses: clauses.filter((_, at) => at !== i) })}
              >
                <Trash2 />
              </Button>
            </div>
          </div>
        );
      })}
      {model.mode !== 'always' && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="w-fit"
          onClick={() =>
            update({ ...model, clauses: [...clauses, { field: '', op: 'eq', value: '' }] })
          }
        >
          <Plus /> Add a condition
        </Button>
      )}
    </div>
  );
}
