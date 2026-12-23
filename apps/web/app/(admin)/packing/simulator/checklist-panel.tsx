'use client';

import type {
  Category,
  Checklist,
  ChecklistItem,
  RankedQuestion,
  UserState,
} from '@izhinga/packing-engine';
import { Ban, Check, ChevronDown, CircleHelp, Plus, ShieldAlert, Undo2, X } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { sourceLabel } from './labels';

const RESULT_WORDS: Record<string, string> = {
  TRUE: 'Matched',
  FALSE: 'Did not match',
  UNKNOWN: 'Could not tell: some details are missing',
};
const STATUS_WORDS: Record<string, string> = {
  confirmed: 'confirmed',
  user_provided: 'entered',
  derived: 'worked out',
  inferred: 'guessed',
  defaulted: 'assumed',
  stale: 'out of date',
  unknown: 'unknown',
};

const SECTIONS: Array<{ key: Category; title: string; hint: string }> = [
  { key: 'essential', title: 'Essential', hint: 'Pack these first. They count toward progress.' },
  { key: 'recommended', title: 'Recommended', hint: 'Suited to this trip. Counted in progress.' },
  { key: 'optional', title: 'Nice to have', hint: 'Counted in progress.' },
  {
    key: 'conditional',
    title: 'Suggestions',
    hint: 'Not counted until added. More trip details would settle these.',
  },
  {
    key: 'verification',
    title: 'Check before you go',
    hint: 'Cannot be confirmed from what we know. Not counted.',
  },
];

const ALLOWANCE_TEXT: Record<Checklist['baggage']['allowance'], string> = {
  not_checked: 'No baggage allowance known, so no limit check.',
  within: 'Within the checked baggage allowance.',
  may_exceed: 'Might exceed the checked baggage allowance.',
  over: 'Over the checked baggage allowance.',
  unknown_weight: 'Some checked items have no weight estimate, so the limit cannot be confirmed.',
};

function quantityText(item: ChecklistItem): string {
  const q = item.quantity;
  if (q.kind === 'exact') return `× ${item.user.quantityOverride ?? q.value}`;
  const per = `${q.perDay} per day`;
  return q.base > 0 ? `${q.base} + ${per}` : `about ${per}`;
}

function Tick({
  checked,
  label,
  onClick,
}: {
  checked: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={onClick}
      className={cn(
        'grid size-6 shrink-0 place-items-center rounded-md border transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:outline-none',
        checked
          ? 'border-success bg-success text-white'
          : 'border-input bg-card text-transparent hover:border-primary',
      )}
    >
      <Check className="size-3.5" strokeWidth={3} />
    </button>
  );
}

