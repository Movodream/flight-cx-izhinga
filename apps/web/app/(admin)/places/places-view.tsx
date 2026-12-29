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
  Plane,
  Plus,
  Search,
  Tag,
  Utensils,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  LOCAL_GURU_KINDS,
  PLACE_KINDS,
  SHOP_CATEGORY_OTHER,
  PLACE_STATUSES,
  type CuisineDto,
  type PagedResult,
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
import { Pagination } from '@/components/pagination';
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
import { PlaceDeleteDialog, PlaceViewDialog } from './place-dialogs';
import { KIND_ICON, KIND_TINT } from './place-meta';
import { PlaceTable } from './place-table';
import { AddAirportDialog } from './airport-dialog';
import { CuisinePicker } from './cuisine-picker';
import { ShopCategoryPicker } from './shop-category-picker';
import { KindPicker } from './place-pickers';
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
  inAirport: boolean;
  latitude: string;
  longitude: string;
  zone: string;
  priceTier: string;
  category: string;
  cuisines: string[];
  rating: string;
  shopCategories: string[];
  shopCategoryOther: string;
  averageSpendInr: string;
  signatureItem: string;
  hoursNote: string;
  description: string;
  insight: string;
  whatToEat: string;
  whatNotToEat: string;
  verifiedOn: string;
};

const blank = (kind: PlaceKind): Form => ({
  kind,
  name: '',
  country: '',
  city: '',
  locality: '',
  address: '',
  airportCode: '',
  inAirport: true,
  latitude: '',
  longitude: '',
  zone: '',
  priceTier: '',
  category: '',
  cuisines: [],
  rating: '',
  shopCategories: [],
  shopCategoryOther: '',
  averageSpendInr: '',
  signatureItem: '',
  hoursNote: '',
  description: '',
  insight: '',
  whatToEat: '',
  whatNotToEat: '',
  verifiedOn: '',
});

const fromDto = (p: PlaceDto): Form => ({
  kind: p.kind,
  name: p.name,
  country: p.country ?? '',
  city: p.city,
  locality: p.locality ?? '',
  address: p.address ?? '',
  airportCode: p.airportCode ?? '',
  inAirport: p.inAirport !== false,
  latitude: p.latitude === undefined ? '' : String(p.latitude),
  longitude: p.longitude === undefined ? '' : String(p.longitude),
  zone: p.zone ?? '',
  priceTier: p.priceTier ?? '',
  category: p.category ?? '',
  cuisines: p.cuisines ?? [],
  rating: p.rating === undefined ? '' : p.rating.toFixed(1),
  shopCategories: p.shopCategories ?? [],
  shopCategoryOther: p.shopCategoryOther ?? '',
  averageSpendInr: p.averageSpendInr === undefined ? '' : String(p.averageSpendInr),
  signatureItem: p.signatureItem ?? '',
  hoursNote: p.hoursNote ?? '',
  description: p.description ?? '',
  insight: p.insight ?? '',
  whatToEat: p.whatToEat ?? '',
  whatNotToEat: p.whatNotToEat ?? '',
  verifiedOn: p.verifiedOn ?? '',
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
    inAirport: f.inAirport,
    // Whatever was typed is sent, so half a position is reported instead of silently dropped.
    ...(f.latitude.trim() ? { latitude: Number(f.latitude) } : {}),
    ...(f.longitude.trim() ? { longitude: Number(f.longitude) } : {}),
    zone: f.zone.trim(),
    ...(f.kind === 'hotel' && f.priceTier ? { priceTier: f.priceTier } : {}),
    category: f.category.trim(),
    // Cuisines belong to cafes; rating to cafes and shops. An empty list clears on an edit.
    ...(f.kind === 'cafe' ? { cuisines: f.cuisines } : {}),
    ...((f.kind === 'cafe' || f.kind === 'shop') && f.rating.trim()
      ? { rating: Number(f.rating) }
      : {}),
    ...(f.kind === 'shop'
      ? {
          shopCategories: f.shopCategories,
          shopCategoryOther: f.shopCategories.includes(SHOP_CATEGORY_OTHER)
            ? f.shopCategoryOther.trim()
            : '',
        }
      : {}),
    ...(f.averageSpendInr.trim() ? { averageSpendInr: Number(f.averageSpendInr) } : {}),
    signatureItem: f.signatureItem.trim(),
    hoursNote: f.hoursNote.trim(),
    description: f.description.trim(),
    insight: f.insight.trim(),
    whatToEat: f.whatToEat.trim(),
    whatNotToEat: f.whatNotToEat.trim(),
    ...(f.verifiedOn ? { verifiedOn: f.verifiedOn } : {}),
    // Saving always publishes: there is no draft step.
    status: 'published' as const,
  };
}

