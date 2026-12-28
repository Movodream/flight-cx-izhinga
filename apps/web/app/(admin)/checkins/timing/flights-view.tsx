'use client';

import {
  AIRLINE_CATALOG,
  airlineCheckinUrl,
  checkinWindow,
  type CheckinWindow,
  type TimingFlightDto,
  type TimingRuleRowDto,
} from '@izhinga/contracts';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ExternalLink,
  Info,
  PlaneTakeoff,
  Search,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { EmptyState } from '@/components/empty-state';
import { Alert } from '@/components/ui/alert';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { apiFetch } from '@/lib/client';
import { CHECKIN_STATUS_LABEL, legName } from '@/lib/labels';
import { clock, shiftDate, span, todayLocal } from './format';

interface DayResponse {
  date: string;
  now: string;
  truncated: boolean;
  items: TimingFlightDto[];
}

const NAME = new Map<string, string>(AIRLINE_CATALOG.map((a) => [a.code, a.name]));

const STATE_BADGE: Record<
  CheckinWindow['state'],
  { label: string; variant: 'success' | 'warning' | 'muted' | 'outline' | 'secondary' }
> = {
  open: { label: 'Open now', variant: 'success' },
  not_open: { label: 'Not open yet', variant: 'warning' },
  closed: { label: 'Closed', variant: 'muted' },
  auto: { label: 'Automatic', variant: 'secondary' },
  unknown: { label: 'Check airline page', variant: 'outline' },
};

function WindowCell({ w }: { w: CheckinWindow }) {
  if (w.state === 'auto') {
    return (
      <span className="text-xs text-muted-foreground">Airline checks the traveller in itself</span>
    );
  }
  if (w.state === 'unknown' && !w.rule) {
    return <span className="text-xs text-muted-foreground">No rule saved for this airline</span>;
  }
  return (
    <div className="flex flex-col gap-0.5 text-xs">
      <span>
        <span className="text-muted-foreground">Opens </span>
        {w.opensLocal ? clock(w.opensLocal) : 'at booking'}
      </span>
      <span>
        <span className="text-muted-foreground">Closes </span>
        {w.closesLocal ? clock(w.closesLocal) : '—'}
      </span>
    </div>
  );
}

function StateCell({ w }: { w: CheckinWindow }) {
  const b = STATE_BADGE[w.state];
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge variant={b.variant} dot>
        {b.label}
      </Badge>
      {w.state === 'not_open' && w.minutesToChange !== undefined && (
        <span className="text-xs text-muted-foreground">Opens in {span(w.minutesToChange)}</span>
      )}
      {w.state === 'open' && w.minutesToChange !== undefined && (
        <span className="text-xs text-muted-foreground">Closes in {span(w.minutesToChange)}</span>
      )}
      {w.clockUnknown && (
        <span className="max-w-40 text-xs text-muted-foreground">
          Times are the airport’s own clock. Its time zone is not known here.
        </span>
      )}
      {w.rule && !w.rule.confirmed && (
        <span className="text-xs text-warning-foreground">Rule not confirmed</span>
      )}
    </div>
  );
}

type StateFilter = 'all' | CheckinWindow['state'];

