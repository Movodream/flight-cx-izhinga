'use client';

import { SHOP_CATEGORIES } from '@izhinga/contracts';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { Popover as PopoverPrimitive } from 'radix-ui';
import { useId, useMemo, useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * Pick the categories a shop sells from the shared list. Choosing "Others" is the one way to use
 * words that are not on the list: the form then shows a box to type it in.
 */
export function ShopCategoryPicker({
  id,
  value,
  onChange,
  invalid,
  describedBy,
}: {
  id?: string;
  value: string[];
  onChange: (codes: string[]) => void;
  invalid?: boolean;
  describedBy?: string | undefined;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const rows = useMemo(
    () =>
      q
        ? SHOP_CATEGORIES.filter(
            (c) => c.name.toLowerCase().includes(q) || c.products.toLowerCase().includes(q),
          )
        : SHOP_CATEGORIES,
    [q],
  );
  const selected = value
    .map((c) => SHOP_CATEGORIES.find((x) => x.code === c))
    .filter((c): c is (typeof SHOP_CATEGORIES)[number] => Boolean(c));
  const toggle = (code: string) =>
    onChange(value.includes(code) ? value.filter((c) => c !== code) : [...value, code]);

  return (
    <div className="flex flex-col gap-2">
      <PopoverPrimitive.Root
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o) setQuery('');
        }}
      >
        <PopoverPrimitive.Trigger
          id={id}
          type="button"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className="flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-input bg-card px-3 py-2 text-sm shadow-xs outline-none transition-[color,box-shadow,border-color] focus-visible:border-primary-light focus-visible:ring-[3px] focus-visible:ring-ring/25 aria-invalid:border-destructive"
        >
          <span className={cn('truncate', selected.length === 0 && 'text-muted-foreground')}>
            {selected.length === 0 ? 'Choose categories' : `${selected.length} selected`}
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </PopoverPrimitive.Trigger>
        <PopoverPrimitive.Portal>
          <PopoverPrimitive.Content
            align="start"
            sideOffset={6}
            className="z-[60] w-[var(--radix-popover-trigger-width)] min-w-72 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg shadow-primary-dark/10 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
          >
            <div className="flex items-center gap-2 border-b border-border px-3">
              <Search className="size-4 shrink-0 text-muted-foreground" />
              <input
                autoFocus
                value={query}
                placeholder="Search categories"
                aria-label="Search categories"
                aria-controls={listId}
                onChange={(e) => setQuery(e.target.value)}
                className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>
            <ul
              id={listId}
              role="listbox"
              aria-multiselectable="true"
              className="max-h-72 overflow-y-auto p-1"
            >
              {rows.length === 0 && (
                <li className="px-3 py-5 text-center text-sm text-muted-foreground">
                  Nothing matches. Choose Others and type it.
                </li>
              )}
              {rows.map((c) => {
                const on = value.includes(c.code);
                return (
                  <li
                    key={c.code}
                    role="option"
                    aria-selected={on}
                    tabIndex={0}
                    onClick={() => toggle(c.code)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggle(c.code);
                      }
                    }}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm outline-none hover:bg-secondary focus-visible:bg-secondary"
                  >
                    <span
                      className={cn(
                        'grid size-4 shrink-0 place-items-center rounded border',
                        on ? 'border-primary bg-primary text-white' : 'border-input',
                      )}
                    >
                      {on && <Check className="size-3" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{c.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {c.products}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>
      {selected.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Selected categories">
          {selected.map((c) => (
            <li
              key={c.code}
              className="inline-flex items-center gap-1 rounded-full bg-primary/10 py-0.5 pl-2.5 pr-1 text-xs font-medium text-primary"
            >
              {c.name}
              <button
                type="button"
                aria-label={`Remove ${c.name}`}
                onClick={() => toggle(c.code)}
                className="grid size-4 cursor-pointer place-items-center rounded-full hover:bg-primary/20"
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
