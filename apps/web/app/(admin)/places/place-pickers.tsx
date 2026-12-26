'use client';

import type { PlaceKind, PlaceStatus } from '@izhinga/contracts';
import { useRef } from 'react';
import { KIND_LABEL, STATUS_LABEL } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { KIND_ICON, KIND_TINT } from './place-meta';

/** Moves the choice with the arrow keys, as a radio group does. */
function arrowKeys<T extends string>(options: readonly T[], value: T, set: (v: T) => void) {
  return (e: React.KeyboardEvent) => {
    const step =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0;
    if (!step) return;
    e.preventDefault();
    const next = options[(options.indexOf(value) + step + options.length) % options.length];
    if (next) set(next);
  };
}

/** The type of place, as large tiles. The icon colours match the place cards. */
export function KindPicker({
  value,
  kinds,
  onChange,
}: {
  value: PlaceKind;
  kinds: readonly PlaceKind[];
  onChange: (kind: PlaceKind) => void;
}) {
  const group = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label="Type"
      onKeyDown={arrowKeys(kinds, value, (k) => {
        onChange(k);
        requestAnimationFrame(() =>
          group.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus(),
        );
      })}
      className="grid grid-cols-2 gap-2 sm:grid-cols-4"
    >
      {kinds.map((k) => {
        const Icon = KIND_ICON[k];
        const on = k === value;
        return (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(k)}
            className={cn(
              'group flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border bg-card px-2.5 py-1.5 text-left text-[13px] font-semibold outline-none transition-all focus-visible:ring-[3px] focus-visible:ring-ring/40',
              on
                ? 'border-primary bg-secondary/60 shadow-sm ring-1 ring-primary'
                : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground',
            )}
          >
            <span
              className={cn(
                'grid size-7 shrink-0 place-items-center rounded-md bg-gradient-to-br',
                KIND_TINT[k],
              )}
            >
              <Icon className="size-4" strokeWidth={1.75} />
            </span>
            <span className={cn('leading-tight', on && 'text-foreground')}>{KIND_LABEL[k]}</span>
          </button>
        );
      })}
    </div>
  );
}

const DOT: Record<PlaceStatus, string> = {
  draft: 'bg-warning',
  published: 'bg-success',
  archived: 'bg-muted-foreground',
};

const MEANING: Record<PlaceStatus, string> = {
  draft: 'Kept private while you check it. Travellers do not see it.',
  published: 'Shown to travellers in the app.',
  archived: 'Kept on record, but no longer shown to travellers.',
};

/** Draft, Published or Archived as one segmented control, with what the choice means. */
export function StatusPicker({
  value,
  statuses,
  onChange,
}: {
  value: PlaceStatus;
  statuses: readonly PlaceStatus[];
  onChange: (status: PlaceStatus) => void;
}) {
  const group = useRef<HTMLDivElement>(null);
  return (
    <div className="flex flex-col gap-2">
      <div
        ref={group}
        role="radiogroup"
        aria-label="Status"
        onKeyDown={arrowKeys(statuses, value, (s) => {
          onChange(s);
          requestAnimationFrame(() =>
            group.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus(),
          );
        })}
        className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-secondary/60 p-1"
      >
        {statuses.map((s) => {
          const on = s === value;
          return (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              onClick={() => onChange(s)}
              className={cn(
                'inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg text-sm font-semibold outline-none transition-all focus-visible:ring-[3px] focus-visible:ring-ring/40',
                on
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <span aria-hidden className={cn('size-2 rounded-full', DOT[s])} />
              {STATUS_LABEL[s]}
            </button>
          );
        })}
      </div>
      <p aria-live="polite" className="text-xs text-muted-foreground">
        {MEANING[value]}
      </p>
    </div>
  );
}
