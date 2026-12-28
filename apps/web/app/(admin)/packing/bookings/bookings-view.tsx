'use client';

import type { BagKind, Category, Checklist, ChecklistItem } from '@izhinga/packing-engine';
import {
  ArrowLeft,
  Backpack,
  Briefcase,
  ChevronDown,
  Luggage,
  Plane,
  RefreshCw,
  Shirt,
  Smartphone,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch, ClientApiError } from '@/lib/client';
import { cn } from '@/lib/utils';

interface Row {
  bookingId: string;
  tripKind: 'domestic' | 'international';
  consent: boolean | null;
  travellers: number;
  legs: Array<{ journeyLeg: string; route: string; travelDate?: string; airlineCode: string }>;
  updatedAt: string;
}
interface Result {
  izhinga_booking_id: string;
  facts: Record<string, unknown>;
  travellers: string[];
  destination_airport: string;
  rulesPublished: boolean;
  bundleVersion: number;
  checklist: Omit<Checklist, 'ruleStates'>;
  geo: { trail: string[] };
  app_response: unknown;
}

const msg = (e: unknown) =>
  e instanceof ClientApiError ? e.message : 'Something went wrong. Try again.';

const day = (iso: unknown, withYear = true) =>
  typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(iso)
    ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-IN', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        ...(withYear ? { year: 'numeric' } : {}),
        timeZone: 'UTC',
      })
    : null;

const CATEGORIES: Array<{ key: Category; title: string; hint: string; dot: string }> = [
  { key: 'essential', title: 'Essential', hint: 'Pack these first.', dot: 'bg-primary' },
  { key: 'recommended', title: 'Recommended', hint: 'Suited to this trip.', dot: 'bg-success' },
  { key: 'optional', title: 'Nice to have', hint: '', dot: 'bg-muted-foreground/60' },
  {
    key: 'conditional',
    title: 'Suggestions',
    hint: 'More trip details would settle these.',
    dot: 'bg-warning',
  },
  {
    key: 'verification',
    title: 'Check before you go',
    hint: 'Cannot be confirmed from the booking.',
    dot: 'bg-destructive',
  },
];

const BAGS: Array<{ key: BagKind; title: string; hint: string; Icon: LucideIcon }> = [
  { key: 'cabin', title: 'Cabin bag', hint: 'Stays with you on the flight.', Icon: Backpack },
  { key: 'checked', title: 'Checked bag', hint: 'Goes in the hold.', Icon: Luggage },
  { key: 'either', title: 'Either bag', hint: 'Cabin or checked.', Icon: Briefcase },
  { key: 'worn', title: 'Wear it', hint: 'Better worn than packed.', Icon: Shirt },
  { key: 'digital', title: 'On your phone', hint: 'Nothing to carry.', Icon: Smartphone },
];
const BAG_ICON = Object.fromEntries(BAGS.map((b) => [b.key, b.Icon])) as Record<
  BagKind,
  LucideIcon
>;
const BAG_NAME = Object.fromEntries(BAGS.map((b) => [b.key, b.title])) as Record<BagKind, string>;

const BAND: Record<string, string> = { adult: 'Adult', child: 'Child', infant: 'Infant' };

const quantity = (q: ChecklistItem['quantity']) =>
  q.kind === 'exact'
    ? `× ${q.value}`
    : q.base > 0
      ? `${q.base} + ${q.perDay}/day`
      : `~${q.perDay}/day`;

function Tile({ item, who, meta }: { item: ChecklistItem; who: string | null; meta: string }) {
  const Icon = BAG_ICON[item.bag];
  return (
    <li className="flex gap-3 rounded-xl border bg-card p-3 transition-colors hover:border-primary/40">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
        <Icon className="size-[18px]" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="leading-snug font-semibold">{item.label}</p>
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-foreground/80 tabular-nums">
            {quantity(item.quantity)}
          </span>
        </div>
        {item.reasons[0] && (
          <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{item.reasons[0]}</p>
        )}
        {item.warnings.map((w) => (
          <p key={w} className="mt-1 flex items-start gap-1 text-xs text-warning-foreground">
            <TriangleAlert className="mt-px size-3 shrink-0" /> {w}
          </p>
        ))}
        <p className="mt-1.5 text-xs text-muted-foreground/80">
          {[who, meta].filter(Boolean).join('  ·  ')}
        </p>
      </div>
    </li>
  );
}

