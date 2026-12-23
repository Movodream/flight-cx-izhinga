'use client';

import { Database, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/empty-state';
import { Field } from '@/components/field';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { apiFetch, ClientApiError } from '@/lib/client';
import { BrowseTab, QualityTab } from './browse-tab';

interface Dataset {
  key: string;
  url: string;
  licence: string;
  sha256: string;
  rows: number;
  kept: number;
  importedAt: string;
}
interface Status {
  countries: number;
  subdivisions: number;
  airports: number;
  climateProfiles: number;
  electricalProfiles: number;
  datasets: Dataset[];
}
interface Airport {
  iata: string;
  name: string;
  municipality?: string;
  country: string;
  subdivision?: string;
  latitude: number;
  longitude: number;
  elevationM?: number;
}
interface Month {
  tMaxC: number;
  tMinC: number;
  rainMm: number;
}
interface Climate {
  scope: 'airport' | 'country';
  ref: string;
  months: Month[];
  wetMonths: number[];
  source: string;
  verifiedOn: string;
  validUntil?: string;
}
interface Electrical {
  country: string;
  plugTypes: string[];
  voltageV: number;
  frequencyHz?: number;
  source: string;
  verifiedOn: string;
  validUntil?: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const today = () => new Date().toISOString().slice(0, 10);
const isStale = (validUntil?: string) => Boolean(validUntil && validUntil < today());
const message = (e: unknown) =>
  e instanceof ClientApiError ? e.message : 'Something went wrong. Try again.';

function Freshness({ validUntil }: { validUntil: string | undefined }) {
  if (!validUntil) return <Badge variant="muted">No end date</Badge>;
  return isStale(validUntil) ? (
    <Badge variant="warning" dot>
      Out of date
    </Badge>
  ) : (
    <Badge variant="success" dot>
      Valid to {validUntil}
    </Badge>
  );
}

// ---------------- Reference data ----------------

function ReferenceTab() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Airport[] | null>(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    apiFetch<Status>('/api/v1/admin/geography/status').then(setStatus, (e) => setError(message(e)));
  }, []);

  async function search(e: FormEvent) {
    e.preventDefault();
    setSearching(true);
    try {
      const res = await apiFetch<{ airports: Airport[] }>(
        `/api/v1/admin/geography/airports?q=${encodeURIComponent(q)}`,
      );
      setFound(res.airports);
    } catch (err) {
      toast.error(message(err));
    } finally {
      setSearching(false);
    }
  }

  if (error)
    return (
      <Alert variant="destructive">
        <p>{error}</p>
      </Alert>
    );
  if (!status) return <Skeleton className="h-48 w-full" />;
  const empty = status.airports === 0 && status.countries === 0;

  return (
    <div className="flex flex-col gap-4">
      {empty ? (
        <EmptyState icon={Database} title="No reference data loaded yet">
          Run <code className="rounded bg-muted px-1.5 py-0.5">npm run geo:import</code> on the
          server. It downloads open airport and country lists and records where each came from.
        </EmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['Countries', status.countries],
            ['Regions and states', status.subdivisions],
            ['Airports', status.airports],
            ['Climate profiles entered', status.climateProfiles],
          ].map(([label, n]) => (
            <Card key={label as string}>
              <CardHeader>
                <CardDescription>{label}</CardDescription>
                <CardTitle className="text-3xl">{(n as number).toLocaleString()}</CardTitle>
              </CardHeader>
            </Card>
          ))}
        </div>
      )}

      {status.datasets.length > 0 && (
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Source</TableHead>
                <TableHead>Licence</TableHead>
                <TableHead>Loaded</TableHead>
                <TableHead>Rows kept</TableHead>
                <TableHead>Checksum</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {status.datasets.map((d) => (
                <TableRow key={d.key}>
                  <TableCell className="whitespace-normal">
                    <p className="font-semibold">{d.key}</p>
                    <p className="max-w-xs break-all text-xs text-muted-foreground">{d.url}</p>
                  </TableCell>
                  <TableCell className="whitespace-normal">{d.licence}</TableCell>
                  <TableCell>{new Date(d.importedAt).toLocaleDateString()}</TableCell>
                  <TableCell>
                    {d.kept.toLocaleString()} of {d.rows.toLocaleString()}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{d.sha256.slice(0, 12)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Look up an airport</CardTitle>
          <CardDescription>
            Search by airport code, name or city to check what we know about it.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <form onSubmit={search} className="flex gap-2">
            <Input
              aria-label="Airport code, name or city"
              placeholder="For example DEL or Bangkok"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <Button type="submit" disabled={q.trim().length < 2 || searching}>
              <Search /> Search
            </Button>
          </form>
          {found && found.length === 0 && (
            <p className="text-sm text-muted-foreground">No airport matched “{q}”.</p>
          )}
          {found && found.length > 0 && (
            <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
              {found.map((a) => (
                <li
                  key={a.iata}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                >
                  <div>
                    <p className="font-semibold">
                      {a.iata} · {a.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {[a.municipality, a.subdivision, a.country].filter(Boolean).join(', ')}
                    </p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {a.latitude.toFixed(3)}, {a.longitude.toFixed(3)}
                    {a.elevationM !== undefined ? ` · ${a.elevationM} m` : ''}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ---------------- Climate ----------------

const blankClimate = (): Climate => ({
  scope: 'airport',
  ref: '',
  months: MONTHS.map(() => ({ tMaxC: 0, tMinC: 0, rainMm: 0 })),
  wetMonths: [],
  source: '',
  verifiedOn: today(),
});

function ClimateTab() {
  const [rows, setRows] = useState<Climate[] | null>(null);
  const [editing, setEditing] = useState<{ value: Climate; isNew: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      apiFetch<{ profiles: Climate[] }>('/api/v1/admin/geography/climate').then(
        (r) => setRows(r.profiles),
        (e) => toast.error(message(e)),
      ),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    setError(null);
    try {
      const v = editing.value;
      await apiFetch('/api/v1/admin/geography/climate', {
        method: 'PUT',
        body: JSON.stringify({ ...v, validUntil: v.validUntil || undefined }),
      });
      toast.success('Climate profile saved.');
      setEditing(null);
      await load();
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

  async function remove(c: Climate) {
    try {
      await apiFetch(`/api/v1/admin/geography/climate?scope=${c.scope}&ref=${c.ref}`, {
        method: 'DELETE',
      });
      toast.success('Climate profile deleted.');
      setEditing(null);
      await load();
    } catch (err) {
      toast.error(message(err));
    }
  }

  const setMonth = (i: number, key: keyof Month, raw: string) =>
    setEditing(
      (cur) =>
        cur && {
          ...cur,
          value: {
            ...cur.value,
            months: cur.value.months.map((m, at) =>
              at === i ? { ...m, [key]: raw === '' || raw === '-' ? 0 : Number(raw) } : m,
            ),
          },
        },
    );

  if (!rows) return <Skeleton className="h-48 w-full" />;
  const v = editing?.value;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Typical monthly weather for a place, entered from a source you trust. Without a profile
          the engine treats weather as unknown and never guesses it.
        </p>
        <Button
          variant="gradient"
          onClick={() => {
            setError(null);
            setEditing({ value: blankClimate(), isNew: true });
          }}
        >
          <Plus /> Add climate profile
        </Button>
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={Database} title="No climate profiles yet">
          Add the first one for an airport or a country.
        </EmptyState>
      ) : (
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Place</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Verified</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((c) => (
                <TableRow key={`${c.scope}:${c.ref}`}>
                  <TableCell>
                    <span className="font-semibold">{c.ref}</span>{' '}
                    <span className="text-xs text-muted-foreground">
                      {c.scope === 'airport' ? 'airport' : 'country'}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-normal">{c.source}</TableCell>
                  <TableCell>{c.verifiedOn}</TableCell>
                  <TableCell>
                    <Freshness validUntil={c.validUntil} />
                  </TableCell>
                  <TableCell>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Edit climate for ${c.ref}`}
                      onClick={() => {
                        setError(null);
                        setEditing({ value: structuredClone(c), isNew: false });
                      }}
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

      {editing && v && (
        <Sheet open onOpenChange={(o) => !o && setEditing(null)}>
          <SheetContent className="sm:max-w-2xl">
            <SheetHeader>
              <SheetTitle>
                {editing.isNew ? 'Add climate profile' : `Edit climate for ${v.ref}`}
              </SheetTitle>
              <SheetDescription>
                Enter figures from a source you can name. Do not estimate.
              </SheetDescription>
            </SheetHeader>
            <form onSubmit={save} className="flex min-h-0 flex-1 flex-col">
              <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
                {error && (
                  <Alert variant="destructive">
                    <p>{error}</p>
                  </Alert>
                )}
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Applies to">
                    {({ id }) => (
                      <Select
                        value={v.scope}
                        disabled={!editing.isNew}
                        onValueChange={(s) =>
                          setEditing({ ...editing, value: { ...v, scope: s as Climate['scope'] } })
                        }
                      >
                        <SelectTrigger id={id} className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="airport">One airport</SelectItem>
                          <SelectItem value="country">A whole country</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  </Field>
                  <Field
                    label={v.scope === 'airport' ? 'Airport code' : 'Country code'}
                    hint={
                      v.scope === 'airport' ? 'Three letters, like DEL.' : 'Two letters, like IN.'
                    }
                  >
                    {({ id }) => (
                      <Input
                        id={id}
                        value={v.ref}
                        disabled={!editing.isNew}
                        maxLength={3}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            value: { ...v, ref: e.target.value.toUpperCase() },
                          })
                        }
                      />
                    )}
                  </Field>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs text-muted-foreground">
                        <th className="py-1 pr-2 font-semibold">Month</th>
                        <th className="px-1 font-semibold">High °C</th>
                        <th className="px-1 font-semibold">Low °C</th>
                        <th className="px-1 font-semibold">Rain mm</th>
                        <th className="px-1 font-semibold">Wet season</th>
                      </tr>
                    </thead>
                    <tbody>
                      {v.months.map((m, i) => (
                        <tr key={MONTHS[i]}>
                          <td className="py-1 pr-2 font-semibold">{MONTHS[i]}</td>
                          {(['tMaxC', 'tMinC', 'rainMm'] as const).map((k) => (
                            <td key={k} className="px-1 py-1">
                              <Input
                                aria-label={`${MONTHS[i]} ${k === 'tMaxC' ? 'high' : k === 'tMinC' ? 'low' : 'rain'}`}
                                inputMode="decimal"
                                className="h-9 w-20"
                                value={m[k]}
                                onChange={(e) => setMonth(i, k, e.target.value)}
                              />
                            </td>
                          ))}
                          <td className="px-1 py-1">
                            <input
                              type="checkbox"
                              className="size-4 accent-primary"
                              aria-label={`${MONTHS[i]} is in the wet season`}
                              checked={v.wetMonths.includes(i + 1)}
                              onChange={(e) =>
                                setEditing({
                                  ...editing,
                                  value: {
                                    ...v,
                                    wetMonths: e.target.checked
                                      ? [...v.wetMonths, i + 1].sort((a, b) => a - b)
                                      : v.wetMonths.filter((x) => x !== i + 1),
                                  },
                                })
                              }
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <Field label="Where the figures came from">
                  {({ id }) => (
                    <Input
                      id={id}
                      value={v.source}
                      maxLength={200}
                      onChange={(e) =>
                        setEditing({ ...editing, value: { ...v, source: e.target.value } })
                      }
                      placeholder="Name the publication or dataset"
                    />
                  )}
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Checked on">
                    {({ id }) => (
                      <Input
                        id={id}
                        type="date"
                        value={v.verifiedOn}
                        onChange={(e) =>
                          setEditing({ ...editing, value: { ...v, verifiedOn: e.target.value } })
                        }
                      />
                    )}
                  </Field>
                  <Field
                    label="Trust until"
                    hint="After this date the engine treats the figures as unknown."
                  >
                    {({ id }) => (
                      <Input
                        id={id}
                        type="date"
                        value={v.validUntil ?? ''}
                        onChange={(e) =>
                          setEditing({ ...editing, value: { ...v, validUntil: e.target.value } })
                        }
                      />
                    )}
                  </Field>
                </div>
              </div>
              <SheetFooter>
                {!editing.isNew && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="mr-auto text-destructive"
                    onClick={() => remove(v)}
                  >
                    <Trash2 /> Delete
                  </Button>
                )}
                <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="gradient" disabled={busy}>
                  Save profile
                </Button>
              </SheetFooter>
            </form>
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}

// ---------------- Plugs and voltage ----------------

const blankElectrical = (): Electrical => ({
  country: '',
  plugTypes: [],
  voltageV: 230,
  source: '',
  verifiedOn: today(),
});

function ElectricalTab() {
  const [rows, setRows] = useState<Electrical[] | null>(null);
  const [editing, setEditing] = useState<{ value: Electrical; isNew: boolean } | null>(null);
  const [plugs, setPlugs] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      apiFetch<{ profiles: Electrical[] }>('/api/v1/admin/geography/electrical').then(
        (r) => setRows(r.profiles),
        (e) => toast.error(message(e)),
      ),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const open = (value: Electrical, isNew: boolean) => {
    setError(null);
    setPlugs(value.plugTypes.join(', '));
    setEditing({ value, isNew });
  };

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    setError(null);
    try {
      const v = editing.value;
      await apiFetch('/api/v1/admin/geography/electrical', {
        method: 'PUT',
        body: JSON.stringify({
          ...v,
          plugTypes: plugs
            .split(/[,\s]+/)
            .map((p) => p.trim().toUpperCase())
            .filter(Boolean),
          frequencyHz: v.frequencyHz || undefined,
          validUntil: v.validUntil || undefined,
        }),
      });
      toast.success('Plug and voltage profile saved.');
      setEditing(null);
      await load();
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

  async function remove(c: Electrical) {
    try {
      await apiFetch(`/api/v1/admin/geography/electrical?country=${c.country}`, {
        method: 'DELETE',
      });
      toast.success('Profile deleted.');
      setEditing(null);
      await load();
    } catch (err) {
      toast.error(message(err));
    }
  }

  if (!rows) return <Skeleton className="h-48 w-full" />;
  const v = editing?.value;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Plug types and voltage by country, so “bring an adapter” is only ever suggested from a
          checked source.
        </p>
        <Button variant="gradient" onClick={() => open(blankElectrical(), true)}>
          <Plus /> Add country
        </Button>
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={Database} title="No plug and voltage profiles yet">
          Add the first country to get started.
        </EmptyState>
      ) : (
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Country</TableHead>
                <TableHead>Plugs</TableHead>
                <TableHead>Voltage</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((c) => (
                <TableRow key={c.country}>
                  <TableCell className="font-semibold">{c.country}</TableCell>
                  <TableCell>{c.plugTypes.join(', ')}</TableCell>
                  <TableCell>{c.voltageV} V</TableCell>
                  <TableCell className="whitespace-normal">{c.source}</TableCell>
                  <TableCell>
                    <Freshness validUntil={c.validUntil} />
                  </TableCell>
                  <TableCell>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Edit plugs for ${c.country}`}
                      onClick={() => open(structuredClone(c), false)}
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

      {editing && v && (
        <Sheet open onOpenChange={(o) => !o && setEditing(null)}>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>{editing.isNew ? 'Add country' : `Edit ${v.country}`}</SheetTitle>
              <SheetDescription>Enter figures from a source you can name.</SheetDescription>
            </SheetHeader>
            <form onSubmit={save} className="flex min-h-0 flex-1 flex-col">
              <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
                {error && (
                  <Alert variant="destructive">
                    <p>{error}</p>
                  </Alert>
                )}
                <Field label="Country code" hint="Two letters, like TH.">
                  {({ id }) => (
                    <Input
                      id={id}
                      value={v.country}
                      maxLength={2}
                      disabled={!editing.isNew}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          value: { ...v, country: e.target.value.toUpperCase() },
                        })
                      }
                    />
                  )}
                </Field>
                <Field label="Plug types" hint="Letters, separated by commas. For example C, G.">
                  {({ id }) => (
                    <Input id={id} value={plugs} onChange={(e) => setPlugs(e.target.value)} />
                  )}
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Voltage (V)">
                    {({ id }) => (
                      <Input
                        id={id}
                        inputMode="numeric"
                        value={v.voltageV}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            value: { ...v, voltageV: Number(e.target.value) || 0 },
                          })
                        }
                      />
                    )}
                  </Field>
                  <Field label="Frequency (Hz)" hint="Optional.">
                    {({ id }) => (
                      <Input
                        id={id}
                        inputMode="numeric"
                        value={v.frequencyHz ?? ''}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            value: {
                              ...v,
                              frequencyHz: Number(e.target.value) || undefined,
                            } as Electrical,
                          })
                        }
                      />
                    )}
                  </Field>
                </div>
                <Field label="Where the figures came from">
                  {({ id }) => (
                    <Input
                      id={id}
                      value={v.source}
                      maxLength={200}
                      onChange={(e) =>
                        setEditing({ ...editing, value: { ...v, source: e.target.value } })
                      }
                    />
                  )}
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Checked on">
                    {({ id }) => (
                      <Input
                        id={id}
                        type="date"
                        value={v.verifiedOn}
                        onChange={(e) =>
                          setEditing({ ...editing, value: { ...v, verifiedOn: e.target.value } })
                        }
                      />
                    )}
                  </Field>
                  <Field label="Trust until" hint="After this date the figures count as unknown.">
                    {({ id }) => (
                      <Input
                        id={id}
                        type="date"
                        value={v.validUntil ?? ''}
                        onChange={(e) =>
                          setEditing({ ...editing, value: { ...v, validUntil: e.target.value } })
                        }
                      />
                    )}
                  </Field>
                </div>
              </div>
              <SheetFooter>
                {!editing.isNew && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="mr-auto text-destructive"
                    onClick={() => remove(v)}
                  >
                    <Trash2 /> Delete
                  </Button>
                )}
                <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="gradient" disabled={busy}>
                  Save profile
                </Button>
              </SheetFooter>
            </form>
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}

export function GeographyView() {
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Places and climate data"
        description="The reference data behind destination-aware packing. Airports and countries come from open datasets. Climate and plug details are entered by the team, with a source and a trust-until date."
      />
      <Tabs defaultValue="browse">
        <TabsList>
          <TabsTrigger value="browse">Browse data</TabsTrigger>
          <TabsTrigger value="quality">Data checks</TabsTrigger>
          <TabsTrigger value="reference">Sources</TabsTrigger>
          <TabsTrigger value="climate">Climate</TabsTrigger>
          <TabsTrigger value="electrical">Plugs and voltage</TabsTrigger>
        </TabsList>
        <TabsContent value="browse">
          <BrowseTab />
        </TabsContent>
        <TabsContent value="quality">
          <QualityTab />
        </TabsContent>
        <TabsContent value="reference">
          <ReferenceTab />
        </TabsContent>
        <TabsContent value="climate">
          <ClimateTab />
        </TabsContent>
        <TabsContent value="electrical">
          <ElectricalTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