/** Flights leaving on one date, each with when its web check-in opens and closes. */
export function FlightsView({ rules }: { rules: TimingRuleRowDto[] }) {
  const [date, setDate] = useState(todayLocal);
  const [declined, setDeclined] = useState(false);
  const [data, setData] = useState<DayResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(() => Date.now());
  const [search, setSearch] = useState('');
  const [airline, setAirline] = useState('all');
  const [trip, setTrip] = useState<'all' | 'domestic' | 'international'>('all');
  const [state, setState] = useState<StateFilter>('all');

  useEffect(() => {
    let live = true;
    setLoading(true);
    const qs = new URLSearchParams({ date });
    if (declined) qs.set('declined', '1');
    apiFetch<DayResponse>(`/api/v1/admin/checkin-timing?${qs}`)
      .then((d) => {
        if (!live) return;
        setData(d);
        setError(null);
      })
      .catch((e: unknown) => {
        if (live) setError(e instanceof Error ? e.message : 'Could not load the flights.');
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [date, declined]);

  // The live state moves on its own: refresh it every 30 seconds without asking the server.
  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const rows = useMemo(
    () =>
      (data?.items ?? []).map((f) => ({
        f,
        w: checkinWindow({
          airline: f.airline,
          timing: f.timing,
          international: f.international,
          departs: f.departs,
          nowMs: tick,
          airportOffsetMinutes: f.airportOffsetMinutes,
        }),
      })),
    [data, tick],
  );
  const airlines = useMemo(() => [...new Set(rows.map((r) => r.f.airline))].sort(), [rows]);
  const shown = rows.filter(({ f, w }) => {
    if (airline !== 'all' && f.airline !== airline) return false;
    if (trip === 'domestic' && f.international) return false;
    if (trip === 'international' && !f.international) return false;
    if (state !== 'all' && w.state !== state) return false;
    const q = search.trim().toLowerCase();
    if (q) {
      const hay =
        `${f.job?.customerName ?? ''} ${f.flightNumber ?? ''} ${f.airline}${f.flightNumber ?? ''} ${f.route}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const count = (s: CheckinWindow['state']) => shown.filter((r) => r.w.state === s).length;
  const filtered = airline !== 'all' || trip !== 'all' || state !== 'all' || search.trim() !== '';
  const nameOf = (code: string, fallback?: string) =>
    fallback ?? rules.find((r) => r.code === code)?.name ?? NAME.get(code) ?? code;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            aria-label="Previous day"
            onClick={() => setDate(shiftDate(date, -1))}
          >
            <ChevronLeft />
          </Button>
          <div className="relative">
            <CalendarDays className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="date"
              aria-label="Flight date"
              value={date}
              onChange={(e) => e.target.value && setDate(e.target.value)}
              className="h-10 w-44 pl-9"
            />
          </div>
          <Button
            variant="outline"
            size="icon"
            aria-label="Next day"
            onClick={() => setDate(shiftDate(date, 1))}
          >
            <ChevronRight />
          </Button>
          <Button variant="outline" onClick={() => setDate(todayLocal())}>
            Today
          </Button>
        </div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <Switch checked={declined} onCheckedChange={setDeclined} aria-label="Include declined" />
          Also show customers who said no to web check-in
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Search flights"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Customer, flight or route"
            className="h-10 w-60 pl-9"
          />
        </div>
        <Select value={airline} onValueChange={setAirline}>
          <SelectTrigger aria-label="Airline" className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All airlines</SelectItem>
            {airlines.map((c) => (
              <SelectItem key={c} value={c}>
                {nameOf(c)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={trip} onValueChange={(v) => setTrip(v as typeof trip)}>
          <SelectTrigger aria-label="Trip type" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Domestic and international</SelectItem>
            <SelectItem value="domestic">Domestic</SelectItem>
            <SelectItem value="international">International</SelectItem>
          </SelectContent>
        </Select>
        <Select value={state} onValueChange={(v) => setState(v as StateFilter)}>
          <SelectTrigger aria-label="Check-in state" className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Any state</SelectItem>
            <SelectItem value="open">Open now</SelectItem>
            <SelectItem value="not_open">Not open yet</SelectItem>
            <SelectItem value="closed">Closed</SelectItem>
            <SelectItem value="auto">Automatic</SelectItem>
            <SelectItem value="unknown">Check airline page</SelectItem>
          </SelectContent>
        </Select>
        {filtered && (
          <Button
            variant="ghost"
            onClick={() => {
              setSearch('');
              setAirline('all');
              setTrip('all');
              setState('all');
            }}
          >
            Clear filters
          </Button>
        )}
      </div>

      {error && (
        <Alert variant="destructive">
          <CircleAlert />
          <span>{error}</span>
        </Alert>
      )}

      {data && shown.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span>
            <strong className="text-foreground">{shown.length}</strong> flights
          </span>
          <span>
            <strong className="text-success-foreground">{count('open')}</strong> open now
          </span>
          <span>
            <strong className="text-warning-foreground">{count('not_open')}</strong> not open yet
          </span>
          <span>
            <strong className="text-foreground">{count('closed')}</strong> closed
          </span>
          <span>
            <strong className="text-foreground">{count('unknown')}</strong> to check on the airline
            page
          </span>
        </p>
      )}
      {data?.truncated && (
        <Alert variant="warning">
          <Info />
          <span>Only the first 300 flights of the day are shown.</span>
        </Alert>
      )}

      <Card className="overflow-hidden">
        {loading && !data ? (
          <div className="flex flex-col gap-2 p-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : shown.length === 0 ? (
          <EmptyState
            icon={filtered ? Search : PlaneTakeoff}
            title={filtered ? 'Nothing matches' : 'No flights on this date'}
          >
            {filtered
              ? 'Try a different search, or clear the filters.'
              : 'Flights the app sends for this date appear here, with when each airline’s web check-in opens and closes.'}
          </EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Flight</TableHead>
                <TableHead>Departs</TableHead>
                <TableHead>Web check-in window</TableHead>
                <TableHead>Now</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead className="text-right">Airline page</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map(({ f, w }) => {
                const url =
                  f.timing?.checkinUrl ??
                  rules.find((r) => r.code === f.airline)?.checkinUrl ??
                  airlineCheckinUrl(f.airline);
                return (
                  <TableRow key={`${f.bookingId}-${f.journeyLeg}`}>
                    <TableCell>
                      <div className="flex flex-col">
                        <span className="font-semibold">
                          {nameOf(f.airline, f.airlineName)}
                          {f.flightNumber ? ` ${f.airline}${f.flightNumber}` : ''}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {f.route}
                          {f.fromTerminal ? ` · Terminal ${f.fromTerminal}` : ''} ·{' '}
                          {f.international ? 'International' : 'Domestic'}
                          {f.journeyLeg === 'ONWARD' ? '' : ` · ${legName(f.journeyLeg)}`}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm">{clock(f.departs)}</TableCell>
                    <TableCell>
                      <WindowCell w={w} />
                    </TableCell>
                    <TableCell>
                      <StateCell w={w} />
                    </TableCell>
                    <TableCell>
                      {f.job ? (
                        <div className="flex flex-col">
                          <span className="text-sm font-medium">{f.job.customerName}</span>
                          <span className="text-xs text-muted-foreground">
                            {CHECKIN_STATUS_LABEL[f.job.status]}
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {f.consent === null
                            ? 'Waiting for consent'
                            : f.consent
                              ? 'No task'
                              : 'Said no to web check-in'}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {url ? (
                        <Button variant="outline" size="sm" asChild>
                          <a href={url} target="_blank" rel="noopener noreferrer">
                            Open <ExternalLink />
                          </a>
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">No link saved</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>
      <p className="text-xs text-muted-foreground">
        Opening and closing times are on the departure airport’s own clock, worked out from the
        departure time the app sent.
      </p>
    </div>
  );
}
