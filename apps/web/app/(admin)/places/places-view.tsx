'use client';

import {
  Ban,
  BadgeCheck,
  Check,
  CircleAlert,
  Compass,
  ImagePlus,
  LayoutGrid,
  LoaderCircle,
  MapPin,
  MapPinned,
  Plus,
  Search,
  Tag,
  type LucideIcon,
} from 'lucide-react';
import {
  LOCAL_GURU_KINDS,
  PLACE_KINDS,
  PLACE_STATUSES,
  type Page,
  type PlaceDto,
  type PlaceImageDto,
  type PlaceKind,
  type PlaceStatus,
} from '@izhinga/contracts';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/empty-state';
import { Combobox, type ComboOption } from '@/components/combobox';
import { Field } from '@/components/field';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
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
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { apiFetch, ClientApiError } from '@/lib/client';
import { cn } from '@/lib/utils';
import { PlaceCard, PlaceCardSkeleton, KIND_ICON, KIND_TINT } from './place-card';
import { KindPicker, StatusPicker } from './place-pickers';
import { PlacePhotos, uploadPlacePhoto } from './place-photos';
import { KIND_LABEL, KIND_LABEL_PLURAL, STATUS_LABEL } from '@/lib/labels';

type Form = {
  kind: PlaceKind;
  name: string;
  country: string;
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
  whatToEat: string;
  whatNotToEat: string;
  verifiedOn: string;
  status: PlaceStatus;
};

const blank = (kind: PlaceKind): Form => ({
  kind,
  name: '',
  country: '',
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
  whatToEat: '',
  whatNotToEat: '',
  verifiedOn: '',
  status: 'draft',
});

const fromDto = (p: PlaceDto): Form => ({
  kind: p.kind,
  name: p.name,
  country: p.country ?? '',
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
  whatToEat: p.whatToEat ?? '',
  whatNotToEat: p.whatNotToEat ?? '',
  verifiedOn: p.verifiedOn ?? '',
  status: p.status,
});

/** Empty fields are sent as empty strings, which the API treats as "not provided". */
function toPayload(f: Form) {
  return {
    kind: f.kind,
    name: f.name.trim(),
    country: f.country,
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
    whatToEat: f.whatToEat.trim(),
    whatNotToEat: f.whatNotToEat.trim(),
    ...(f.verifiedOn ? { verifiedOn: f.verifiedOn } : {}),
    status: f.status,
  };
}

