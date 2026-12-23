'use client';

import type { Category, Condition, OnUnknown, Rule } from '@izhinga/packing-engine';
import { ListChecks, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { EmptyState } from '@/components/empty-state';
import { Field } from '@/components/field';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { ConditionBuilder } from './condition-builder';
import { CATEGORY_LABEL, describeCondition, newKey, ON_UNKNOWN, type Draft } from './common';

export function RulesTab({ draft, onChange }: { draft: Draft; onChange: (next: Draft) => void }) {
  const [editing, setEditing] = useState<{ rule: Rule | null } | null>(null);
  const itemLabel = (key: string) => draft.items.find((i) => i.key === key)?.label ?? key;

  const save = (rule: Rule, original: Rule | null) => {
    const rules = original
      ? draft.rules.map((r) => (r.key === original.key ? rule : r))
      : [...draft.rules, rule];
    onChange({ ...draft, rules });
    setEditing(null);
  };
  const remove = (key: string) => {
    onChange({ ...draft, rules: draft.rules.filter((r) => r.key !== key) });
    setEditing(null);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          A rule says when an item is suggested, and what to do when the answer is not known.
        </p>
        <Button
          variant="gradient"
          disabled={draft.items.length === 0}
          onClick={() => setEditing({ rule: null })}
        >
          <Plus /> Add rule
        </Button>
      </div>
      {draft.items.length === 0 && (
        <p className="text-sm text-muted-foreground">Add at least one item before adding rules.</p>
      )}
      {draft.rules.length === 0 ? (
        <EmptyState icon={ListChecks} title="No rules yet">
          Bring in the existing packing list from the top of this page, or add a rule.
        </EmptyState>
      ) : (
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead>When</TableHead>
                <TableHead>Group</TableHead>
                <TableHead>If not known</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {draft.rules.map((r) => (
                <TableRow key={r.key}>
                  <TableCell className="font-semibold">
                    {itemLabel(r.itemKey)}
                    <div className="text-xs font-normal text-muted-foreground">
                      {r.scope === 'traveller' ? 'Per traveller' : 'Whole trip'}
                    </div>
                  </TableCell>
                  <TableCell className="max-w-sm whitespace-normal text-sm">
                    {describeCondition(r.when, draft.fields)}
                  </TableCell>
                  <TableCell>
                    {r.kind === 'restriction' ? (
                      <Badge variant={r.effect === 'block' ? 'destructive' : 'warning'}>
                        {r.effect === 'block' ? 'Not allowed' : 'Warning'}
                      </Badge>
                    ) : (
                      <Badge variant="secondary">{CATEGORY_LABEL[r.category]}</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {ON_UNKNOWN[r.onUnknown]?.label}
                  </TableCell>
                  <TableCell>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Edit rule for ${itemLabel(r.itemKey)}`}
                      onClick={() => setEditing({ rule: r })}
                    >
                      <Pencil />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      {editing && (
        <RuleSheet
          key={editing.rule?.key ?? 'new'}
          rule={editing.rule}
          draft={draft}
          onClose={() => setEditing(null)}
          onSave={(r) => save(r, editing.rule)}
          onDelete={editing.rule ? () => remove(editing.rule!.key) : undefined}
        />
      )}
    </div>
  );
}

function RuleSheet({
  rule,
  draft,
  onClose,
  onSave,
  onDelete,
}: {
  rule: Rule | null;
  draft: Draft;
  onClose: () => void;
  onSave: (r: Rule) => void;
  onDelete?: (() => void) | undefined;
}) {
  const [itemKey, setItemKey] = useState(rule?.itemKey ?? draft.items[0]?.key ?? '');
  const [scope, setScope] = useState<Rule['scope']>(rule?.scope ?? 'traveller');
  const [kind, setKind] = useState<Rule['kind']>(rule?.kind ?? 'recommend');
  const [category, setCategory] = useState<Category>(rule?.category ?? 'recommended');
  const [effect, setEffect] = useState<'block' | 'warn'>(rule?.effect ?? 'warn');
  const [onUnknown, setOnUnknown] = useState<OnUnknown>(rule?.onUnknown ?? 'as_conditional');
  const [when, setWhen] = useState<Condition>(rule?.when ?? { all: [] });
  const [reason, setReason] = useState(rule?.reason ?? '');
  const [group, setGroup] = useState(rule?.group ?? 'general');
  const [base, setBase] = useState(String(rule?.quantity?.base ?? ''));
  const [perDay, setPerDay] = useState(String(rule?.quantity?.perDay ?? ''));
  const [min, setMin] = useState(String(rule?.quantity?.min ?? ''));
  const [max, setMax] = useState(String(rule?.quantity?.max ?? ''));
  const [weight, setWeight] = useState(String(rule?.weight ?? ''));
  const [hasSource, setHasSource] = useState(Boolean(rule?.compliance));
  const [source, setSource] = useState(rule?.compliance?.source ?? '');
  const [jurisdiction, setJurisdiction] = useState(rule?.compliance?.jurisdiction ?? '');
  const [verifiedOn, setVerifiedOn] = useState(rule?.compliance?.verifiedOn ?? '');
  const [validUntil, setValidUntil] = useState(rule?.compliance?.validUntil ?? '');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const num = (s: string) => (s.trim() === '' || Number.isNaN(Number(s)) ? undefined : Number(s));

  function submit(e: FormEvent) {
    e.preventDefault();
    const quantity =
      num(base) !== undefined || num(perDay) !== undefined
        ? {
            ...(rule?.quantity ?? {}),
            base: num(base) ?? 0,
            ...(num(perDay) !== undefined ? { perDay: num(perDay)! } : {}),
            ...(num(min) !== undefined ? { min: num(min)! } : {}),
            ...(num(max) !== undefined ? { max: num(max)! } : {}),
          }
        : undefined;
    const next: Rule = {
      key: rule?.key ?? newKey('rule'),
      itemKey,
      group: group.trim() || 'general',
      scope,
      kind,
      category,
      when,
      onUnknown,
      reason: reason.trim(),
      ...(kind === 'restriction' ? { effect } : {}),
      ...(quantity ? { quantity } : {}),
      ...(num(weight) !== undefined ? { weight: num(weight)! } : {}),
      ...(hasSource
        ? {
            compliance: {
              source: source.trim(),
              jurisdiction: jurisdiction.trim(),
              verifiedOn: verifiedOn.trim(),
              ...(validUntil.trim() ? { validUntil: validUntil.trim() } : {}),
            },
          }
        : {}),
    };
    onSave(next);
  }

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{rule ? 'Edit rule' : 'Add a rule'}</SheetTitle>
          <SheetDescription>
            Changes stay in the working copy until you save and publish.
          </SheetDescription>
        </SheetHeader>
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
            <Field label="Item">
              {({ id }) => (
                <Select value={itemKey} onValueChange={setItemKey}>
                  <SelectTrigger id={id} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {draft.items.map((i) => (
                      <SelectItem key={i.key} value={i.key}>
                        {i.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Applies to">
                {({ id }) => (
                  <Select value={scope} onValueChange={(v) => setScope(v as Rule['scope'])}>
                    <SelectTrigger id={id} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="traveller">Each traveller</SelectItem>
                      <SelectItem value="trip">The whole trip</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              </Field>
              <Field label="Type of rule">
                {({ id }) => (
                  <Select value={kind} onValueChange={(v) => setKind(v as Rule['kind'])}>
                    <SelectTrigger id={id} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="recommend">Suggest an item</SelectItem>
                      <SelectItem value="restriction">Restriction</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              </Field>
            </div>
            {kind === 'recommend' ? (
              <Field
                label="Shown as"
                hint="Only a rule can make an item essential. A score never does."
              >
                {({ id }) => (
                  <Select value={category} onValueChange={(v) => setCategory(v as Category)}>
                    <SelectTrigger id={id} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(
                        [
                          'essential',
                          'recommended',
                          'optional',
                          'conditional',
                          'verification',
                        ] as Category[]
                      ).map((c) => (
                        <SelectItem key={c} value={c}>
                          {CATEGORY_LABEL[c]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </Field>
            ) : (
              <Field
                label="When it applies"
                hint="A restriction overrides any suggestion for the same item."
              >
                {({ id }) => (
                  <Select value={effect} onValueChange={(v) => setEffect(v as 'block' | 'warn')}>
                    <SelectTrigger id={id} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="warn">Show a warning</SelectItem>
                      <SelectItem value="block">Do not allow the item</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              </Field>
            )}
            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold">
                {kind === 'restriction' ? 'The restriction applies when' : 'Suggest it when'}
              </p>
              <ConditionBuilder value={when} fields={draft.fields} onChange={setWhen} />
            </div>
            <Field label="If the answer is not known" hint={ON_UNKNOWN[onUnknown].help}>
              {({ id }) => (
                <Select value={onUnknown} onValueChange={(v) => setOnUnknown(v as OnUnknown)}>
                  <SelectTrigger id={id} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(ON_UNKNOWN) as OnUnknown[]).map((k) => (
                      <SelectItem key={k} value={k}>
                        {ON_UNKNOWN[k].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field
              label="Reason shown to the customer"
              hint="Plain words. You can use {trip.climate} to show a known value."
            >
              {({ id }) => (
                <Textarea
                  id={id}
                  required
                  rows={2}
                  maxLength={300}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              )}
            </Field>
            {kind === 'recommend' && (
              <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
                <p className="text-sm font-semibold">How many (optional)</p>
                <div className="grid grid-cols-4 gap-2">
                  <Field label="Base">
                    {({ id }) => (
                      <Input
                        id={id}
                        inputMode="numeric"
                        value={base}
                        onChange={(e) => setBase(e.target.value)}
                      />
                    )}
                  </Field>
                  <Field label="Per day">
                    {({ id }) => (
                      <Input
                        id={id}
                        inputMode="decimal"
                        value={perDay}
                        onChange={(e) => setPerDay(e.target.value)}
                      />
                    )}
                  </Field>
                  <Field label="At least">
                    {({ id }) => (
                      <Input
                        id={id}
                        inputMode="numeric"
                        value={min}
                        onChange={(e) => setMin(e.target.value)}
                      />
                    )}
                  </Field>
                  <Field label="At most">
                    {({ id }) => (
                      <Input
                        id={id}
                        inputMode="numeric"
                        value={max}
                        onChange={(e) => setMax(e.target.value)}
                      />
                    )}
                  </Field>
                </div>
                <p className="text-xs text-muted-foreground">
                  With a per-day amount and an unknown stay length, the customer sees “about N per
                  day”, never an invented number.
                </p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Group" hint="Rules in different groups never block each other.">
                {({ id }) => (
                  <Input
                    id={id}
                    value={group}
                    maxLength={60}
                    onChange={(e) => setGroup(e.target.value)}
                  />
                )}
              </Field>
              <Field label="Relevance (0 to 1)" hint="Reported only. Never changes the group.">
                {({ id }) => (
                  <Input
                    id={id}
                    inputMode="decimal"
                    value={weight}
                    onChange={(e) => setWeight(e.target.value)}
                  />
                )}
              </Field>
            </div>
            <div className="flex flex-col gap-3 rounded-lg border border-border p-3">
              <label className="flex items-center justify-between gap-3 text-sm font-semibold">
                This rule comes from a legal or safety source
                <Switch checked={hasSource} onCheckedChange={setHasSource} />
              </label>
              {hasSource && (
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Source">
                    {({ id }) => (
                      <Input
                        id={id}
                        required
                        value={source}
                        onChange={(e) => setSource(e.target.value)}
                      />
                    )}
                  </Field>
                  <Field label="Country or authority">
                    {({ id }) => (
                      <Input
                        id={id}
                        required
                        value={jurisdiction}
                        onChange={(e) => setJurisdiction(e.target.value)}
                      />
                    )}
                  </Field>
                  <Field label="Checked on">
                    {({ id }) => (
                      <Input
                        id={id}
                        type="date"
                        required
                        value={verifiedOn}
                        onChange={(e) => setVerifiedOn(e.target.value)}
                      />
                    )}
                  </Field>
                  <Field label="Valid until" hint="After this date the item is flagged to check.">
                    {({ id }) => (
                      <Input
                        id={id}
                        type="date"
                        value={validUntil}
                        onChange={(e) => setValidUntil(e.target.value)}
                      />
                    )}
                  </Field>
                </div>
              )}
            </div>
          </div>
          <SheetFooter>
            {onDelete && (
              <Button
                type="button"
                variant="ghost"
                className="mr-auto text-destructive"
                onClick={() => (confirmDelete ? onDelete() : setConfirmDelete(true))}
              >
                <Trash2 /> {confirmDelete ? 'Click again to delete' : 'Delete'}
              </Button>
            )}
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="gradient" disabled={!itemKey || !reason.trim()}>
              {rule ? 'Apply changes' : 'Add rule'}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
