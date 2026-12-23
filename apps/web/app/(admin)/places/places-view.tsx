'use client';

import {
  CircleAlert,
  Coffee,
  Hotel,
  Landmark,
  LayoutGrid,
  LoaderCircle,
  MapPinned,
  Pencil,
  Plus,
  Search,
  type LucideIcon,
} from 'lucide-react';
import {
  PLACE_KINDS,
  PLACE_STATUSES,
  PRICE_TIERS,
  type Page,
  type PlaceDto,
  type PlaceKind,
  type PlaceStatus,
} from '@izhinga/contracts';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/empty-state';
import { Field } from '@/components/field';
import { PageHeader } from '@/components/page-header';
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
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { apiFetch, ClientApiError } from '@/lib/client';
import { KIND_LABEL, KIND_LABEL_PLURAL, STATUS_LABEL, TIER_LABEL } from '@/lib/labels';

type Form = {
  kind: PlaceKind;
  name: string;
  city: string;
  locality: string;
  address: string;
  airportCode: string;
  zone: string;
  priceTier: string;
  category: string;
  averageSpendInr: string;
  signatureItem: string;
  hoursNote: string;
  insight: string;
  verifiedOn: string;
  status: PlaceStatus;
};

const KIND_ICON: Record<PlaceKind, LucideIcon> = { hotel: Hotel, cafe: Coffee, poi: Landmark };

const blank = (kind: PlaceKind): Form => ({
  kind,
  name: '',
  city: '',
  locality: '',
  address: '',
  airportCode: '',
  zone: '',
  priceTier: '',
  category: '',
  averageSpendInr: '',
  signatureItem: '',
  hoursNote: '',
  insight: '',
  verifiedOn: '',
  status: 'draft',
});

const fromDto = (p: PlaceDto): Form => ({
  kind: p.kind,
  name: p.name,
  city: p.city,
  locality: p.locality ?? '',
  address: p.address ?? '',
  airportCode: p.airportCode ?? '',
  zone: p.zone ?? '',
  priceTier: p.priceTier ?? '',
  category: p.category ?? '',
  averageSpendInr: p.averageSpendInr === undefined ? '' : String(p.averageSpendInr),
  signatureItem: p.signatureItem ?? '',
  hoursNote: p.hoursNote ?? '',
  insight: p.insight ?? '',
  verifiedOn: p.verifiedOn ?? '',
  status: p.status,
});

/** Empty fields are sent as empty strings, which the API treats as "not provided". */
function toPayload(f: Form) {
  return {
    kind: f.kind,
    name: f.name.trim(),
    city: f.city.trim(),
    locality: f.locality.trim(),
    address: f.address.trim(),
    airportCode: f.airportCode.trim(),
    zone: f.zone.trim(),
    ...(f.kind === 'hotel' && f.priceTier ? { priceTier: f.priceTier } : {}),
    category: f.category.trim(),
    ...(f.averageSpendInr.trim() ? { averageSpendInr: Number(f.averageSpendInr) } : {}),
    signatureItem: f.signatureItem.trim(),
    hoursNote: f.hoursNote.trim(),
    insight: f.insight.trim(),
    ...(f.verifiedOn ? { verifiedOn: f.verifiedOn } : {}),
    status: f.status,
  };
}

const STATUS_VARIANT = { published: 'success', draft: 'warning', archived: 'muted' } as const;

const fmtDate = (d: string) =>
  new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(d));

