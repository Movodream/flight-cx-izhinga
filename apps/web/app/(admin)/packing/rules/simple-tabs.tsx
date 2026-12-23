'use client';

import {
  CONTEXT_STATUSES,
  type Capability,
  type ContextStatus,
  type FallbackPolicy,
  type FieldDef,
  type ItemDef,
  type Question,
} from '@izhinga/packing-engine';
import { Plus } from 'lucide-react';
import { Field } from '@/components/field';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { csv, fieldLabel, type Draft } from './common';
import { ListEditor } from './list-editor';

type Props = { draft: Draft; onChange: (next: Draft) => void };
const KEY = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const dup = (key: string, all: Array<{ key: string }>, isNew: boolean) =>
  isNew && all.some((r) => r.key === key) ? 'That key is already used.' : null;

function Choose({
  label,
  value,
  onValueChange,
  options,
  hint,
}: {
  label: string;
  value: string;
  onValueChange: (v: string) => void;
  options: Array<{ value: string; label: string }>;
  hint?: string;
}) {
  return (
    <Field label={label} {...(hint ? { hint } : {})}>
      {({ id }) => (
        <Select value={value} onValueChange={onValueChange}>
          <SelectTrigger id={id} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </Field>
  );
}

export function ItemsTab({ draft, onChange }: Props) {
  return (
    <ListEditor<ItemDef>
      title="Item"
      hint="The things that can appear on a list. Rules decide when each one does."
      addLabel="Add item"
      emptyText="No items yet"
      rows={draft.items}
      keyOf={(r) => r.key}
      blank={() => ({ key: '', label: '', bag: 'either' })}
      columns={[
        { head: 'Item', cell: (r) => <span className="font-semibold">{r.label}</span> },
        { head: 'Packed in', cell: (r) => r.bag },
        {
          head: 'Shared',
          cell: (r) => (r.shareable ? <Badge variant="muted">One per group</Badge> : ''),
        },
        {
          head: 'Weight',
          cell: (r) =>
            r.weightGrams ? (
              `${r.weightGrams.min}–${r.weightGrams.max} g`
            ) : (
              <span className="text-muted-foreground">Not estimated</span>
            ),
        },
      ]}
      isValid={(v, all, isNew) =>
        !KEY.test(v.key)
          ? 'Use letters, numbers, dots and dashes in the key.'
          : !v.label.trim()
            ? 'Enter a name.'
            : v.weightGrams && v.weightGrams.max < v.weightGrams.min
              ? 'The heaviest weight cannot be below the lightest.'
              : dup(v.key, all, isNew)
      }
      onChange={(items) => onChange({ ...draft, items })}
      form={(v, set, isNew) => (
        <>
          <Field label="Key" hint="A short unique id, like power-bank. Cannot change later.">
            {({ id }) => (
              <Input
                id={id}
                disabled={!isNew}
                value={v.key}
                onChange={(e) => set({ key: e.target.value })}
              />
            )}
          </Field>
          <Field label="Name shown to customers">
            {({ id }) => (
              <Input
                id={id}
                value={v.label}
                maxLength={120}
                onChange={(e) => set({ label: e.target.value })}
              />
            )}
          </Field>
          <Choose
            label="Packed in"
            value={v.bag}
            onValueChange={(bag) => set({ bag: bag as ItemDef['bag'] })}
            options={[
              { value: 'cabin', label: 'Cabin bag' },
              { value: 'checked', label: 'Checked bag' },
              { value: 'either', label: 'Either bag' },
              { value: 'worn', label: 'Worn or carried' },
              { value: 'digital', label: 'Digital' },
            ]}
          />
          <label className="flex items-center justify-between gap-3 text-sm font-semibold">
            One for the whole group (for example a first-aid kit)
            <Switch
              checked={Boolean(v.shareable)}
              onCheckedChange={(shareable) => set({ shareable })}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Lightest (grams)" hint="Leave blank if not estimated.">
              {({ id }) => (
                <Input
                  id={id}
                  inputMode="numeric"
                  value={v.weightGrams?.min ?? ''}
                  onChange={(e) =>
                    set({
                      weightGrams:
                        e.target.value === '' && v.weightGrams?.max === undefined
                          ? undefined
                          : {
                              min: Number(e.target.value),
                              max: v.weightGrams?.max ?? Number(e.target.value),
                            },
                    })
                  }
                />
              )}
            </Field>
            <Field label="Heaviest (grams)">
              {({ id }) => (
                <Input
                  id={id}
                  inputMode="numeric"
                  value={v.weightGrams?.max ?? ''}
                  onChange={(e) =>
                    set({
                      weightGrams:
                        e.target.value === ''
                          ? undefined
                          : {
                              min: v.weightGrams?.min ?? Number(e.target.value),
                              max: Number(e.target.value),
                            },
                    })
                  }
                />
              )}
            </Field>
          </div>
          <label className="flex items-center justify-between gap-3 text-sm font-semibold">
            Never drop this to save weight (documents, medicine, safety gear)
            <Switch
              checked={Boolean(v.protectedFromWeightLimit)}
              onCheckedChange={(protectedFromWeightLimit) => set({ protectedFromWeightLimit })}
            />
          </label>
        </>
      )}
    />
  );
}

export function FieldsTab({ draft, onChange }: Props) {
  return (
    <ListEditor<FieldDef>
      title="Detail"
      hint="The trip and traveller details rules can look at. Every one is optional for customers."
      addLabel="Add detail"
      emptyText="No details defined"
      rows={draft.fields}
      keyOf={(r) => r.key}
      blank={() => ({ key: 'trip.', type: 'string' })}
      columns={[
        {
          head: 'Detail',
          cell: (r) => (
            <>
              <span className="font-semibold">{r.label ?? r.key}</span>
              <div className="text-xs text-muted-foreground">{r.key}</div>
            </>
          ),
        },
        { head: 'Type', cell: (r) => r.type },
        {
          head: 'Trusted when',
          cell: (r) =>
            r.acceptedStatuses?.join(', ') ?? (
              <span className="text-muted-foreground">confirmed, user_provided, derived</span>
            ),
        },
        {
          head: 'Expires',
          cell: (r) => (r.maxAgeDays !== undefined ? `${r.maxAgeDays} days` : ''),
        },
      ]}
      isValid={(v, all, isNew) =>
        !/^(trip|traveller)\.[A-Za-z0-9]+$/.test(v.key)
          ? 'Start the key with trip. or traveller., then letters and numbers.'
          : dup(v.key, all, isNew)
      }
      onChange={(fields) => onChange({ ...draft, fields })}
      form={(v, set, isNew) => (
        <>
          <Field label="Key" hint="trip.something or traveller.something. Cannot change later.">
            {({ id }) => (
              <Input
                id={id}
                disabled={!isNew}
                value={v.key}
                onChange={(e) => set({ key: e.target.value })}
              />
            )}
          </Field>
          <Field label="Name">
            {({ id }) => (
              <Input
                id={id}
                value={v.label ?? ''}
                onChange={(e) => set({ label: e.target.value })}
              />
            )}
          </Field>
          <Choose
            label="Type"
            value={v.type}
            onValueChange={(type) => set({ type: type as FieldDef['type'] })}
            options={[
              { value: 'string', label: 'Text' },
              { value: 'number', label: 'Number' },
              { value: 'boolean', label: 'Yes or no' },
              { value: 'string[]', label: 'List of text' },
            ]}
          />
          <Field label="Suggested values" hint="Comma separated. Used for forms only.">
            {({ id }) => (
              <Input
                id={id}
                value={v.options?.join(', ') ?? ''}
                onChange={(e) => set({ options: csv(e.target.value) })}
              />
            )}
          </Field>
          <div className="flex flex-col gap-2">
            <p className="text-sm font-semibold">Rules may rely on a value that is</p>
            <p className="text-xs text-muted-foreground">
              Anything not ticked counts as unknown. Leave all unticked for the safe default.
            </p>
            <div className="grid grid-cols-2 gap-2">
              {CONTEXT_STATUSES.map((s) => {
                const on = v.acceptedStatuses?.includes(s) ?? false;
                return (
                  <label key={s} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={(e) => {
                        const cur = new Set<ContextStatus>(v.acceptedStatuses ?? []);
                        if (e.target.checked) cur.add(s);
                        else cur.delete(s);
                        set(
                          cur.size
                            ? { acceptedStatuses: [...cur] }
                            : { acceptedStatuses: undefined },
                        );
                      }}
                    />
                    {s}
                  </label>
                );
              })}
            </div>
          </div>
          <Field
            label="Out of date after (days)"
            hint="Blank means it never expires. An expired value counts as unknown."
          >
            {({ id }) => (
              <Input
                id={id}
                inputMode="numeric"
                value={v.maxAgeDays ?? ''}
                onChange={(e) =>
                  set({ maxAgeDays: e.target.value === '' ? undefined : Number(e.target.value) })
                }
              />
            )}
          </Field>
        </>
      )}
    />
  );
}

export function SettingsTab({ draft, onChange }: Props) {
  const fieldOptions = draft.fields.map((f) => ({ value: f.key, label: f.label ?? f.key }));
  const sources = [
    ...new Set([
      ...Object.keys(draft.sourceRanks ?? {}),
      ...Object.keys(draft.sourceQuality ?? {}),
    ]),
  ];
  const setSource = (name: string, patch: { rank?: number; quality?: number }) =>
    onChange({
      ...draft,
      sourceRanks: { ...draft.sourceRanks, [name]: patch.rank ?? draft.sourceRanks?.[name] ?? 0 },
      sourceQuality: {
        ...draft.sourceQuality,
        [name]: patch.quality ?? draft.sourceQuality?.[name] ?? 0.5,
      },
    });

  return (
    <div className="flex flex-col gap-5">
      <ListEditor<Question>
        title="Question"
        hint="Optional questions we may ask. Only ones that would settle an unknown rule are offered."
        addLabel="Add question"
        emptyText="No questions"
        rows={draft.questions ?? []}
        keyOf={(r) => r.key}
        blank={() => ({ key: '', fieldKey: draft.fields[0]?.key ?? '', text: '' })}
        columns={[
          { head: 'Question', cell: (r) => r.text },
          { head: 'Settles', cell: (r) => fieldLabel(draft.fields, r.fieldKey) },
        ]}
        isValid={(v, all, isNew) =>
          !KEY.test(v.key)
            ? 'Enter a key.'
            : !v.text.trim()
              ? 'Write the question.'
              : !v.fieldKey
                ? 'Choose a detail.'
                : dup(v.key, all, isNew)
        }
        onChange={(questions) => onChange({ ...draft, questions })}
        form={(v, set, isNew) => (
          <>
            <Field label="Key">
              {({ id }) => (
                <Input
                  id={id}
                  disabled={!isNew}
                  value={v.key}
                  onChange={(e) => set({ key: e.target.value })}
                />
              )}
            </Field>
            <Field label="Question">
              {({ id }) => (
                <Input
                  id={id}
                  maxLength={200}
                  value={v.text}
                  onChange={(e) => set({ text: e.target.value })}
                />
              )}
            </Field>
            <Choose
              label="The answer fills in"
              value={v.fieldKey}
              onValueChange={(fieldKey) => set({ fieldKey })}
              options={fieldOptions}
            />
          </>
        )}
      />

      <ListEditor<Capability>
        title="Feature"
        hint="A feature is on only while every detail it needs is known, for example the baggage limit check."
        addLabel="Add feature"
        emptyText="No features"
        rows={draft.capabilities ?? []}
        keyOf={(r) => r.key}
        blank={() => ({ key: '', requires: [] })}
        columns={[
          { head: 'Feature', cell: (r) => <span className="font-semibold">{r.key}</span> },
          {
            head: 'Needs',
            cell: (r) => r.requires.map((k) => fieldLabel(draft.fields, k)).join(', '),
          },
        ]}
        isValid={(v, all, isNew) =>
          !KEY.test(v.key)
            ? 'Enter a key.'
            : v.requires.length === 0
              ? 'Choose at least one detail.'
              : dup(v.key, all, isNew)
        }
        onChange={(capabilities) => onChange({ ...draft, capabilities })}
        form={(v, set, isNew) => (
          <>
            <Field label="Key">
              {({ id }) => (
                <Input
                  id={id}
                  disabled={!isNew}
                  value={v.key}
                  onChange={(e) => set({ key: e.target.value })}
                />
              )}
            </Field>
            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold">Needs these details</p>
              {draft.fields.map((f) => (
                <label key={f.key} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={v.requires.includes(f.key)}
                    onChange={(e) =>
                      set({
                        requires: e.target.checked
                          ? [...v.requires, f.key]
                          : v.requires.filter((k) => k !== f.key),
                      })
                    }
                  />
                  {f.label ?? f.key}
                </label>
              ))}
            </div>
          </>
        )}
      />

      <ListEditor<FallbackPolicy>
        title="Assumption"
        hint="An approved assumption for a detail nobody has told us. It is labelled “assumed” and only used where the detail trusts assumed values."
        addLabel="Add assumption"
        emptyText="No assumptions"
        rows={draft.fallbacks ?? []}
        keyOf={(r) => r.key}
        blank={() => ({ key: '', field: draft.fields[0]?.key ?? '', value: '' })}
        columns={[
          { head: 'Detail', cell: (r) => fieldLabel(draft.fields, r.field) },
          {
            head: 'Assumed value',
            cell: (r) => (Array.isArray(r.value) ? r.value.join(', ') : String(r.value)),
          },
          { head: 'Why approved', cell: (r) => r.key },
        ]}
        isValid={(v, all, isNew) =>
          !KEY.test(v.key)
            ? 'Enter a short reason key.'
            : dup(
                v.key,
                all.map((a) => ({ key: a.key })),
                isNew,
              )
        }
        onChange={(fallbacks) => onChange({ ...draft, fallbacks })}
        form={(v, set, isNew) => {
          const def = draft.fields.find((f) => f.key === v.field);
          return (
            <>
              <Field label="Reason key" hint="Why the team approved it, for example solo-default.">
                {({ id }) => (
                  <Input
                    id={id}
                    disabled={!isNew}
                    value={v.key}
                    onChange={(e) => set({ key: e.target.value })}
                  />
                )}
              </Field>
              <Choose
                label="Detail"
                value={v.field}
                onValueChange={(field) => set({ field, value: '' })}
                options={fieldOptions}
              />
              <Field
                label="Assumed value"
                hint={
                  def?.type === 'boolean'
                    ? 'Type true or false.'
                    : def?.type === 'string[]'
                      ? 'Comma separated.'
                      : ''
                }
              >
                {({ id }) => (
                  <Input
                    id={id}
                    value={Array.isArray(v.value) ? v.value.join(', ') : String(v.value)}
                    onChange={(e) => {
                      const raw = e.target.value;
                      set({
                        value:
                          def?.type === 'boolean'
                            ? raw === 'true'
                            : def?.type === 'number'
                              ? Number(raw)
                              : def?.type === 'string[]'
                                ? csv(raw)
                                : raw,
                      });
                    }}
                  />
                )}
              </Field>
            </>
          );
        }}
      />

      <Card>
        <CardHeader>
          <CardTitle>Sources</CardTitle>
          <CardDescription>
            When two sources disagree, the higher rank wins. Quality (0 to 1) is shown next to each
            recommendation.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {sources.map((name) => (
            <div key={name} className="grid grid-cols-[1fr_6rem_6rem] items-end gap-3">
              <span className="pb-2 text-sm font-semibold">{name}</span>
              <Field label="Rank">
                {({ id }) => (
                  <Input
                    id={id}
                    inputMode="numeric"
                    value={draft.sourceRanks?.[name] ?? 0}
                    onChange={(e) => setSource(name, { rank: Number(e.target.value) || 0 })}
                  />
                )}
              </Field>
              <Field label="Quality">
                {({ id }) => (
                  <Input
                    id={id}
                    inputMode="decimal"
                    value={draft.sourceQuality?.[name] ?? 0.5}
                    onChange={(e) =>
                      setSource(name, {
                        quality: Math.min(1, Math.max(0, Number(e.target.value) || 0)),
                      })
                    }
                  />
                )}
              </Field>
            </div>
          ))}
          <Button
            variant="outline"
            className="w-fit"
            onClick={() => {
              const name = window.prompt('Name of the source, for example booking');
              if (name && /^[A-Za-z0-9_-]{1,40}$/.test(name) && !sources.includes(name))
                setSource(name, { rank: 0, quality: 0.5 });
            }}
          >
            <Plus /> Add source
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