function ItemRow({
  item,
  nameOf,
  labelOf,
  onUser,
  onDeleteCustom,
}: {
  item: ChecklistItem;
  nameOf: (travellerId: string) => string;
  labelOf: (key: string) => string;
  onUser: (id: string, patch: Partial<UserState>) => void;
  onDeleteCustom: (id: string) => void;
}) {
  const u = item.user;
  const suggestion = item.category === 'conditional' && !u.accepted && u.state !== 'packed';
  const checkable = !suggestion && item.category !== 'verification';
  const dim = u.removed || u.state === 'not_required' || item.stale;
  return (
    <li
      className={cn('flex gap-3 border-b border-border py-3 last:border-b-0', dim && 'opacity-60')}
    >
      {checkable ? (
        <Tick
          checked={u.state === 'packed'}
          label={`Packed: ${item.label}`}
          onClick={() => onUser(item.id, { state: u.state === 'packed' ? 'pending' : 'packed' })}
        />
      ) : (
        <span className="size-6 shrink-0" aria-hidden />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={cn('text-sm font-semibold', u.state === 'packed' && 'line-through')}>
            {item.label}
          </span>
          <span className="text-xs font-semibold text-muted-foreground">{quantityText(item)}</span>
          {item.travellerId && <Badge variant="outline">{nameOf(item.travellerId)}</Badge>}
          {item.scope === 'group' && item.origin === 'generated' && (
            <Badge variant="muted">Shared</Badge>
          )}
          {item.origin === 'custom' && <Badge variant="secondary">Added by you</Badge>}
          {item.stale && <Badge variant="warning">No longer suggested</Badge>}
          {u.removed && <Badge variant="muted">Removed</Badge>}
          {u.state === 'not_required' && <Badge variant="muted">Not needed</Badge>}
        </div>
        {item.reasons.map((r) => (
          <p key={r} className="text-xs leading-relaxed text-muted-foreground">
            {r}
          </p>
        ))}
        {item.warnings.map((w) => (
          <p
            key={w}
            className="flex items-start gap-1.5 text-xs font-medium text-warning-foreground"
          >
            <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {w}
          </p>
        ))}
        {item.evidence.length > 0 && (
          <details className="group text-xs text-muted-foreground">
            <summary className="flex w-fit cursor-pointer list-none items-center gap-1 font-semibold text-primary">
              Why this?
              <ChevronDown className="size-3 transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-2 flex flex-col gap-2 rounded-lg bg-muted/60 p-3">
              {item.evidence.map((e) => (
                <div key={e.ruleKey}>
                  <p className="font-semibold text-foreground">
                    {RESULT_WORDS[e.result] ?? e.result}
                  </p>
                  {e.fields.length === 0 ? (
                    <p>Needs no trip details.</p>
                  ) : (
                    <ul>
                      {e.fields.map((f) => (
                        <li key={f.field}>
                          <span className="font-medium text-foreground">{labelOf(f.field)}</span>:{' '}
                          {f.known
                            ? `known (${STATUS_WORDS[f.status] ?? f.status}, ${sourceLabel(f.source)})`
                            : 'not known'}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
              <p>
                Relevance {item.metrics.relevance} · Evidence coverage{' '}
                {Math.round(item.metrics.evidenceCoverage * 100)}% · Evidence quality{' '}
                {Math.round(item.metrics.evidenceQuality * 100)}%
              </p>
            </div>
          </details>
        )}
      </div>
      <div className="flex shrink-0 items-start gap-1">
        {suggestion && (
          <Button size="sm" variant="outline" onClick={() => onUser(item.id, { accepted: true })}>
            <Plus /> Add
          </Button>
        )}
        {checkable && !u.removed && (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={
              u.state === 'not_required'
                ? `Needed after all: ${item.label}`
                : `Not needed: ${item.label}`
            }
            title={u.state === 'not_required' ? 'Needed after all' : 'Not needed'}
            onClick={() =>
              onUser(item.id, { state: u.state === 'not_required' ? 'pending' : 'not_required' })
            }
          >
            {u.state === 'not_required' ? <Undo2 /> : <Ban />}
          </Button>
        )}
        {item.origin === 'custom' ? (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={`Delete ${item.label}`}
            onClick={() => onDeleteCustom(item.id)}
          >
            <X />
          </Button>
        ) : (
          item.category !== 'verification' && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={u.removed ? `Restore ${item.label}` : `Remove ${item.label}`}
              title={u.removed ? 'Restore' : 'Remove from my list'}
              onClick={() => onUser(item.id, { removed: !u.removed })}
            >
              {u.removed ? <Undo2 /> : <X />}
            </Button>
          )
        )}
      </div>
    </li>
  );
}

export function ChecklistPanel({
  checklist,
  questions,
  nameOf,
  labelOf,
  onUser,
  onDeleteCustom,
  onSkipQuestion,
}: {
  checklist: Checklist;
  questions: RankedQuestion[];
  nameOf: (travellerId: string) => string;
  labelOf: (key: string) => string;
  onUser: (id: string, patch: Partial<UserState>) => void;
  onDeleteCustom: (id: string) => void;
  onSkipQuestion: (key: string) => void;
}) {
  const { progress, baggage, diagnostics } = checklist;
  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-3xl font-extrabold tracking-tight">
                {progress.packed}
                <span className="text-lg font-bold text-muted-foreground">
                  {' '}
                  of {progress.total} packed
                </span>
              </p>
              <p className="text-xs text-muted-foreground">
                {progress.percent === null ? 'Nothing to pack yet.' : `${progress.percent}% done`}
              </p>
            </div>
            <div className="text-right text-sm">
              <p className="font-semibold">
                {baggage.weightKg
                  ? `${baggage.weightKg.min}–${baggage.weightKg.max} kg estimated`
                  : 'No weight estimate'}
                {baggage.incomplete && baggage.weightKg ? ' (some items not weighed)' : ''}
              </p>
              <p className="text-xs text-muted-foreground">
                {ALLOWANCE_TEXT[baggage.allowance]}
                {baggage.allowanceKg ? ` Allowance: ${baggage.allowanceKg} kg.` : ''}
              </p>
            </div>
          </div>
          <div
            role="progressbar"
            aria-label="Packed so far"
            aria-valuenow={progress.percent ?? 0}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-2 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full bg-brand-gradient transition-[width]"
              style={{ width: `${progress.percent ?? 0}%` }}
            />
          </div>
        </CardContent>
      </Card>

      {checklist.blocked.map((b) => (
        <Alert key={`${b.itemKey}-${b.ruleKey}`} variant="destructive">
          <Ban />
          <div>
            <p className="font-semibold">{b.itemKey} is not allowed on this journey</p>
            <p>{b.reason}</p>
          </div>
        </Alert>
      ))}

      {SECTIONS.map((section) => {
        const rows = checklist.items.filter((i) => i.category === section.key);
        if (rows.length === 0) return null;
        return (
          <Card key={section.key}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                {section.title} <Badge variant="muted">{rows.length}</Badge>
              </CardTitle>
              <CardDescription>{section.hint}</CardDescription>
            </CardHeader>
            <CardContent>
              <ul>
                {rows.map((item) => (
                  <ItemRow
                    key={item.id}
                    item={item}
                    nameOf={nameOf}
                    labelOf={labelOf}
                    onUser={onUser}
                    onDeleteCustom={onDeleteCustom}
                  />
                ))}
              </ul>
            </CardContent>
          </Card>
        );
      })}

      {questions.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CircleHelp className="size-5 text-primary" /> Help us tailor this list
            </CardTitle>
            <CardDescription>
              Optional. Answer in Trip details; skipping is fine and never blocks the list.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-2">
              {questions.map((q) => (
                <li key={q.key} className="flex items-center justify-between gap-3 text-sm">
                  <span>
                    {q.text}{' '}
                    <span className="text-xs text-muted-foreground">
                      (would settle {q.settles} {q.settles === 1 ? 'item' : 'items'})
                    </span>
                  </span>
                  <Button size="sm" variant="ghost" onClick={() => onSkipQuestion(q.key)}>
                    Skip
                  </Button>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>What the engine knew</CardTitle>
          <CardDescription>Useful when checking why a list looks the way it does.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <Row labelOf={labelOf} label="Known" values={checklist.knownFields} empty="Nothing yet" />
          <Row
            labelOf={labelOf}
            label="Not known"
            values={checklist.unknownFields}
            empty="Everything is known"
          />
          <Row
            labelOf={labelOf}
            label="Active features"
            values={checklist.activeCapabilities}
            empty="None yet"
          />
          <Row
            labelOf={labelOf}
            label="Waiting for details"
            values={checklist.inactiveCapabilities}
            empty="None"
          />
          <Row
            labelOf={labelOf}
            label="Conflicting sources"
            values={diagnostics.conflictedFields}
            empty="None"
          />
          <Row
            labelOf={labelOf}
            label="Filled by assumption or derivation"
            values={diagnostics.fallbacksUsed}
            empty="None"
          />
          <Row
            labelOf={labelOf}
            label="Rules that failed"
            values={diagnostics.failedRules}
            empty="None"
          />
          <p className="text-xs text-muted-foreground">
            Rules checked this time: {diagnostics.rulesEvaluated}. Reused from last time:{' '}
            {diagnostics.rulesReused}.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

function Row({
  label,
  values,
  empty,
  labelOf,
}: {
  label: string;
  values: string[];
  empty: string;
  labelOf: (key: string) => string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {values.length === 0 ? (
          <span className="text-xs text-muted-foreground">{empty}</span>
        ) : (
          values.map((v) => (
            <Badge key={v} variant="outline">
              {labelOf(v)}
            </Badge>
          ))
        )}
      </div>
    </div>
  );
}