function Section({
  icon: Icon,
  title,
  hint,
  children,
}: {
  icon: LucideIcon;
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 shadow-xs">
      <div className="flex items-center gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-secondary text-primary">
          <Icon className="size-4" strokeWidth={1.75} />
        </span>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold leading-tight">{title}</h3>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

type AirportChoice = { iata: string; name: string; city?: string; size?: string };

export function PlacesView() {
  const params = useSearchParams();
  const initialKind = LOCAL_GURU_KINDS.find((k) => k === params.get('kind')) ?? 'all';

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
        title="Cafés, shops and places"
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
            {LOCAL_GURU_KINDS.map((k) => {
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

      <div id="places-results">
        {!loading && !error && items.length === 0 ? (
          <Card>
            {filtered ? (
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
                Add a café, shop, place of interest or lounge your team has checked. Keep it as a
                draft until the details are verified.
              </EmptyState>
            )}
          </Card>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {firstLoad
              ? Array.from({ length: 6 }, (_, i) => <PlaceCardSkeleton key={i} />)
              : items.map((p) => (
                  <PlaceCard key={p.id} place={p} onEdit={() => setEditing({ place: p })} />
                ))}
          </ul>
        )}
      </div>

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
          defaultKind={kind === 'all' ? 'cafe' : kind}
          onClose={closeDrawer}
          onSaved={(name, isNew) => {
            setEditing(null);
            toast.success(isNew ? `Added ${name}` : `Saved changes to ${name}`);
            void load();
          }}
          onAddedAnother={(name) => {
            toast.success(`Added ${name}. Add the next one.`);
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
  onAddedAnother,
}: {
  place: PlaceDto | null;
  defaultKind: PlaceKind;
  onClose: () => void;
  onSaved: (name: string, isNew: boolean) => void;
  onAddedAnother: (name: string) => void;
}) {
  const [form, setForm] = useState<Form>(place ? fromDto(place) : blank(defaultKind));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const [countries, setCountries] = useState<Array<{ code: string; name: string }>>([]);
  const [airports, setAirports] = useState<AirportChoice[]>([]);
  const [airportsBusy, setAirportsBusy] = useState(false);
  const [images, setImages] = useState<PlaceImageDto[]>(place?.images ?? []);
  const [pending, setPending] = useState<File[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    apiFetch<{ countries: Array<{ code: string; name: string }> }>(
      '/api/v1/admin/geography/countries',
    )
      .then((r) => setCountries(r.countries.map(({ code, name }) => ({ code, name }))))
      .catch(() => undefined);
  }, []);

  // The airports of the chosen country. The city only decides which come first, so typing a city
  // never reloads the list.
  useEffect(() => {
    if (!form.country) {
      setAirports([]);
      return;
    }
    let live = true;
    setAirportsBusy(true);
    apiFetch<{ airports: AirportChoice[] }>(
      `/api/v1/admin/geography/airports-in?country=${form.country}`,
    )
      .then((r) => live && setAirports(r.airports))
      .catch(() => live && setAirports([]))
      .finally(() => live && setAirportsBusy(false));
    return () => {
      live = false;
    };
  }, [form.country]);

  function changeCountry(code: string) {
    // A different country has different airports, so a chosen airport no longer applies.
    setForm((f) => ({ ...f, country: code, airportCode: code === f.country ? f.airportCode : '' }));
  }

  async function save(addAnother: boolean) {
    setBusy(true);
    setErrors({});
    setFormError(null);
    try {
      const payload = toPayload(form);
      let saved: PlaceDto | undefined;
      if (place) {
        await apiFetch(`/api/v1/admin/places/${place.id}`, {
          method: 'PUT',
          body: JSON.stringify({ ...payload, expectedVersion: place.version }),
        });
      } else {
        saved = (
          await apiFetch<{ place: PlaceDto }>('/api/v1/admin/places', {
            method: 'POST',
            body: JSON.stringify(payload),
          })
        ).place;
      }
      let failed = 0;
      if (saved) {
        for (const file of pending) {
          try {
            await uploadPlacePhoto(saved.id, file);
          } catch {
            failed += 1;
          }
        }
      }
      if (failed > 0) {
        toast.error(
          `${payload.name} was saved, but ${failed} photo${failed === 1 ? '' : 's'} could not be uploaded. Open the place to add ${failed === 1 ? 'it' : 'them'} again.`,
        );
      }
      if (addAnother && !place) {
        onAddedAnother(payload.name);
        // The next outlet is usually in the same place, so the location and status are kept.
        setForm((f) => ({
          ...blank(f.kind),
          country: f.country,
          city: f.city,
          locality: f.locality,
          airportCode: f.airportCode,
          status: f.status,
          verifiedOn: f.verifiedOn,
        }));
        setPending([]);
        setImages([]);
        setBusy(false);
        scrollRef.current?.scrollTo({ top: 0 });
        formRef.current?.querySelector<HTMLInputElement>('[name="place-name"]')?.focus();
        return;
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

  function submit(e: FormEvent) {
    e.preventDefault();
    void save(false);
  }

  // Airports in the typed city come first; the saved one stays selectable if it is not in the list.
  const cityText = form.city.trim().toLowerCase();
  const inCity = (a: AirportChoice) =>
    cityText !== '' &&
    ((a.city ?? '').toLowerCase().includes(cityText) || a.name.toLowerCase().includes(cityText));
  const airportOptions: ComboOption[] = [
    ...(form.airportCode && !airports.some((a) => a.iata === form.airportCode)
      ? [{ value: form.airportCode, badge: form.airportCode, label: 'Saved airport' }]
      : []),
    ...[...airports]
      .sort((a, b) => Number(inCity(b)) - Number(inCity(a)))
      .map((a) => ({
        value: a.iata,
        badge: a.iata,
        label: a.name,
        ...(a.city ? { description: a.city } : {}),
      })),
  ];

  const HeaderIcon = KIND_ICON[form.kind];
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="sm:max-w-[38rem]">
        <SheetHeader className="flex-row items-center gap-3.5">
          <span
            className={cn(
              'grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br shadow-xs transition-colors',
              KIND_TINT[form.kind],
            )}
          >
            <HeaderIcon className="size-5" strokeWidth={1.75} />
          </span>
          <div className="min-w-0">
            <SheetTitle className="truncate">
              {place ? `Edit ${place.name}` : `Add a ${KIND_LABEL[form.kind].toLowerCase()}`}
            </SheetTitle>
            <SheetDescription>
              Only published places reach the app. Keep it as a draft until you have checked it.
            </SheetDescription>
          </div>
        </SheetHeader>
        <form ref={formRef} onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <div
            ref={scrollRef}
            className="flex flex-1 flex-col gap-4 overflow-y-auto bg-secondary/40 px-5 py-4"
          >
            {formError && (
              <Alert variant="destructive">
                <CircleAlert />
                <span>{formError}</span>
              </Alert>
            )}

            <Section
              icon={Tag}
              title="What it is"
              hint="Pick the type, then give it the name travellers know"
            >
              <KindPicker
                value={form.kind}
                kinds={form.kind === 'hotel' ? PLACE_KINDS : LOCAL_GURU_KINDS}
                onChange={(k) => set('kind', k)}
              />
              <Field label="Name" error={errors.name}>
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    required
                    name="place-name"
                    maxLength={120}
                    value={form.name}
                    onChange={(e) => set('name', e.target.value)}
                  />
                )}
              </Field>
            </Section>
            <Section
              icon={MapPin}
              title="Where it is"
              hint="Choose the country and city to see its airports"
            >
              <div className="grid grid-cols-2 gap-4">
                <Field label="Country" error={errors.country}>
                  {({ id, describedBy, invalid }) => (
                    <Combobox
                      id={id}
                      value={form.country}
                      options={countries.map((c) => ({
                        value: c.code,
                        label: c.name,
                        hint: c.code,
                      }))}
                      onChange={changeCountry}
                      placeholder="Choose a country"
                      searchPlaceholder="Search countries"
                      emptyText="No country matches"
                      clearLabel="No country"
                      invalid={invalid}
                      describedBy={describedBy}
                    />
                  )}
                </Field>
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
              </div>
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
              <Field
                label="Airport"
                hint={
                  !form.country && !form.airportCode
                    ? 'Choose a country first. Only for outlets inside an airport'
                    : airportsBusy
                      ? 'Looking for airports…'
                      : airportOptions.length === 0
                        ? 'No airport found for this country'
                        : cityText && airports.some(inCity)
                          ? 'Airports in this city are listed first. Only for outlets inside an airport'
                          : 'Search by code, name or city. Only for outlets inside an airport'
                }
                error={errors.airportCode}
              >
                {({ id, describedBy, invalid }) => (
                  <Combobox
                    id={id}
                    value={form.airportCode}
                    options={airportOptions}
                    disabled={!form.country && !form.airportCode}
                    placeholder={airportsBusy ? 'Looking for airports…' : 'Not at an airport'}
                    searchPlaceholder="Search airport code, name or city"
                    emptyText="No airport matches"
                    clearLabel="Not at an airport"
                    invalid={invalid}
                    describedBy={describedBy}
                    onChange={(code) => {
                      const chosen = airports.find((a) => a.iata === code);
                      setForm((f) => ({
                        ...f,
                        airportCode: code,
                        city: f.city.trim() ? f.city : (chosen?.city ?? f.city),
                      }));
                    }}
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
            </Section>
            <Section icon={Compass} title="Local Guru" hint="Your team’s first-hand advice">
              <Field
                label={
                  <span className="inline-flex items-center gap-1.5">
                    <Check className="size-4 text-success" /> What to eat
                  </span>
                }
                hint="Dishes and drinks worth trying. Up to 1,500 characters"
                error={errors.whatToEat}
              >
                {({ id, describedBy, invalid }) => (
                  <Textarea
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    rows={4}
                    maxLength={1500}
                    className="border-success/40 bg-success/5"
                    value={form.whatToEat}
                    onChange={(e) => set('whatToEat', e.target.value)}
                  />
                )}
              </Field>
              <Field
                label={
                  <span className="inline-flex items-center gap-1.5">
                    <Ban className="size-4 text-destructive" /> What not to eat
                  </span>
                }
                hint="Dishes to skip, or food to avoid here. Up to 1,500 characters"
                error={errors.whatNotToEat}
              >
                {({ id, describedBy, invalid }) => (
                  <Textarea
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    rows={4}
                    maxLength={1500}
                    className="border-destructive/30 bg-destructive/5"
                    value={form.whatNotToEat}
                    onChange={(e) => set('whatNotToEat', e.target.value)}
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
            </Section>
            <Section
              icon={ImagePlus}
              title="Photos"
              hint="A good cover photo makes the place stand out"
            >
              <PlacePhotos
                placeId={place?.id ?? null}
                images={images}
                onImages={setImages}
                pending={pending}
                onPending={setPending}
              />
            </Section>
            <Section
              icon={BadgeCheck}
              title="Checked and published"
              hint="Only published places reach the app"
            >
              <div className="max-w-48">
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
              </div>
              <Field label="Status" error={errors.status}>
                {() => (
                  <StatusPicker
                    value={form.status}
                    statuses={PLACE_STATUSES}
                    onChange={(v) => set('status', v)}
                  />
                )}
              </Field>
            </Section>
          </div>
          <SheetFooter className="items-center justify-between">
            <p className="hidden text-xs text-muted-foreground sm:block">
              {form.status === 'published'
                ? 'Will be shown to travellers'
                : form.status === 'draft'
                  ? 'Saved as a draft: private'
                  : 'Saved as archived'}
            </p>
            <div className="flex flex-1 justify-end gap-2 sm:flex-none">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              {!place && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void save(true)}
                >
                  <Plus /> Add another
                </Button>
              )}
              <Button type="submit" variant="gradient" disabled={busy}>
                {busy && <LoaderCircle className="animate-spin" />}
                {busy ? 'Saving…' : place ? 'Save changes' : 'Save'}
              </Button>
            </div>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