function Detail({ id, onBack }: { id: string; onBack: () => void }) {
  const [d, setD] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [by, setBy] = useState<'category' | 'bag'>('category');
  useEffect(() => {
    apiFetch<Result>(`/api/v1/admin/packing/bookings/${encodeURIComponent(id)}`).then(setD, (e) =>
      setError(msg(e)),
    );
  }, [id]);

  const back = (
    <Button variant="ghost" className="w-fit" onClick={onBack}>
      <ArrowLeft /> All bookings
    </Button>
  );
  if (error)
    return (
      <div className="flex flex-col gap-3">
        {back}
        <Alert variant="destructive">
          <p>{error}</p>
        </Alert>
      </div>
    );
  if (!d) return <Skeleton className="h-64 w-full" />;

  const c = d.checklist;
  const count = (k: Category) => c.items.filter((i) => i.category === k).length;
  const from = String(d.facts.originAirport ?? '');
  const to = String(d.facts.destinationAirport ?? d.destination_airport);
  const leaves = day(d.facts.startDate);
  const returns = day(d.facts.endDate, false);
  const days = typeof d.facts.durationDays === 'number' ? d.facts.durationDays : null;
  const international = d.facts.international === true;
  const people = d.travellers.length;
  const mix = Object.entries(
    d.travellers.reduce<Record<string, number>>((a, b) => ({ ...a, [b]: (a[b] ?? 0) + 1 }), {}),
  )
    .map(([b, n]) => `${n} ${(BAND[b] ?? b).toLowerCase()}${n > 1 ? 's' : ''}`)
    .join(', ');
  const who = (tid?: string) => {
    if (!tid) return null;
    const i = Number(tid.replace('t', '')) - 1;
    const band = d.travellers[i];
    return band ? `${BAND[band] ?? band} ${i + 1}` : null;
  };

  const groups =
    by === 'category'
      ? CATEGORIES.map((s) => ({
          key: s.key,
          title: s.title,
          hint: s.hint,
          lead: <span className={cn('size-2.5 rounded-full', s.dot)} />,
          items: c.items.filter((i) => i.category === s.key),
          meta: (i: ChecklistItem) => BAG_NAME[i.bag],
        }))
      : BAGS.map((b) => ({
          key: b.key,
          title: b.title,
          hint: b.hint,
          lead: <b.Icon className="size-4 text-primary" />,
          items: c.items.filter((i) => i.bag === b.key),
          meta: (i: ChecklistItem) => CATEGORIES.find((s) => s.key === i.category)?.title ?? '',
        }));

  return (
    <div className="flex flex-col gap-4">
      {back}

      {!d.rulesPublished && (
        <Alert variant="warning">
          <p>
            No packing rules are published, so this list is empty. The app would get the same empty
            list. Publish rules under the Rules tab.
          </p>
        </Alert>
      )}

      <section className="relative overflow-hidden rounded-2xl border bg-gradient-to-br from-primary/[0.10] via-card to-card p-5 shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <div className="min-w-0">
            <p className="flex items-center gap-3 text-4xl font-extrabold tracking-tight">
              {from} <Plane className="size-6 text-primary" /> {to}
            </p>
            <p className="mt-1.5 text-[15px] text-muted-foreground">
              {[leaves, returns ? `back ${returns}` : null, days ? `${days} days` : null]
                .filter(Boolean)
                .join(', ') || 'Dates not in the booking'}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5 text-xs font-semibold">
              <span className="rounded-full bg-card px-2.5 py-1 ring-1 ring-border">
                {international ? 'International' : 'Domestic'}
              </span>
              <span className="rounded-full bg-card px-2.5 py-1 ring-1 ring-border">
                {people} traveller{people === 1 ? '' : 's'}: {mix || 'none'}
              </span>
              <span className="rounded-full bg-card px-2.5 py-1 ring-1 ring-border">
                {d.rulesPublished ? `Rules version ${d.bundleVersion}` : 'No rules published'}
              </span>
            </div>
          </div>
          <div className="text-left sm:text-right">
            <p className="text-5xl leading-none font-extrabold tracking-tight tabular-nums">
              {c.items.length}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">items to pack</p>
            <p className="mt-2 text-xs text-muted-foreground">
              {count('essential')} essential, {count('recommended')} recommended,{' '}
              {count('conditional') + count('optional')} more
            </p>
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          This is the list the customer's app receives for this booking.
        </p>
        <div
          role="group"
          aria-label="Group the list by"
          className="inline-flex rounded-lg bg-muted p-0.5 text-sm font-semibold"
        >
          {(['category', 'bag'] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={by === k}
              onClick={() => setBy(k)}
              className={cn(
                'rounded-md px-3 py-1 transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:outline-none',
                by === k ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground',
              )}
            >
              {k === 'category' ? 'By priority' : 'By bag'}
            </button>
          ))}
        </div>
      </div>

      {c.items.length === 0 && d.rulesPublished && (
        <Alert>
          <p>The rules produced no items for this booking.</p>
        </Alert>
      )}

      {groups.map((g) =>
        g.items.length === 0 ? null : (
          <section key={g.key} aria-label={g.title}>
            <div className="mb-2 flex items-baseline gap-2">
              <span className="self-center">{g.lead}</span>
              <h3 className="text-base font-bold">{g.title}</h3>
              <span className="rounded-full bg-muted px-2 text-xs font-semibold tabular-nums">
                {g.items.length}
              </span>
              {g.hint && <span className="text-sm text-muted-foreground">{g.hint}</span>}
            </div>
            <ul className="grid gap-2 lg:grid-cols-2">
              {g.items.map((i) => (
                <Tile key={i.id} item={i} who={who(i.travellerId)} meta={g.meta(i)} />
              ))}
            </ul>
          </section>
        ),
      )}

      <details className="group rounded-xl border bg-card">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-3 font-semibold marker:hidden">
          How this list was built
          <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <div className="flex flex-col gap-3 border-t p-3 text-sm">
          {d.geo.trail.length > 0 && (
            <ul className="list-disc pl-5 text-muted-foreground">
              {d.geo.trail.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          )}
          <p className="text-muted-foreground">
            {c.unknownFields.length === 0
              ? 'Every detail the rules ask about is known.'
              : `${c.unknownFields.length} details the rules ask about are not in the booking, such as ${c.unknownFields
                  .slice(0, 4)
                  .map((f) => f.replace(/^(trip|traveller)\./, ''))
                  .join(', ')}. Those items show as suggestions.`}
          </p>
          <p className="text-muted-foreground">What the app receives for this booking:</p>
          <pre className="max-h-80 overflow-auto rounded-lg bg-muted p-3 text-xs">
            {JSON.stringify(d.app_response, null, 2)}
          </pre>
        </div>
      </details>
    </div>
  );
}