export function PlacesView() {
  const params = useSearchParams();
  const initialKind = PLACE_KINDS.find((k) => k === params.get('kind')) ?? 'all';

  const [kind, setKind] = useState<PlaceKind | 'all'>(initialKind);
  const [status, setStatus] = useState<PlaceStatus | 'all'>('all');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [items, setItems] = useState<PlaceDto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ place: PlaceDto | null } | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(
    async (after?: string | null) => {
      const ticket = ++latest.current;
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ limit: '25' });
        if (kind !== 'all') qs.set('kind', kind);
        if (status !== 'all') qs.set('status', status);
        if (q) qs.set('q', q);
        if (after) qs.set('cursor', after);
        const page = await apiFetch<Page<PlaceDto>>(`/api/v1/admin/places?${qs}`);
        if (ticket !== latest.current) return;
        setItems((prev) => (after ? [...prev, ...page.items] : page.items));
        setCursor(page.nextCursor);
      } catch (e) {
        if (ticket === latest.current) {
          setError(e instanceof Error ? e.message : 'Could not load places.');
        }
      } finally {
        if (ticket === latest.current) setLoading(false);
      }
    },
    [kind, status, q],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const closeDrawer = useCallback(() => setEditing(null), []);
  const filtered = kind !== 'all' || status !== 'all' || q !== '';
  const firstLoad = loading && items.length === 0;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Hotels, cafés and places"
        description="Add what your team has checked in person. Travellers only see entries marked as published."
        action={
          <Button variant="gradient" onClick={() => setEditing({ place: null })}>
            <Plus /> Add a place
          </Button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={kind} onValueChange={(v) => setKind(v as PlaceKind | 'all')}>
          <TabsList aria-label="Type">
            <TabsTrigger value="all" aria-controls="places-results">
              <LayoutGrid /> All
            </TabsTrigger>
            {PLACE_KINDS.map((k) => {
              const Icon = KIND_ICON[k];
              return (
                <TabsTrigger key={k} value={k} aria-controls="places-results">
                  <Icon /> {KIND_LABEL_PLURAL[k]}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </Tabs>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Search places"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, city or area"
              className="w-64 pl-9"
            />
          </div>
          <Select value={status} onValueChange={(v) => setStatus(v as PlaceStatus | 'all')}>
            <SelectTrigger aria-label="Status" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {PLACE_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {STATUS_LABEL[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {error && (
        <Alert variant="destructive">
          <CircleAlert />
          <span className="flex-1">{error}</span>
          <Button size="sm" variant="outline" onClick={() => load()}>
            Try again
          </Button>
        </Alert>
      )}

      <Card id="places-results" className="overflow-hidden">
        {!loading && !error && items.length === 0 ? (
          filtered ? (
            <EmptyState icon={Search} title="Nothing matches">
              Try a different search, or clear the type and status filters.
            </EmptyState>
          ) : (
            <EmptyState
              icon={MapPinned}
              title="No places yet"
              action={
                <Button variant="gradient" onClick={() => setEditing({ place: null })}>
                  <Plus /> Add the first place
                </Button>
              }
            >
              Add a hotel, café or place of interest your team has checked. Keep it as a draft until
              the details are verified.
            </EmptyState>
          )
        ) : (
          <Table className="min-w-[56rem]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Airport</TableHead>
                <TableHead>Details</TableHead>
                <TableHead>Last verified</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {firstLoad
                ? Array.from({ length: 6 }, (_, i) => (
                    <TableRow key={i} className="hover:bg-transparent">
                      {Array.from({ length: 7 }, (_, j) => (
                        <TableCell key={j}>
                          <Skeleton className="h-4 w-full max-w-28" />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                : items.map((p) => {
                    const Icon = KIND_ICON[p.kind];
                    return (
                      <TableRow key={p.id}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
                              <Icon className="size-4" strokeWidth={1.75} />
                            </span>
                            <span className="min-w-0">
                              <span className="block truncate font-semibold">{p.name}</span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {[p.locality, p.city].filter(Boolean).join(', ')}
                              </span>
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>{KIND_LABEL[p.kind]}</TableCell>
                        <TableCell>
                          {p.airportCode ? (
                            <>
                              <span className="font-semibold">{p.airportCode}</span>
                              {p.zone && (
                                <span className="block text-xs text-muted-foreground">
                                  {p.zone}
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-muted-foreground">None</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {p.kind === 'hotel' && p.priceTier ? TIER_LABEL[p.priceTier] : p.category}
                          {p.averageSpendInr !== undefined && (
                            <span className="block text-xs text-muted-foreground">
                              About ₹{p.averageSpendInr.toLocaleString('en-IN')} per person
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {p.verifiedOn ? (
                            <time dateTime={p.verifiedOn}>{fmtDate(p.verifiedOn)}</time>
                          ) : (
                            <span className="text-muted-foreground">Not verified</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={STATUS_VARIANT[p.status]} dot>
                            {STATUS_LABEL[p.status]}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setEditing({ place: p })}
                            aria-label={`Edit ${p.name}`}
                          >
                            <Pencil /> Edit
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
            </TableBody>
          </Table>
        )}
      </Card>

      {cursor && (
        <div className="flex justify-center">
          <Button variant="outline" disabled={loading} onClick={() => load(cursor)}>
            {loading ? 'Loading…' : 'Load more'}
          </Button>
        </div>
      )}

      {editing && (
        <PlaceDrawer
          place={editing.place}
          defaultKind={kind === 'all' ? 'hotel' : kind}
          onClose={closeDrawer}
          onSaved={(name, isNew) => {
            setEditing(null);
            toast.success(isNew ? `Added ${name}` : `Saved changes to ${name}`);
            void load();
          }}
        />
      )}
    </div>
  );
}

function PlaceDrawer({
  place,
  defaultKind,
  onClose,
  onSaved,
}: {
  place: PlaceDto | null;
  defaultKind: PlaceKind;
  onClose: () => void;
  onSaved: (name: string, isNew: boolean) => void;
}) {
  const [form, setForm] = useState<Form>(place ? fromDto(place) : blank(defaultKind));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    try {
      const payload = toPayload(form);
      if (place) {
        await apiFetch(`/api/v1/admin/places/${place.id}`, {
          method: 'PUT',
          body: JSON.stringify({ ...payload, expectedVersion: place.version }),
        });
      } else {
        await apiFetch('/api/v1/admin/places', { method: 'POST', body: JSON.stringify(payload) });
      }
      onSaved(payload.name, !place);
    } catch (err) {
      if (err instanceof ClientApiError) {
        setErrors(err.fieldErrors);
        setFormError(err.message);
      } else setFormError('Could not save. Try again.');
      setBusy(false);
    }
  }

  const isHotel = form.kind === 'hotel';
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{place ? `Edit ${place.name}` : 'Add a place'}</SheetTitle>
          <SheetDescription>
            Only published places are shown to travellers. Save as a draft until verified.
          </SheetDescription>
        </SheetHeader>
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
            {formError && (
              <Alert variant="destructive">
                <CircleAlert />
                <span>{formError}</span>
              </Alert>
            )}

            <Field label="Type" error={errors.kind}>
              {({ id }) => (
                <Select value={form.kind} onValueChange={(v) => set('kind', v as PlaceKind)}>
                  <SelectTrigger id={id}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PLACE_KINDS.map((k) => (
                      <SelectItem key={k} value={k}>
                        {KIND_LABEL[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label="Name" error={errors.name}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                  required
                  maxLength={120}
                  value={form.name}
                  onChange={(e) => set('name', e.target.value)}
                />
              )}
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="City" error={errors.city}>
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    required
                    maxLength={80}
                    value={form.city}
                    onChange={(e) => set('city', e.target.value)}
                  />
                )}
              </Field>
              <Field label="Area" hint="Locality or neighbourhood" error={errors.locality}>
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    maxLength={80}
                    value={form.locality}
                    onChange={(e) => set('locality', e.target.value)}
                  />
                )}
              </Field>
            </div>
            <Field label="Address" error={errors.address}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                  maxLength={200}
                  value={form.address}
                  onChange={(e) => set('address', e.target.value)}
                />
              )}
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field
                label="Airport code"
                hint="Only for airport outlets, such as DEL"
                error={errors.airportCode}
              >
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    maxLength={3}
                    value={form.airportCode}
                    onChange={(e) => set('airportCode', e.target.value.toUpperCase())}
                  />
                )}
              </Field>
              <Field label="Terminal or zone" hint="For example T3, level 2" error={errors.zone}>
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    maxLength={80}
                    value={form.zone}
                    onChange={(e) => set('zone', e.target.value)}
                  />
                )}
              </Field>
            </div>
            {isHotel ? (
              <Field label="Price tier" error={errors.priceTier}>
                {({ id }) => (
                  <Select
                    value={form.priceTier || 'none'}
                    onValueChange={(v) => set('priceTier', v === 'none' ? '' : v)}
                  >
                    <SelectTrigger id={id}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Not set</SelectItem>
                      {PRICE_TIERS.map((t) => (
                        <SelectItem key={t} value={t}>
                          {TIER_LABEL[t]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </Field>
            ) : (
              <Field label={form.kind === 'cafe' ? 'Cuisine' : 'Category'} error={errors.category}>
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    maxLength={80}
                    value={form.category}
                    onChange={(e) => set('category', e.target.value)}
                  />
                )}
              </Field>
            )}
            <div className="grid grid-cols-2 gap-4">
              <Field label="Average spend (₹)" hint="Per person" error={errors.averageSpendInr}>
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={form.averageSpendInr}
                    onChange={(e) => set('averageSpendInr', e.target.value.replace(/\D/g, ''))}
                  />
                )}
              </Field>
              <Field label="Signature item" hint="Dish or product" error={errors.signatureItem}>
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    maxLength={120}
                    value={form.signatureItem}
                    onChange={(e) => set('signatureItem', e.target.value)}
                  />
                )}
              </Field>
            </div>
            <Field label="Opening hours" hint="As checked by your team" error={errors.hoursNote}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                  maxLength={120}
                  value={form.hoursNote}
                  onChange={(e) => set('hoursNote', e.target.value)}
                />
              )}
            </Field>
            <Field label="Local Guru insight" hint="Up to 500 characters" error={errors.insight}>
              {({ id, describedBy, invalid }) => (
                <Textarea
                  id={id}
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                  maxLength={500}
                  value={form.insight}
                  onChange={(e) => set('insight', e.target.value)}
                />
              )}
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Last verified on" error={errors.verifiedOn}>
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    type="date"
                    value={form.verifiedOn}
                    onChange={(e) => set('verifiedOn', e.target.value)}
                  />
                )}
              </Field>
              <Field label="Status" error={errors.status}>
                {({ id }) => (
                  <Select
                    value={form.status}
                    onValueChange={(v) => set('status', v as PlaceStatus)}
                  >
                    <SelectTrigger id={id}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PLACE_STATUSES.map((s) => (
                        <SelectItem key={s} value={s}>
                          {STATUS_LABEL[s]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </Field>
            </div>
          </div>
          <SheetFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="gradient" disabled={busy}>
              {busy && <LoaderCircle className="animate-spin" />}
              {busy ? 'Saving…' : place ? 'Save changes' : 'Add place'}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
