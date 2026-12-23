'use client';

import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  RefreshCw,
  Search,
  Pencil,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/empty-state';
import { Field } from '@/components/field';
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { apiFetch, ClientApiError } from '@/lib/client';

type Kind = 'countries' | 'regions' | 'airports';

interface Row {
  [key: string]: unknown;
}
interface Result {
  kind: Kind;
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  rows: Row[];
  facets?: { continents: string[] };
}
interface Filters {
  q: string;
  country: string;
  continent: string;
  size: string;
  region: string;
  climate: string;
  plugs: string;
  corrected: string;
  sort: string;
  dir: 'asc' | 'desc';
  pageSize: number;
}

const ANY = 'any';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const message = (e: unknown) =>
  e instanceof ClientApiError ? e.message : 'Something went wrong. Try again.';
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' ? v : 0);
const SIZE: Record<string, string> = {
  large_airport: 'Large',
  medium_airport: 'Medium',
  small_airport: 'Small',
};

const DEFAULT_SORT: Record<Kind, string> = { countries: 'name', regions: 'name', airports: 'iata' };
const blank = (kind: Kind): Filters => ({
  q: '',
  country: '',
  continent: '',
  size: '',
  region: '',
  climate: '',
  plugs: '',
  corrected: '',
  sort: DEFAULT_SORT[kind],
  dir: 'asc',
  pageSize: 25,
});

const SORT_CHOICES: Record<Kind, Array<[string, string]>> = {
  countries: [
    ['name', 'Name'],
    ['code', 'Code'],
    ['region', 'Continent'],
  ],
  regions: [
    ['name', 'Name'],
    ['code', 'Code'],
    ['country', 'Country'],
  ],
  airports: [
    ['iata', 'Airport code'],
    ['name', 'Name'],
    ['municipality', 'City'],
    ['country', 'Country'],
    ['elevationM', 'Elevation'],
  ],
};

function Freshness({ validUntil }: { validUntil: string | undefined }) {
  if (!validUntil) return <Badge variant="muted">No end date</Badge>;
  return validUntil < new Date().toISOString().slice(0, 10) ? (
    <Badge variant="warning" dot>
      Out of date
    </Badge>
  ) : (
    <Badge variant="success" dot>
      Valid to {validUntil}
    </Badge>
  );
}