export function BookingsView() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setRows(null);
    setError(null);
    apiFetch<{ bookings: Row[] }>('/api/v1/admin/packing/bookings').then(
      (r) => setRows(r.bookings),
      (e) => setError(msg(e)),
    );
  }, []);
  useEffect(load, [load]);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Booking lists"
        description="Pick a stored booking and generate its packing list. It is built by the same code as the app's packing-list API, so this is what the customer would see. Nothing is saved."
        action={
          <Button variant="outline" onClick={load}>
            <RefreshCw /> Refresh
          </Button>
        }
      />
      {error && (
        <Alert variant="destructive">
          <p>{error}</p>
        </Alert>
      )}
      {open ? (
        <Detail id={open} onBack={() => setOpen(null)} />
      ) : !rows ? (
        <Skeleton className="h-48 w-full" />
      ) : rows.length === 0 ? (
        <EmptyState icon={Briefcase} title="No bookings yet">
          Bookings appear here once the app sends them with{' '}
          <code className="rounded bg-muted px-1.5 py-0.5">POST /api/v1/flight-cx/trips</code>.
        </EmptyState>
      ) : (
        <ul className="grid gap-2">
          {rows.map((b) => (
            <li
              key={b.bookingId}
              className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border bg-card p-3.5 transition-colors hover:border-primary/40"
            >
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-lg font-extrabold tracking-tight">
                  {b.legs.map((l) => (
                    <span key={l.journeyLeg} className="flex items-center gap-2">
                      {l.route.split('-')[0]} <Plane className="size-4 text-primary" />{' '}
                      {l.route.split('-').slice(-1)[0]}
                      {l.travelDate && (
                        <span className="text-sm font-medium text-muted-foreground">
                          {day(l.travelDate, false)}
                        </span>
                      )}
                    </span>
                  ))}
                </p>
                <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                  {b.bookingId}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                <span className="rounded-full bg-muted px-2.5 py-1">
                  {b.legs.length === 2 ? 'Round trip' : 'One way'}
                </span>
                <span
                  className={cn(
                    'rounded-full px-2.5 py-1',
                    b.tripKind === 'international' ? 'bg-primary/10 text-primary' : 'bg-muted',
                  )}
                >
                  {b.tripKind === 'international' ? 'International' : 'Domestic'}
                </span>
                <span className="rounded-full bg-muted px-2.5 py-1">
                  {b.travellers} traveller{b.travellers === 1 ? '' : 's'}
                </span>
              </div>
              <Button onClick={() => setOpen(b.bookingId)}>
                <Luggage /> Generate packing list
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
