'use client';

import { Check, ChevronDown, Search } from 'lucide-react';
import { Popover as PopoverPrimitive } from 'radix-ui';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

function Tag({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex h-6 min-w-10 shrink-0 items-center justify-center rounded-md bg-primary-dark px-1.5 text-xs font-bold tabular-nums tracking-wider text-white">
      {children}
    </span>
  );
}

/** Exact code first, then names that start with the text, then the rest. */
function rank(o: ComboOption, q: string): number {
  if ((o.badge ?? '').toLowerCase() === q) return 3;
  if ((o.badge ?? '').toLowerCase().startsWith(q) || o.label.toLowerCase().startsWith(q)) return 2;
  return 0;
}

export interface ComboOption {
  value: string;
  label: string;
  /** Small muted text at the right of the row, such as a country code. */
  hint?: string;
  /** A short code shown as a tag before the name, such as an airport code. */
  badge?: string;
  /** A second, muted line under the name. */
  description?: string;
}

/**
 * A searchable single choice for long lists. It looks like the Select, opens a panel with a search
 * box, and works from the keyboard: type to filter, arrows to move, Enter to choose, Escape to close.
 */
export function Combobox({
  id,
  value,
  options,
  onChange,
  placeholder = 'Choose',
  searchPlaceholder = 'Search',
  emptyText = 'Nothing matches',
  clearLabel,
  invalid,
  describedBy,
  disabled,
}: {
  id?: string;
  value: string;
  options: ComboOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  /** When set, the list starts with this entry, which clears the choice. */
  clearLabel?: string;
  invalid?: boolean;
  describedBy?: string | undefined;
  disabled?: boolean;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hits = q
      ? options.filter(
          (o) =>
            o.label.toLowerCase().includes(q) ||
            (o.description ?? '').toLowerCase().includes(q) ||
            (o.badge ?? '').toLowerCase().startsWith(q) ||
            (o.hint ?? '').toLowerCase() === q,
        )
      : options;
    // Names that start with what was typed come first.
    const sorted = q ? [...hits].sort((a, b) => rank(b, q) - rank(a, q)) : hits;
    return clearLabel && !q ? [{ value: '', label: clearLabel }, ...sorted] : sorted;
  }, [options, query, clearLabel]);

  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  function choose(v: string) {
    onChange(v);
    setOpen(false);
  }

  return (
    <PopoverPrimitive.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setQuery('');
          const at = options.findIndex((x) => x.value === value);
          setActive(Math.max(at + (clearLabel ? 1 : 0), 0));
        }
      }}
    >
      <PopoverPrimitive.Trigger
        id={id}
        type="button"
        disabled={disabled}
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className="flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground shadow-xs outline-none transition-[color,box-shadow,border-color] focus-visible:border-primary-light focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-destructive"
      >
        <span className="flex min-w-0 items-center gap-2">
          {selected?.badge && <Tag>{selected.badge}</Tag>}
          <span className={cn('truncate', !selected && 'text-muted-foreground')}>
            {selected?.label ?? placeholder}
          </span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={6}
          className="z-[60] w-[var(--radix-popover-trigger-width)] min-w-64 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg shadow-primary-dark/10 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95"
        >
          <div className="flex items-center gap-2 border-b border-border px-3">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              autoFocus
              value={query}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              aria-controls={listId}
              aria-activedescendant={rows[active] ? `${listId}-${active}` : undefined}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  const step = e.key === 'ArrowDown' ? 1 : -1;
                  setActive((a) => Math.min(Math.max(a + step, 0), Math.max(rows.length - 1, 0)));
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  const row = rows[active];
                  if (row) choose(row.value);
                }
              }}
              className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>
          <ul ref={list} id={listId} role="listbox" className="max-h-64 overflow-y-auto p-1">
            {rows.length === 0 && (
              <li className="px-3 py-6 text-center text-sm text-muted-foreground">{emptyText}</li>
            )}
            {rows.map((o, i) => (
              <li
                key={o.value || '__clear'}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={o.value === value}
                data-active={i === active}
                onMouseMove={() => setActive(i)}
                onClick={() => choose(o.value)}
                className={cn(
                  'flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm',
                  i === active && 'bg-secondary text-secondary-foreground',
                  !o.value && 'text-muted-foreground',
                )}
              >
                {o.badge && <Tag>{o.badge}</Tag>}
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{o.label}</span>
                  {o.description && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {o.description}
                    </span>
                  )}
                </span>
                {o.hint && (
                  <span className="text-xs tabular-nums text-muted-foreground">{o.hint}</span>
                )}
                {o.value === value && o.value !== '' && <Check className="size-4 text-primary" />}
              </li>
            ))}
          </ul>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
