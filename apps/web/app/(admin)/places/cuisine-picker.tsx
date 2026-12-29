'use client';

import { CUISINE_GROUPS, type CuisineDto } from '@izhinga/contracts';
import { Check, ChevronDown, LoaderCircle, Plus, Search, X } from 'lucide-react';
import { Popover as PopoverPrimitive } from 'radix-ui';
import { useId, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch, ClientApiError } from '@/lib/client';
import { cn } from '@/lib/utils';

/**
 * Pick several cuisines for a cafe from the shared list. Type to filter, tick as many as you need,
 * and use "Add another" at the bottom for one the list does not have: it joins the list for
 * everyone and is selected for this cafe.
 */
export function CuisinePicker({
  id,
  value,
  options,
  onChange,
  onAdded,
  invalid,
  describedBy,
}: {
  id?: string;
  value: string[];
  options: CuisineDto[];
  onChange: (codes: string[]) => void;
  onAdded: (cuisine: CuisineDto) => void;
  invalid?: boolean;
  describedBy?: string | undefined;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newGroup, setNewGroup] = useState<CuisineDto['group']>('Other');
  const [busy, setBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const byCode = useMemo(() => new Map(options.map((o) => [o.code, o])), [options]);
  const selected = value.map((c) => byCode.get(c)).filter((c): c is CuisineDto => Boolean(c));
  const q = query.trim().toLowerCase();
  const groups = useMemo(() => {
    const hits = q ? options.filter((o) => o.name.toLowerCase().includes(q)) : options;
    return [...CUISINE_GROUPS]
      .map((g) => ({ group: g, items: hits.filter((o) => o.group === g) }))
      .filter((g) => g.items.length > 0);
  }, [options, q]);

  function toggle(code: string) {
    onChange(value.includes(code) ? value.filter((c) => c !== code) : [...value, code]);
  }

  async function add() {
    setBusy(true);
    setAddError(null);
    try {
      const res = await apiFetch<{ cuisine: CuisineDto; created: boolean }>(
        '/api/v1/admin/cuisines',
        { method: 'POST', body: JSON.stringify({ name: newName, group: newGroup }) },
      );
      onAdded(res.cuisine);
      if (!value.includes(res.cuisine.code)) onChange([...value, res.cuisine.code]);
      toast.success(
        res.created
          ? `Added ${res.cuisine.name} to the list. It is selected.`
          : `${res.cuisine.name} is already in the list. It is selected.`,
      );
      setAdding(false);
      setNewName('');
    } catch (e) {
      setAddError(
        e instanceof ClientApiError
          ? (e.fieldErrors.name ?? e.message)
          : 'Could not add it. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <PopoverPrimitive.Root
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o) {
            setQuery('');
            setAdding(false);
            setAddError(null);
          }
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
            {selected.length === 0 ? 'Choose cuisines' : `${selected.length} selected`}
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </PopoverPrimitive.Trigger>
        <PopoverPrimitive.Portal>
          <PopoverPrimitive.Content
            align="start"
            sideOffset={6}
            className="z-[60] w-[var(--radix-popover-trigger-width)] min-w-72 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg shadow-primary-dark/10 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
          >
            {adding ? (
              <form
                className="flex flex-col gap-3 p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  // The panel is drawn outside the page but React still passes events up to the
                  // café form around it: without this, adding a cuisine would also save the café.
                  e.stopPropagation();
                  if (newName.trim().length >= 2 && !busy) void add();
                }}
              >
                <p className="text-sm font-medium">Add another cuisine</p>
                <Input
                  autoFocus
                  aria-label="Cuisine name"
                  placeholder="For example, Sri Lankan"
                  maxLength={60}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
                <div role="group" aria-label="Group" className="flex flex-wrap gap-2">
                  {CUISINE_GROUPS.map((g) => (
                    <button
                      key={g}
                      type="button"
                      aria-pressed={newGroup === g}
                      onClick={() => setNewGroup(g)}
                      className={cn(
                        'rounded-full border px-3 py-1 text-xs',
                        newGroup === g
                          ? 'border-primary bg-primary/10 font-medium text-primary'
                          : 'hover:bg-secondary',
                      )}
                    >
                      {g}
                    </button>
                  ))}
                </div>
                {addError && (
                  <p role="alert" className="text-xs font-semibold text-destructive">
                    {addError}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setAdding(false)}
                  >
                    Back
                  </Button>
                  <Button type="submit" size="sm" disabled={busy || newName.trim().length < 2}>
                    {busy && <LoaderCircle className="animate-spin" />} Add and select
                  </Button>
                </div>
              </form>
            ) : (
              <>
                <div className="flex items-center gap-2 border-b border-border px-3">
                  <Search className="size-4 shrink-0 text-muted-foreground" />
                  <input
                    autoFocus
                    value={query}
                    placeholder="Search cuisines"
                    aria-label="Search cuisines"
                    aria-controls={listId}
                    onChange={(e) => setQuery(e.target.value)}
                    className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                  />
                </div>
                <ul
                  id={listId}
                  role="listbox"
                  aria-multiselectable="true"
                  className="max-h-64 overflow-y-auto p-1"
                >
                  {groups.length === 0 && (
                    <li className="px-3 py-5 text-center text-sm text-muted-foreground">
                      Nothing matches. Add it below.
                    </li>
                  )}
                  {groups.map((g) => (
                    <li key={g.group} role="presentation">
                      <p className="px-3 pb-1 pt-2 text-xs font-semibold text-muted-foreground">
                        {g.group}
                      </p>
                      <ul role="presentation">
                        {g.items.map((o) => {
                          const on = value.includes(o.code);
                          return (
                            <li
                              key={o.code}
                              role="option"
                              aria-selected={on}
                              tabIndex={0}
                              onClick={() => toggle(o.code)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  toggle(o.code);
                                }
                              }}
                              className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm outline-none hover:bg-secondary focus-visible:bg-secondary"
                            >
                              <span
                                className={cn(
                                  'grid size-4 place-items-center rounded border',
                                  on ? 'border-primary bg-primary text-white' : 'border-input',
                                )}
                              >
                                {on && <Check className="size-3" />}
                              </span>
                              <span className="flex-1 truncate">{o.name}</span>
                              {o.custom && (
                                <span className="text-xs text-muted-foreground">Added by team</span>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </li>
                  ))}
                </ul>
                <div className="border-t border-border p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setNewName(query.trim());
                      setAdding(true);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-primary hover:bg-secondary"
                  >
                    <Plus className="size-4" /> Add another cuisine
                  </button>
                </div>
              </>
            )}
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>
      {selected.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Selected cuisines">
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