/** A filter drop-down whose "any" choice clears the filter. */
function Pick({
  label,
  value,
  onChange,
  options,
  width = 'w-44',
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Array<[string, string]>;
  width?: string;
}) {
  return (
    <Select value={value || ANY} onValueChange={(v) => onChange(v === ANY ? '' : v)}>
      <SelectTrigger className={width} aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY}>{label}: any</SelectItem>
        {options.map(([v, text]) => (
          <SelectItem key={v} value={v}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function SortHead({
  label,
  field,
  f,
  onSort,
}: {
  label: string;
  field: string;
  f: Filters;
  onSort: (field: string) => void;
}) {
  const active = f.sort === field;
  return (
    <TableHead aria-sort={active ? (f.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        onClick={() => onSort(field)}
        className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold uppercase tracking-wide hover:text-foreground"
      >
        {label}
        {active &&
          (f.dir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
      </button>
    </TableHead>
  );
}

// ---------------- Detail panel ----------------

interface Correction {
  name?: string;
  municipality?: string;
  aliases: string[];
  source: string;
  verifiedOn: string;
}

interface Detail {
  airport?: Row | null;
  correction?: Correction | null;
  country?: Row | null;
  region?: Row | null;
  climate: {
    scope: string;
    ref: string;
    months: Array<{ tMaxC: number; tMinC: number; rainMm: number }>;
    wetMonths: number[];
    source: string;
    verifiedOn: string;
    validUntil?: string;
  } | null;
  electrical: {
    plugTypes: string[];
    voltageV: number;
    frequencyHz?: number;
    source: string;
    verifiedOn: string;
    validUntil?: string;
  } | null;
  counts: { airports?: number; regions?: number };
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{value ?? '—'}</dd>
    </div>
  );
}

/** Lets the team put the current name over an out-of-date one from the open dataset. */
function CorrectionSection({
  iata,
  importedName,
  correction,
  onSaved,
}: {
  iata: string;
  importedName: string;
  correction: Correction | null | undefined;
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(correction?.name ?? '');
  const [city, setCity] = useState(correction?.municipality ?? '');
  const [aliases, setAliases] = useState((correction?.aliases ?? []).join(', '));
  const [source, setSource] = useState(correction?.source ?? '');
  const [checked, setChecked] = useState(
    correction?.verifiedOn ?? new Date().toISOString().slice(0, 10),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/v1/admin/geography/corrections', {
        method: 'PUT',
        body: JSON.stringify({
          iata,
          name: name.trim() || undefined,
          municipality: city.trim() || undefined,
          aliases: aliases
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean),
          source,
          verifiedOn: checked,
        }),
      });
      toast.success('Name correction saved.');
      setEditing(false);
      onSaved();
    } catch (err) {
      setError(
        err instanceof ClientApiError && err.fieldErrors
          ? Object.values(err.fieldErrors).join(' ')
          : message(err),
      );
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/admin/geography/corrections?iata=${iata}`, { method: 'DELETE' });
      toast.success('Correction removed. The dataset name is shown again.');
      onSaved();
    } catch (err) {
      toast.error(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">Name correction</h3>
        {correction && <Badge variant="success">Corrected</Badge>}
      </div>
      {!editing && !correction && (
        <div className="mt-1 flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">
            This name comes straight from the open dataset. If it is out of date, add the current
            name. The dataset itself is never changed.
          </p>
          <Button variant="outline" className="self-start" onClick={() => setEditing(true)}>
            <Pencil /> Correct this name
          </Button>
        </div>
      )}
      {!editing && correction && (
        <div className="mt-1 flex flex-col gap-3">
          <dl className="divide-y divide-border">
            <Fact label="Name in the dataset" value={importedName} />
            <Fact label="Corrected name" value={correction.name || 'Unchanged'} />
            <Fact label="City" value={correction.municipality || 'Unchanged'} />
            <Fact label="Also found by" value={correction.aliases.join(', ') || '—'} />
            <Fact label="Source" value={correction.source} />
            <Fact label="Checked" value={correction.verifiedOn} />
          </dl>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setEditing(true)}>
              <Pencil /> Edit
            </Button>
            <Button variant="ghost" className="text-destructive" onClick={remove} disabled={busy}>
              <Trash2 /> Remove correction
            </Button>
          </div>
        </div>
      )}
      {editing && (
        <form onSubmit={save} className="mt-2 flex flex-col gap-4">
          {error && (
            <Alert variant="destructive">
              <p>{error}</p>
            </Alert>
          )}
          <Field label="Current official name" hint={`The dataset says: ${importedName}`}>
            {({ id }) => (
              <Input
                id={id}
                value={name}
                maxLength={120}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field label="City" hint="Leave empty to keep the dataset's city.">
            {({ id }) => (
              <Input
                id={id}
                value={city}
                maxLength={80}
                onChange={(e) => setCity(e.target.value)}
              />
            )}
          </Field>
          <Field
            label="Other names people search by"
            hint="Separate with commas. For example a former name."
          >
            {({ id }) => (
              <Input id={id} value={aliases} onChange={(e) => setAliases(e.target.value)} />
            )}
          </Field>
          <Field label="Where this name came from">
            {({ id }) => (
              <Input
                id={id}
                value={source}
                maxLength={200}
                onChange={(e) => setSource(e.target.value)}
                placeholder="Name the notice, website or document"
              />
            )}
          </Field>
          <Field label="Checked on">
            {({ id }) => (
              <Input
                id={id}
                type="date"
                value={checked}
                onChange={(e) => setChecked(e.target.value)}
              />
            )}
          </Field>
          <div className="flex gap-2">
            <Button type="submit" variant="gradient" disabled={busy}>
              Save correction
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setEditing(false);
                setError(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

function DetailSheet({
  target,
  onClose,
  onJump,
  onChanged,
}: {
  target: { airport?: string; country?: string; title: string };
  onClose: () => void;
  onJump: (kind: Kind, patch: Partial<Filters>) => void;
  onChanged: () => void;
}) {
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = useCallback(() => {
    const qs = new URLSearchParams();
    if (target.airport) qs.set('airport', target.airport);
    if (target.country) qs.set('country', target.country);
    return apiFetch<Detail>(`/api/v1/admin/geography/place?${qs}`).then(setD, (e) =>
      setError(message(e)),
    );
  }, [target]);
  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const a = d?.airport;
  const c = d?.country;
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{a ? `${str(a.iata)} · ${str(a.name)}` : target.title}</SheetTitle>
          <SheetDescription>
            Everything the engine would use for this place, and where each part comes from.
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
          {error && (
            <Alert variant="destructive">
              <p>{error}</p>
            </Alert>
          )}
          {!d && !error && <Skeleton className="h-64 w-full" />}
          {d && (
            <>
              {a && (
                <section>
                  <h3 className="font-semibold">Airport</h3>
                  <dl className="divide-y divide-border">
                    <Fact label="Code" value={str(a.iata)} />
                    <Fact label="Name" value={str(a.name)} />
                    {a.corrected === true && (
                      <Fact label="Name in the dataset" value={str(a.importedName)} />
                    )}
                    <Fact label="City" value={str(a.municipality) || 'Not recorded'} />
                    <Fact label="Size" value={SIZE[str(a.kind)] ?? str(a.kind)} />
                    <Fact
                      label="Coordinates"
                      value={`${num(a.latitude).toFixed(4)}, ${num(a.longitude).toFixed(4)}`}
                    />
                    <Fact
                      label="Elevation"
                      value={a.elevationM === undefined ? 'Not recorded' : `${num(a.elevationM)} m`}
                    />
                    <Fact label="Loaded from" value={str(a.dataset)} />
                  </dl>
                </section>
              )}
              {a && (
                <CorrectionSection
                  key={`${str(a.iata)}:${d.correction?.verifiedOn ?? 'none'}:${d.correction?.source ?? ''}`}
                  iata={str(a.iata)}
                  importedName={str(a.importedName) || str(a.name)}
                  correction={d.correction}
                  onSaved={() => {
                    void loadDetail();
                    onChanged();
                  }}
                />
              )}
              {a && (
                <section>
                  <h3 className="font-semibold">Region</h3>
                  {d.region ? (
                    <dl className="divide-y divide-border">
                      <Fact label="Code" value={str(d.region.code)} />
                      <Fact label="Name" value={str(d.region.name)} />
                    </dl>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {str(a.subdivision)
                        ? `Region ${str(a.subdivision)} is not in the regions list.`
                        : 'No region recorded for this airport.'}
                    </p>
                  )}
                </section>
              )}
              <section>
                <h3 className="font-semibold">Country</h3>
                {c ? (
                  <dl className="divide-y divide-border">
                    <Fact label="Code" value={`${str(c.code)} / ${str(c.code3) || '—'}`} />
                    <Fact label="Name" value={str(c.name)} />
                    <Fact label="Continent" value={str(c.region) || 'Not recorded'} />
                    <Fact label="Sub-region" value={str(c.subregion) || 'Not recorded'} />
                    {d.counts.airports !== undefined && (
                      <Fact label="Airports in data" value={d.counts.airports.toLocaleString()} />
                    )}
                    {d.counts.regions !== undefined && (
                      <Fact label="Regions in data" value={d.counts.regions.toLocaleString()} />
                    )}
                  </dl>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Country not in the reference data.
                  </p>
                )}
              </section>

              <section>
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold">Climate</h3>
                  {d.climate && <Freshness validUntil={d.climate.validUntil} />}
                </div>
                {d.climate ? (
                  <div className="mt-2 flex flex-col gap-2">
                    <p className="text-xs text-muted-foreground">
                      Profile for the {d.climate.scope} {d.climate.ref} · {d.climate.source} ·
                      checked {d.climate.verifiedOn}
                    </p>
                    <div className="overflow-x-auto rounded-lg border border-border">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-left text-muted-foreground">
                            <th className="px-2 py-1.5">Month</th>
                            <th className="px-2">High °C</th>
                            <th className="px-2">Low °C</th>
                            <th className="px-2">Rain mm</th>
                            <th className="px-2">Wet</th>
                          </tr>
                        </thead>
                        <tbody>
                          {d.climate.months.map((m, i) => (
                            <tr key={MONTHS[i]} className="border-t border-border">
                              <td className="px-2 py-1 font-semibold">{MONTHS[i]}</td>
                              <td className="px-2">{m.tMaxC}</td>
                              <td className="px-2">{m.tMinC}</td>
                              <td className="px-2">{m.rainMm}</td>
                              <td className="px-2">
                                {d.climate!.wetMonths.includes(i + 1) ? 'Yes' : ''}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 text-sm text-muted-foreground">
                    No climate profile entered. The engine treats weather here as unknown.
                  </p>
                )}
              </section>

              <section>
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold">Plugs and voltage</h3>
                  {d.electrical && <Freshness validUntil={d.electrical.validUntil} />}
                </div>
                {d.electrical ? (
                  <dl className="divide-y divide-border">
                    <Fact label="Plug types" value={d.electrical.plugTypes.join(', ')} />
                    <Fact label="Voltage" value={`${d.electrical.voltageV} V`} />
                    <Fact
                      label="Frequency"
                      value={d.electrical.frequencyHz ? `${d.electrical.frequencyHz} Hz` : '—'}
                    />
                    <Fact label="Source" value={d.electrical.source} />
                    <Fact label="Checked" value={d.electrical.verifiedOn} />
                  </dl>
                ) : (
                  <p className="mt-1 text-sm text-muted-foreground">
                    No plug and voltage profile entered. No adapter advice will be given.
                  </p>
                )}
              </section>

              {c && !a && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    onClick={() => onJump('airports', { country: str(c.code) })}
                  >
                    See its airports
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => onJump('regions', { country: str(c.code) })}
                  >
                    See its regions
                  </Button>
                </div>
              )}
              {a && str(a.subdivision) && (
                <Button
                  variant="outline"
                  onClick={() => onJump('airports', { region: str(a.subdivision) })}
                >
                  See other airports in {str(a.subdivision)}
                </Button>
              )}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ---------------- Browser ----------------

export function BrowseTab() {
  const [kind, setKind] = useState<Kind>('airports');
  const [f, setF] = useState<Filters>(() => blank('airports'));
  const [page, setPage] = useState(1);
  const [jump, setJump] = useState('1');
  const [raw, setData] = useState<Result | null>(null);
  // Results that belong to another view (just switched) must never be drawn with this view's columns.
  const data = raw && raw.kind === kind ? raw : null;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [countries, setCountries] = useState<Array<[string, string]>>([]);
  const [continents, setContinents] = useState<string[]>([]);
  const [open, setOpen] = useState<{ airport?: string; country?: string; title: string } | null>(
    null,
  );
  const [qInput, setQInput] = useState('');
  const seq = useRef(0);

  useEffect(() => {
    apiFetch<{ countries: Array<{ code: string; name: string }> }>(
      '/api/v1/admin/geography/countries',
    ).then(
      (r) => setCountries(r.countries.map((c) => [c.code, `${c.name} (${c.code})`])),
      () => undefined,
    );
  }, []);

  // Wait for typing to pause before searching.
  useEffect(() => {
    const t = setTimeout(() => {
      setF((cur) => (cur.q === qInput ? cur : { ...cur, q: qInput }));
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [qInput]);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    setError(null);
    const qs = new URLSearchParams({ kind, page: String(page), pageSize: String(f.pageSize) });
    for (const k of [
      'q',
      'country',
      'continent',
      'size',
      'region',
      'climate',
      'plugs',
      'corrected',
    ] as const) {
      if (f[k]) qs.set(k, f[k]);
    }
    qs.set('sort', f.sort);
    qs.set('dir', f.dir);
    try {
      const r = await apiFetch<Result>(`/api/v1/admin/geography/browse?${qs}`);
      if (mine !== seq.current) return; // a newer request already replaced this one
      setData(r);
      if (r.facets) setContinents(r.facets.continents);
      // Deleting or filtering can leave us past the last page.
      if (r.page > r.pages) setPage(r.pages);
    } catch (e) {
      if (mine === seq.current) setError(message(e));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [kind, f, page]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setJump(String(page)), [page]);

  const change = (patch: Partial<Filters>) => {
    setF((cur) => ({ ...cur, ...patch }));
    setPage(1);
  };
  const switchKind = (next: Kind, patch: Partial<Filters> = {}) => {
    setKind(next);
    setF({ ...blank(next), ...patch });
    setQInput('');
    setPage(1);
    setData(null);
    setOpen(null);
  };
  const onSort = (field: string) =>
    change({ sort: field, dir: f.sort === field && f.dir === 'asc' ? 'desc' : 'asc' });

  const filtersActive =
    Boolean(
      f.q || f.country || f.continent || f.size || f.region || f.climate || f.plugs || f.corrected,
    ) ||
    f.sort !== DEFAULT_SORT[kind] ||
    f.dir !== 'asc';

  const total = data?.total ?? 0;
  const from = total === 0 ? 0 : (page - 1) * f.pageSize + 1;
  const to = Math.min(total, page * f.pageSize);
  const pages = data?.pages ?? 1;
  const yesNo: Array<[string, string]> = [
    ['yes', 'Entered'],
    ['no', 'Not entered'],
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="What to browse">
        {(
          [
            ['airports', 'Airports'],
            ['countries', 'Countries'],
            ['regions', 'Regions and states'],
          ] as Array<[Kind, string]>
        ).map(([k, label]) => (
          <Button
            key={k}
            role="tab"
            aria-selected={kind === k}
            variant={kind === k ? 'default' : 'outline'}
            size="sm"
            onClick={() => switchKind(k)}
          >
            {label}
          </Button>
        ))}
      </div>

      <Card className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-60 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search"
              className="pl-9"
              placeholder={
                kind === 'airports'
                  ? 'Search by code, name or city'
                  : kind === 'countries'
                    ? 'Search by name, code or continent'
                    : 'Search by region name or code'
              }
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
            />
          </div>
          {kind !== 'countries' && (
            <Pick
              label="Country"
              value={f.country}
              onChange={(v) => change({ country: v, region: '' })}
              options={countries}
              width="w-56"
            />
          )}
          {kind === 'countries' && (
            <>
              <Pick
                label="Continent"
                value={f.continent}
                onChange={(v) => change({ continent: v })}
                options={continents.map((c) => [c, c])}
              />
              <Pick
                label="Climate"
                value={f.climate}
                onChange={(v) => change({ climate: v })}
                options={yesNo}
                width="w-48"
              />
              <Pick
                label="Plugs"
                value={f.plugs}
                onChange={(v) => change({ plugs: v })}
                options={yesNo}
                width="w-44"
              />
            </>
          )}
          {kind === 'airports' && (
            <>
              <Pick
                label="Name"
                value={f.corrected}
                onChange={(v) => change({ corrected: v })}
                options={[
                  ['yes', 'Corrected by the team'],
                  ['no', 'As in the dataset'],
                ]}
                width="w-56"
              />
              <Pick
                label="Size"
                value={f.size}
                onChange={(v) => change({ size: v })}
                options={Object.entries(SIZE)}
                width="w-40"
              />
              <Input
                aria-label="Region code"
                className="w-36"
                placeholder="Region, e.g. IN-MH"
                value={f.region}
                maxLength={7}
                onChange={(e) => change({ region: e.target.value.toUpperCase() })}
              />
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={f.sort} onValueChange={(v) => change({ sort: v })}>
              <SelectTrigger className="w-48" aria-label="Sort by">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORT_CHOICES[kind].map(([v, text]) => (
                  <SelectItem key={v} value={v}>
                    Sort by {text.toLowerCase()}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              size="sm"
              aria-label={f.dir === 'asc' ? 'A to Z, switch to Z to A' : 'Z to A, switch to A to Z'}
              onClick={() => change({ dir: f.dir === 'asc' ? 'desc' : 'asc' })}
            >
              {f.dir === 'asc' ? <ArrowUp /> : <ArrowDown />}{' '}
              {f.dir === 'asc' ? 'A to Z' : 'Z to A'}
            </Button>
            {filtersActive && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setF(blank(kind));
                  setQInput('');
                  setPage(1);
                }}
              >
                <X /> Clear filters
              </Button>
            )}
          </div>
          <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={loading ? 'animate-spin' : ''} /> Refresh
          </Button>
        </div>
      </Card>

      {error && (
        <Alert variant="destructive">
          <p>{error}</p>
        </Alert>
      )}

      {!data && !error && <Skeleton className="h-96 w-full" />}
      {data && data.rows.length === 0 && !loading && (
        <EmptyState icon={Search} title="Nothing matches those filters">
          Try a shorter search or clear the filters.
        </EmptyState>
      )}
      {data && data.rows.length > 0 && (
        <Card className={`overflow-hidden p-0 ${loading ? 'opacity-60' : ''}`}>
          <Table>
            <TableHeader>
              {kind === 'airports' && (
                <TableRow>
                  <SortHead label="Code" field="iata" f={f} onSort={onSort} />
                  <SortHead label="Name" field="name" f={f} onSort={onSort} />
                  <SortHead label="City" field="municipality" f={f} onSort={onSort} />
                  <SortHead label="Country" field="country" f={f} onSort={onSort} />
                  <TableHead>Region</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>Coordinates</TableHead>
                  <SortHead label="Elevation" field="elevationM" f={f} onSort={onSort} />
                </TableRow>
              )}
              {kind === 'countries' && (
                <TableRow>
                  <SortHead label="Code" field="code" f={f} onSort={onSort} />
                  <SortHead label="Name" field="name" f={f} onSort={onSort} />
                  <SortHead label="Continent" field="region" f={f} onSort={onSort} />
                  <TableHead>Sub-region</TableHead>
                  <TableHead>Airports</TableHead>
                  <TableHead>Regions</TableHead>
                  <TableHead>Climate</TableHead>
                  <TableHead>Plugs</TableHead>
                </TableRow>
              )}
              {kind === 'regions' && (
                <TableRow>
                  <SortHead label="Code" field="code" f={f} onSort={onSort} />
                  <SortHead label="Name" field="name" f={f} onSort={onSort} />
                  <SortHead label="Country" field="country" f={f} onSort={onSort} />
                </TableRow>
              )}
            </TableHeader>
            <TableBody>
              {data.rows.map((r) => {
                if (kind === 'airports')
                  return (
                    <TableRow
                      key={str(r.iata)}
                      className="cursor-pointer"
                      tabIndex={0}
                      onClick={() =>
                        setOpen({ airport: str(r.iata), title: `${str(r.iata)} · ${str(r.name)}` })
                      }
                      onKeyDown={(e) =>
                        e.key === 'Enter' &&
                        setOpen({ airport: str(r.iata), title: `${str(r.iata)} · ${str(r.name)}` })
                      }
                    >
                      <TableCell className="font-semibold">{str(r.iata)}</TableCell>
                      <TableCell className="whitespace-normal">
                        {str(r.name)}
                        {r.corrected === true && (
                          <Badge variant="success" className="ml-2 align-middle">
                            Corrected
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>{str(r.municipality) || '—'}</TableCell>
                      <TableCell>{str(r.country)}</TableCell>
                      <TableCell>{str(r.subdivision) || '—'}</TableCell>
                      <TableCell>{SIZE[str(r.kind)] ?? str(r.kind)}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {num(r.latitude).toFixed(3)}, {num(r.longitude).toFixed(3)}
                      </TableCell>
                      <TableCell>
                        {r.elevationM === undefined ? '—' : `${num(r.elevationM)} m`}
                      </TableCell>
                    </TableRow>
                  );
                if (kind === 'countries')
                  return (
                    <TableRow
                      key={str(r.code)}
                      className="cursor-pointer"
                      tabIndex={0}
                      onClick={() => setOpen({ country: str(r.code), title: str(r.name) })}
                      onKeyDown={(e) =>
                        e.key === 'Enter' && setOpen({ country: str(r.code), title: str(r.name) })
                      }
                    >
                      <TableCell className="font-semibold">{str(r.code)}</TableCell>
                      <TableCell>{str(r.name)}</TableCell>
                      <TableCell>{str(r.region) || '—'}</TableCell>
                      <TableCell>{str(r.subregion) || '—'}</TableCell>
                      <TableCell>{num(r.airports).toLocaleString()}</TableCell>
                      <TableCell>{num(r.regions).toLocaleString()}</TableCell>
                      <TableCell>
                        <Badge variant={r.hasClimate ? 'success' : 'muted'}>
                          {r.hasClimate ? 'Entered' : 'None'}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={r.hasElectrical ? 'success' : 'muted'}>
                          {r.hasElectrical ? 'Entered' : 'None'}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  );
                return (
                  <TableRow
                    key={str(r.code)}
                    className="cursor-pointer"
                    tabIndex={0}
                    onClick={() => switchKind('airports', { region: str(r.code) })}
                    onKeyDown={(e) =>
                      e.key === 'Enter' && switchKind('airports', { region: str(r.code) })
                    }
                  >
                    <TableCell className="font-semibold">{str(r.code)}</TableCell>
                    <TableCell>{str(r.name)}</TableCell>
                    <TableCell>{str(r.country)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
      {kind === 'regions' && data && data.rows.length > 0 && (
        <p className="text-xs text-muted-foreground">Click a region to see the airports in it.</p>
      )}

      {data && total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className="text-muted-foreground" aria-live="polite">
            Showing {from.toLocaleString()}–{to.toLocaleString()} of {total.toLocaleString()}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={String(f.pageSize)}
              onValueChange={(v) => change({ pageSize: Number(v) })}
            >
              <SelectTrigger className="w-36" aria-label="Rows per page">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[10, 25, 50, 100].map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n} per page
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="First page"
              disabled={page <= 1}
              onClick={() => setPage(1)}
            >
              <ChevronsLeft />
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Previous page"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              <ChevronLeft />
            </Button>
            <form
              className="flex items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                const n = Math.floor(Number(jump));
                if (!Number.isFinite(n) || n < 1 || n > pages) {
                  toast.error(`Enter a page from 1 to ${pages}.`);
                  setJump(String(page));
                  return;
                }
                setPage(n);
              }}
            >
              <span className="text-muted-foreground">Page</span>
              <Input
                aria-label="Go to page"
                inputMode="numeric"
                className="h-8 w-16 text-center"
                value={jump}
                onChange={(e) => setJump(e.target.value.replace(/\D/g, ''))}
              />
              <span className="text-muted-foreground">of {pages.toLocaleString()}</span>
            </form>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Next page"
              disabled={page >= pages}
              onClick={() => setPage((p) => p + 1)}
            >
              <ChevronRight />
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Last page"
              disabled={page >= pages}
              onClick={() => setPage(pages)}
            >
              <ChevronsRight />
            </Button>
          </div>
        </div>
      )}

      {open && (
        <DetailSheet
          target={open}
          onClose={() => setOpen(null)}
          onJump={(k, patch) => switchKind(k, patch)}
          onChanged={() => void load()}
        />
      )}
    </div>
  );
}

// ---------------- Data checks ----------------

interface Check {
  key: string;
  label: string;
  failing: number;
  checked: number;
  examples: string[];
  severity: 'problem' | 'note';
}

export function QualityTab() {
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setChecks((await apiFetch<{ checks: Check[] }>('/api/v1/admin/geography/quality')).checks);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    void run();
  }, [run]);

  const problems = checks?.filter((c) => c.severity === 'problem' && c.failing > 0).length ?? 0;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          The imported data is checked against itself. A problem means records disagree with each
          other. A note means the source simply does not have that detail.
        </p>
        <Button variant="outline" onClick={() => void run()} disabled={busy}>
          <RefreshCw className={busy ? 'animate-spin' : ''} /> Run checks again
        </Button>
      </div>
      {error && (
        <Alert variant="destructive">
          <p>{error}</p>
        </Alert>
      )}
      {!checks && !error && <Skeleton className="h-64 w-full" />}
      {checks && (
        <>
          <Alert variant={problems === 0 ? 'default' : 'destructive'}>
            <p className="font-semibold">
              {problems === 0
                ? 'No problems found. The data agrees with itself.'
                : `${problems} check${problems === 1 ? '' : 's'} found problems.`}
            </p>
          </Alert>
          <Card className="overflow-hidden p-0">
            <ul className="divide-y divide-border">
              {checks.map((c) => {
                const pass = c.failing === 0;
                const Icon = pass ? CheckCircle2 : TriangleAlert;
                return (
                  <li key={c.key} className="flex flex-wrap items-start gap-3 px-5 py-4">
                    <Icon
                      className={`mt-0.5 size-5 shrink-0 ${pass ? 'text-emerald-600' : c.severity === 'problem' ? 'text-destructive' : 'text-amber-600'}`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{c.label}</p>
                      <p className="text-sm text-muted-foreground">
                        {pass
                          ? `All ${c.checked.toLocaleString()} pass.`
                          : `${c.failing.toLocaleString()} of ${c.checked.toLocaleString()} ${c.severity === 'problem' ? 'fail' : 'do not have it'}.`}
                        {c.examples.length > 0 && ` For example: ${c.examples.join(', ')}.`}
                      </p>
                    </div>
                    <Badge
                      variant={
                        pass ? 'success' : c.severity === 'problem' ? 'destructive' : 'warning'
                      }
                    >
                      {pass ? 'Pass' : c.severity === 'problem' ? 'Problem' : 'Note'}
                    </Badge>
                  </li>
                );
              })}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}