const LAST_KEY = 'places.lastAirport';
type LastAirport = { country: string; airportCode: string; city: string };

function readLast(): LastAirport | null {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null') as Partial<LastAirport> | null;
    return v && v.country && v.airportCode
      ? { country: v.country, airportCode: v.airportCode, city: v.city ?? '' }
      : null;
  } catch {
    return null;
  }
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

function FilterSelect({
  label,
  value,
  onChange,
  all,
  children,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  all: string;
  children: React.ReactNode;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className={cn('w-48', value !== 'all' && 'border-primary')}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{all}</SelectItem>
        {children}
      </SelectContent>
    </Select>
  );
}

type AirportChoice = { iata: string; name: string; city?: string; size?: string };

export function PlacesView() {
  const params = useSearchParams();
  const initialKind = LOCAL_GURU_KINDS.find((k) => k === params.get('kind')) ?? 'all';

  const [kind, setKind] = useState<PlaceKind | 'all'>(initialKind);
  const [status, setStatus] = useState<PlaceStatus | 'all'>('all');
  const [airport, setAirport] = useState('all');
  const [city, setCity] = useState('all');
  const [verified, setVerified] = useState<'all' | 'yes' | 'no'>('all');
  const [photos, setPhotos] = useState<'all' | 'with' | 'without'>('all');
  const [options, setOptions] = useState<{ airports: string[]; cities: string[] }>({
    airports: [],
    cities: [],
  });
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [items, setItems] = useState<PlaceDto[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ place: PlaceDto | null } | null>(null);
  const [viewing, setViewing] = useState<PlaceDto | null>(null);
  const [deleting, setDeleting] = useState<PlaceDto | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    const ticket = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ limit: String(pageSize), page: String(page) });
      if (kind !== 'all') qs.set('kind', kind);
      if (status !== 'all') qs.set('status', status);
      if (airport !== 'all') qs.set('airportCode', airport);
      if (city !== 'all') qs.set('city', city);
      if (verified !== 'all') qs.set('verified', verified);
      if (photos !== 'all') qs.set('photos', photos);
      if (q) qs.set('q', q);
      const res = await apiFetch<PagedResult<PlaceDto>>(`/api/v1/admin/places?${qs}`);
      if (ticket !== latest.current) return;
      // The last row of the last page was removed: go back to the new last page.
      if (res.items.length === 0 && res.total > 0 && page > res.totalPages) {
        setPage(res.totalPages);
        return;
      }
      setItems(res.items);
      setTotal(res.total);
    } catch (e) {
      if (ticket === latest.current) {
        setError(e instanceof Error ? e.message : 'Could not load places.');
      }
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [kind, status, airport, city, verified, photos, q, page, pageSize]);

  // A new filter or page size starts again at page 1, without a wasted request for the old page.
  const filterKey = [kind, status, airport, city, verified, photos, q, pageSize].join('|');
  const lastFilterKey = useRef(filterKey);
  useEffect(() => {
    if (filterKey !== lastFilterKey.current) {
      lastFilterKey.current = filterKey;
      if (page !== 1) {
        setPage(1);
        return;
      }
    }
    void load();
  }, [load, filterKey, page]);

  // The airports and cities that have places. Read again after a change, so new ones appear.
  const loadOptions = useCallback(() => {
    apiFetch<{ airports: string[]; cities: string[] }>('/api/v1/admin/places/filters')
      .then(setOptions)
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    loadOptions();
  }, [loadOptions]);

  const closeDrawer = useCallback(() => setEditing(null), []);
  const filtered =
    kind !== 'all' ||
    status !== 'all' ||
    airport !== 'all' ||
    city !== 'all' ||
    verified !== 'all' ||
    photos !== 'all' ||
    q !== '';
  const clearFilters = () => {
    setKind('all');
    setStatus('all');
    setAirport('all');
    setCity('all');
    setVerified('all');
    setPhotos('all');
    setSearch('');
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Cafés, shops and places"
        description="Choose an airport, then add what your team has checked in person. Saved places show in the app straight away."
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

      <div className="flex flex-wrap items-center gap-3" role="group" aria-label="More filters">
        <FilterSelect label="Airport" value={airport} onChange={setAirport} all="All airports">
          {options.airports.map((a) => (
            <SelectItem key={a} value={a}>
              {a}
            </SelectItem>
          ))}
        </FilterSelect>
        <FilterSelect label="City" value={city} onChange={setCity} all="All cities">
          {options.cities.map((c) => (
            <SelectItem key={c} value={c}>
              {c}
            </SelectItem>
          ))}
        </FilterSelect>
        <FilterSelect
          label="Verified"
          value={verified}
          onChange={(v) => setVerified(v as 'all' | 'yes' | 'no')}
          all="Verified or not"
        >
          <SelectItem value="yes">Verified</SelectItem>
          <SelectItem value="no">Not verified yet</SelectItem>
        </FilterSelect>
        <FilterSelect
          label="Photos"
          value={photos}
          onChange={(v) => setPhotos(v as 'all' | 'with' | 'without')}
          all="Any photos"
        >
          <SelectItem value="with">With photos</SelectItem>
          <SelectItem value="without">No photos yet</SelectItem>
        </FilterSelect>
        {filtered && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            <X /> Clear filters
          </Button>
        )}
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
                Choose an airport, then add the cafés, shops, places and lounges your team has
                checked.
              </EmptyState>
            )}
          </Card>
        ) : (
          <PlaceTable
            items={items}
            loading={loading}
            onView={setViewing}
            onEdit={(p) => setEditing({ place: p })}
            onDelete={setDeleting}
          />
        )}
      </div>

      {total > 0 && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={total}
          loading={loading}
          onPage={(p) => {
            setPage(p);
            document.getElementById('places-results')?.scrollIntoView({ block: 'start' });
          }}
          onPageSize={setPageSize}
        />
      )}

      {viewing && (
        <PlaceViewDialog
          place={viewing}
          onClose={() => setViewing(null)}
          onEdit={() => {
            setEditing({ place: viewing });
            setViewing(null);
          }}
        />
      )}

      {deleting && (
        <PlaceDeleteDialog
          place={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            toast.success(`Deleted ${deleting.name}`);
            setDeleting(null);
            void load();
            loadOptions();
          }}
        />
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
            loadOptions();
          }}
          onAddedAnother={(name) => {
            toast.success(`Added ${name}. Add the next one.`);
            void load();
            loadOptions();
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
  const [form, setForm] = useState<Form>(() => {
    if (place) return fromDto(place);
    // A new place starts under the airport the team used last, so a batch needs no re-picking.
    const last = readLast();
    return last ? { ...blank(defaultKind), ...last } : blank(defaultKind);
  });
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
  const [cuisineOptions, setCuisineOptions] = useState<CuisineDto[]>([]);
  const [cuisinesFailed, setCuisinesFailed] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    apiFetch<{ countries: Array<{ code: string; name: string }> }>(
      '/api/v1/admin/geography/countries',
    )
      .then((r) => setCountries(r.countries.map(({ code, name }) => ({ code, name }))))
      .catch(() => undefined);
  }, []);

  // The cuisine list is needed only for a cafe, and is loaded once.
  const isCafe = form.kind === 'cafe';
  useEffect(() => {
    if (!isCafe || cuisineOptions.length > 0) return;
    apiFetch<{ cuisines: CuisineDto[] }>('/api/v1/admin/cuisines')
      .then((r) => setCuisineOptions(r.cuisines))
      .catch(() => setCuisinesFailed(true));
  }, [isCafe, cuisineOptions.length]);

  const [cities, setCities] = useState<string[]>([]);
  const [citiesBusy, setCitiesBusy] = useState(false);
  const [addingAirport, setAddingAirport] = useState(false);

  // The cities of the chosen country that have an airport.
  useEffect(() => {
    if (!form.country) {
      setCities([]);
      return;
    }
    let live = true;
    setCitiesBusy(true);
    apiFetch<{ cities: string[] }>(`/api/v1/admin/geography/cities?country=${form.country}`)
      .then((r) => live && setCities(r.cities))
      .catch(() => live && setCities([]))
      .finally(() => live && setCitiesBusy(false));
    return () => {
      live = false;
    };
  }, [form.country]);

  // Only the airports of the chosen city.
  useEffect(() => {
    if (!form.country || !form.city.trim()) {
      setAirports([]);
      return;
    }
    let live = true;
    setAirportsBusy(true);
    apiFetch<{ airports: AirportChoice[] }>(
      `/api/v1/admin/geography/airports-in?country=${form.country}&city=${encodeURIComponent(form.city.trim())}`,
    )
      .then((r) => live && setAirports(r.airports))
      .catch(() => live && setAirports([]))
      .finally(() => live && setAirportsBusy(false));
    return () => {
      live = false;
    };
  }, [form.country, form.city]);

  function changeCountry(code: string) {
    // A different country has different cities and airports, so both choices start again.
    setForm((f) => (code === f.country ? f : { ...f, country: code, city: '', airportCode: '' }));
  }

  function changeCity(city: string) {
    setForm((f) => (city === f.city ? f : { ...f, city, airportCode: '' }));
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
      try {
        localStorage.setItem(
          LAST_KEY,
          JSON.stringify({ country: form.country, airportCode: form.airportCode, city: form.city }),
        );
      } catch {
        /* private mode: the next place just starts empty */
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
          inAirport: f.inAirport,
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

  const cityOptions: ComboOption[] = [
    ...(form.city && !cities.includes(form.city) ? [{ value: form.city, label: form.city }] : []),
    ...cities.map((c) => ({ value: c, label: c })),
  ];
  const airportOptions: ComboOption[] = [
    ...(form.airportCode && !airports.some((a) => a.iata === form.airportCode)
      ? [{ value: form.airportCode, badge: form.airportCode, label: 'Saved airport' }]
      : []),
    ...airports.map((a) => ({
      value: a.iata,
      badge: a.iata,
      label: a.name,
      ...(a.city ? { description: a.city } : {}),
    })),
  ];
  const isShop = form.kind === 'shop';
  const ratingField = (
    <div className="max-w-48">
      <Field label="Rating" hint="From 0.0 to 10.0, for example 8.5" error={errors.rating}>
        {({ id, describedBy, invalid }) => (
          <Input
            id={id}
            aria-describedby={describedBy}
            aria-invalid={invalid}
            inputMode="decimal"
            placeholder="8.5"
            maxLength={4}
            value={form.rating}
            onChange={(e) => set('rating', e.target.value.replace(/[^0-9.]/g, ''))}
          />
        )}
      </Field>
    </div>
  );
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
            <SheetDescription>Saving publishes it to the app straight away.</SheetDescription>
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
              icon={Plane}
              title="Airport"
              hint="Choose the airport first. Everything you add here goes under it"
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
                      invalid={invalid}
                      describedBy={describedBy}
                    />
                  )}
                </Field>
                <Field
                  label="City"
                  hint={
                    !form.country
                      ? 'Choose a country first'
                      : citiesBusy
                        ? 'Looking for cities…'
                        : cities.length === 0
                          ? 'No city with an airport yet. Add an airport below'
                          : 'Cities that have an airport'
                  }
                  error={errors.city}
                >
                  {({ id, describedBy, invalid }) => (
                    <Combobox
                      id={id}
                      value={form.city}
                      options={cityOptions}
                      disabled={!form.country}
                      placeholder={citiesBusy ? 'Looking for cities…' : 'Choose a city'}
                      searchPlaceholder="Search cities"
                      emptyText="No city matches"
                      invalid={invalid}
                      describedBy={describedBy}
                      onChange={changeCity}
                    />
                  )}
                </Field>
              </div>
              <Field
                label="Airport"
                hint={
                  !form.city
                    ? 'Choose a city first'
                    : airportsBusy
                      ? 'Looking for airports…'
                      : airportOptions.length === 0
                        ? 'No airport in this city yet'
                        : 'The airports of this city'
                }
                error={errors.airportCode}
              >
                {({ id, describedBy, invalid }) => (
                  <Combobox
                    id={id}
                    value={form.airportCode}
                    options={airportOptions}
                    disabled={!form.city}
                    placeholder={airportsBusy ? 'Looking for airports…' : 'Choose an airport'}
                    searchPlaceholder="Search airport code or name"
                    emptyText="No airport matches"
                    invalid={invalid}
                    describedBy={describedBy}
                    onChange={(code) => set('airportCode', code)}
                  />
                )}
              </Field>
              <div>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto p-0"
                  disabled={!form.country}
                  onClick={() => setAddingAirport(true)}
                >
                  <Plus /> Airport not in the list? Add it
                </Button>
              </div>
              {addingAirport && (
                <AddAirportDialog
                  countries={countries}
                  country={form.country}
                  city={form.city}
                  onClose={() => setAddingAirport(false)}
                  onAdded={(a, country) => {
                    const city = a.city ?? form.city;
                    setAddingAirport(false);
                    setCities((c) => (city && !c.includes(city) ? [...c, city].sort() : c));
                    setAirports((list) =>
                      list.some((x) => x.iata === a.iata) ? list : [...list, a],
                    );
                    setForm((f) => ({ ...f, country, city, airportCode: a.iata }));
                    toast.success(`Added ${a.iata}. It is selected.`);
                  }}
                />
              )}
              {form.airportCode && (
                <div role="group" aria-label="Where it is" className="grid grid-cols-2 gap-2">
                  {(
                    [
                      [true, 'Inside the airport', 'Past security or in the terminal'],
                      [false, 'In the city, near it', 'Outside the airport'],
                    ] as const
                  ).map(([value, label, hint]) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={form.inAirport === value}
                      onClick={() => set('inAirport', value)}
                      className={cn(
                        'rounded-lg border bg-card px-3 py-2 text-left text-sm transition-colors',
                        form.inAirport === value
                          ? 'border-primary bg-primary/5 ring-1 ring-primary'
                          : 'hover:bg-secondary',
                      )}
                    >
                      <span className="block font-medium">{label}</span>
                      <span className="block text-xs text-muted-foreground">{hint}</span>
                    </button>
                  ))}
                </div>
              )}
            </Section>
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
              <Field
                label="Description"
                hint="What this place is, in a few lines. Up to 1,000 characters"
                error={errors.description}
              >
                {({ id, describedBy, invalid }) => (
                  <Textarea
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    rows={4}
                    maxLength={1000}
                    value={form.description}
                    onChange={(e) => set('description', e.target.value)}
                  />
                )}
              </Field>
            </Section>
            <Section icon={MapPin} title="Where it is" hint="Add the area and the address">
              <div className="grid grid-cols-1 gap-4">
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
                  label="Latitude"
                  hint="Optional. Add when you have it, for example 31.7096"
                  error={errors.latitude}
                >
                  {({ id, describedBy, invalid }) => (
                    <Input
                      id={id}
                      aria-describedby={describedBy}
                      aria-invalid={invalid}
                      inputMode="decimal"
                      value={form.latitude}
                      onChange={(e) => set('latitude', e.target.value)}
                    />
                  )}
                </Field>
                <Field label="Longitude" hint="For example 74.7973" error={errors.longitude}>
                  {({ id, describedBy, invalid }) => (
                    <Input
                      id={id}
                      aria-describedby={describedBy}
                      aria-invalid={invalid}
                      inputMode="decimal"
                      value={form.longitude}
                      onChange={(e) => set('longitude', e.target.value)}
                    />
                  )}
                </Field>
              </div>
              {form.inAirport && (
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
              )}
            </Section>
            {isCafe && (
              <Section
                icon={Utensils}
                title="Cuisines and rating"
                hint="Link this cafe to the cuisines it serves, and give it a rating"
              >
                <Field
                  label="Cuisines"
                  hint="Choose as many as apply. Not in the list? Use Add another cuisine"
                  error={
                    errors.cuisines ??
                    (cuisinesFailed
                      ? 'The cuisine list could not load. Reopen this form.'
                      : undefined)
                  }
                >
                  {({ id, describedBy, invalid }) => (
                    <CuisinePicker
                      id={id}
                      describedBy={describedBy}
                      invalid={invalid}
                      value={form.cuisines}
                      options={cuisineOptions}
                      onChange={(codes) => set('cuisines', codes)}
                      onAdded={(c) =>
                        setCuisineOptions((list) =>
                          list.some((x) => x.code === c.code) ? list : [...list, c],
                        )
                      }
                    />
                  )}
                </Field>
                {ratingField}
              </Section>
            )}
            {isShop && (
              <Section
                icon={Tag}
                title="Shop categories and rating"
                hint="What this shop sells, and your rating of it"
              >
                <Field
                  label="Categories"
                  hint="Nothing fits? Choose Others and type it"
                  error={errors.shopCategories}
                >
                  {({ id, describedBy, invalid }) => (
                    <ShopCategoryPicker
                      id={id}
                      describedBy={describedBy}
                      invalid={invalid}
                      value={form.shopCategories}
                      onChange={(codes) => set('shopCategories', codes)}
                    />
                  )}
                </Field>
                {form.shopCategories.includes(SHOP_CATEGORY_OTHER) && (
                  <Field
                    label="Other category"
                    hint="What else does this shop sell? Up to 80 characters"
                    error={errors.shopCategoryOther}
                  >
                    {({ id, describedBy, invalid }) => (
                      <Input
                        id={id}
                        aria-describedby={describedBy}
                        aria-invalid={invalid}
                        maxLength={80}
                        autoFocus
                        placeholder="For example, Cricket merchandise"
                        value={form.shopCategoryOther}
                        onChange={(e) => set('shopCategoryOther', e.target.value)}
                      />
                    )}
                  </Field>
                )}
                {ratingField}
              </Section>
            )}
            <Section icon={Compass} title="Local Guru" hint="Your team’s first-hand advice">
              <Field
                label={
                  <span className="inline-flex items-center gap-1.5">
                    <Check className="size-4 text-success" />{' '}
                    {isShop ? 'What to buy' : 'What to eat'}
                  </span>
                }
                hint={
                  isShop
                    ? 'Items worth buying. Up to 1,500 characters'
                    : 'Dishes and drinks worth trying. Up to 1,500 characters'
                }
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
                    <Ban className="size-4 text-destructive" />{' '}
                    {isShop ? 'What not to buy' : 'What not to eat'}
                  </span>
                }
                hint={
                  isShop
                    ? 'Items to skip. Up to 1,500 characters'
                    : 'Dishes to skip, or food to avoid here. Up to 1,500 characters'
                }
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
              <Field
                label="Local Guru insight"
                hint="Up to 1,500 characters"
                error={errors.insight}
              >
                {({ id, describedBy, invalid }) => (
                  <Textarea
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    rows={5}
                    maxLength={1500}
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
              title="Last verified"
              hint="When your team last checked this place"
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
            </Section>
          </div>
          <SheetFooter className="items-center justify-between">
            <p className="hidden text-xs text-muted-foreground sm:block">
              Shown to travellers as soon as you save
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
