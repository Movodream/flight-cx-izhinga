'use client';

import {
  DESTINATION_CATEGORIES,
  type DestinationCityOption,
  type DestinationDto,
  type PagedResult,
} from '@izhinga/contracts';
import {
  BedDouble,
  CircleAlert,
  Compass,
  Pencil,
  Plane,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Pagination } from '@/components/pagination';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { apiFetch } from '@/lib/client';
import { DESTINATION_LABEL } from '@/lib/labels';
import { cn } from '@/lib/utils';
import {
  CityAirportsDialog,
  DestinationDeleteDialog,
  DestinationDrawer,
  ImportDialog,
  type Country,
} from './destination-dialogs';
import { HotelCheckDialog } from './hotel-check-dialog';

export type CityChoice = DestinationCityOption;

/** A city is picked by country and name together, since two countries can share a city name. */
const cityKey = (c: { country: string; city: string }) => `${c.country}|${c.city}`;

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
      <SelectTrigger aria-label={label} className={cn('w-52', value !== 'all' && 'border-primary')}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{all}</SelectItem>
        {children}
      </SelectContent>
    </Select>
  );
}

export function DestinationsView() {
  const [cityFilter, setCityFilter] = useState('all');
  const [category, setCategory] = useState('all');
  const [verified, setVerified] = useState<'all' | 'yes' | 'no'>('all');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [cities, setCities] = useState<CityChoice[]>([]);
  const [countries, setCountries] = useState<Country[]>([]);
  const [items, setItems] = useState<DestinationDto[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ destination: DestinationDto | null } | null>(null);
  const [deleting, setDeleting] = useState<DestinationDto | null>(null);
  const [editingAirports, setEditingAirports] = useState(false);
  const [importing, setImporting] = useState(false);
  const [hotelCheck, setHotelCheck] = useState<{ city?: string; destination?: string } | null>(
    null,
  );
  const latest = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const selectedCity = cities.find((c) => cityKey(c) === cityFilter);

  const load = useCallback(async () => {
    const ticket = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ limit: String(pageSize), page: String(page) });
      if (selectedCity) {
        qs.set('country', selectedCity.country);
        qs.set('city', selectedCity.city);
      }
      if (category !== 'all') qs.set('category', category);
      if (verified !== 'all') qs.set('verified', verified);
      if (q) qs.set('q', q);
      const res = await apiFetch<PagedResult<DestinationDto>>(
        `/api/v1/admin/popular-destinations?${qs}`,
      );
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
        setError(e instanceof Error ? e.message : 'Could not load destinations.');
      }
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [selectedCity, category, verified, q, page, pageSize]);

  // A new filter or page size starts again at page 1, without a wasted request for the old page.
  const filterKey = [cityFilter, category, verified, q, pageSize].join('|');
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

  const loadCities = useCallback(() => {
    apiFetch<{ cities: CityChoice[] }>('/api/v1/admin/popular-destinations/filters')
      .then((r) => setCities(r.cities))
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    loadCities();
    apiFetch<{ countries: Country[] }>('/api/v1/admin/geography/countries')
      .then((r) => setCountries(r.countries.map(({ code, name }) => ({ code, name }))))
      .catch(() => undefined);
  }, [loadCities]);

  const filtered = cityFilter !== 'all' || category !== 'all' || verified !== 'all' || q !== '';
  const clearFilters = () => {
    setCityFilter('all');
    setCategory('all');
    setVerified('all');
    setSearch('');
  };
  const refresh = () => {
    void load();
    loadCities();
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Popular destinations"
        description="The sights, stations and landmarks travellers want to be near. Hotel suggestions are made around them, city by city."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setImporting(true)}>
              <Upload /> Import
            </Button>
            <Button variant="gradient" onClick={() => setEditing({ destination: null })}>
              <Plus /> Add a destination
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-3" role="group" aria-label="Filters">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Search destinations"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or city"
            className="w-64 pl-9"
          />
        </div>
        <FilterSelect label="City" value={cityFilter} onChange={setCityFilter} all="All cities">
          {cities.map((c) => (
            <SelectItem key={cityKey(c)} value={cityKey(c)}>
              {c.city} ({c.count})
            </SelectItem>
          ))}
        </FilterSelect>
        <FilterSelect label="Category" value={category} onChange={setCategory} all="All categories">
          {DESTINATION_CATEGORIES.map((c) => (
            <SelectItem key={c} value={c}>
              {DESTINATION_LABEL[c]}
            </SelectItem>
          ))}
        </FilterSelect>
        <FilterSelect
          label="Checked"
          value={verified}
          onChange={(v) => setVerified(v as 'all' | 'yes' | 'no')}
          all="Checked or not"
        >
          <SelectItem value="yes">Checked</SelectItem>
          <SelectItem value="no">Needs a check</SelectItem>
        </FilterSelect>
        {filtered && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            <X /> Clear filters
          </Button>
        )}
      </div>

      {selectedCity && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-xs">
          <p className="text-sm">
            <strong>{selectedCity.city}</strong> has {selectedCity.count}{' '}
            {selectedCity.count === 1 ? 'destination' : 'destinations'}. Airports it serves:{' '}
            {selectedCity.airportCodes.length ? (
              selectedCity.airportCodes.map((a) => (
                <span
                  key={a}
                  className="mr-1 inline-flex h-6 items-center gap-1 rounded-md bg-primary-dark px-1.5 text-xs font-bold tracking-wider text-white"
                >
                  <Plane className="size-3 -rotate-45" /> {a}
                </span>
              ))
            ) : (
              <span className="text-muted-foreground">none yet</span>
            )}
            <span className="ml-3">Hotel city code:</span>{' '}
            {selectedCity.hotelCityCode ? (
              <span className="rounded-md bg-secondary px-1.5 py-0.5 font-mono text-xs font-semibold">
                {selectedCity.hotelCityCode}
              </span>
            ) : (
              <span className="text-warning-foreground font-medium">not set yet</span>
            )}
          </p>
          <Button variant="outline" size="sm" onClick={() => setEditingAirports(true)}>
            <Pencil /> City settings
          </Button>
        </div>
      )}

      {error && (
        <Alert variant="destructive">
          <CircleAlert />
          <span className="flex-1">{error}</span>
          <Button size="sm" variant="outline" onClick={() => load()}>
            Try again
          </Button>
        </Alert>
      )}

      <div id="destinations-results">
        {!loading && !error && items.length === 0 ? (
          <Card>
            {filtered ? (
              <EmptyState icon={Search} title="Nothing matches">
                Try a different search, or clear the filters.
              </EmptyState>
            ) : (
              <EmptyState
                icon={Compass}
                title="No destinations yet"
                action={
                  <Button variant="gradient" onClick={() => setEditing({ destination: null })}>
                    <Plus /> Add the first destination
                  </Button>
                }
              >
                Add the sights and stations of a city, or import a file with many at once.
              </EmptyState>
            )}
          </Card>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
            <Table className="min-w-[56rem]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="sticky left-0 z-10 w-32 bg-card pl-4">Actions</TableHead>
                  <TableHead>Destination</TableHead>
                  <TableHead>City</TableHead>
                  <TableHead>Position</TableHead>
                  <TableHead>Airports</TableHead>
                  <TableHead className="pr-4">Checked</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading && items.length === 0
                  ? Array.from({ length: 6 }, (_, i) => (
                      <TableRow key={i} className="hover:bg-transparent">
                        <TableCell className="px-4" colSpan={6}>
                          <Skeleton className="h-10 w-full" />
                        </TableCell>
                      </TableRow>
                    ))
                  : items.map((d) => (
                      <TableRow key={d.id}>
                        <TableCell className="sticky left-0 z-10 bg-card py-3 pl-4">
                          <div className="flex gap-1">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              title="Edit"
                              aria-label={`Edit ${d.name}`}
                              onClick={() => setEditing({ destination: d })}
                            >
                              <Pencil />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              title="Check hotels near this place"
                              aria-label={`Check hotels near ${d.name}`}
                              onClick={() =>
                                setHotelCheck({
                                  city: cityKey(d),
                                  destination: d.id,
                                })
                              }
                            >
                              <BedDouble />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              title="Delete"
                              aria-label={`Delete ${d.name}`}
                              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                              onClick={() => setDeleting(d)}
                            >
                              <Trash2 />
                            </Button>
                          </div>
                        </TableCell>
                        <TableCell className="py-3">
                          <p className="max-w-72 truncate font-semibold">{d.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {d.order}. {DESTINATION_LABEL[d.category] ?? d.category}
                            {d.note ? ` · ${d.note}` : ''}
                          </p>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{d.city}</TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                          {d.latitude.toFixed(4)}, {d.longitude.toFixed(4)}
                        </TableCell>
                        <TableCell>
                          {d.airportCodes.length ? (
                            <span className="flex flex-wrap gap-1">
                              {d.airportCodes.map((a) => (
                                <span
                                  key={a}
                                  className="inline-flex h-6 items-center rounded-md bg-primary-dark px-1.5 text-xs font-bold tracking-wider text-white"
                                >
                                  {a}
                                </span>
                              ))}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="pr-4">
                          <Badge variant={d.verified ? 'success' : 'warning'} dot>
                            {d.verified ? 'Checked' : 'Needs a check'}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-xs">
          <p className="text-sm text-muted-foreground">
            Want to see what the app would suggest? Check the hotels near{' '}
            {selectedCity ? selectedCity.city : 'a city'}&apos;s popular destinations.
          </p>
          <Button
            variant="outline"
            onClick={() => setHotelCheck(selectedCity ? { city: cityKey(selectedCity) } : {})}
          >
            <BedDouble /> Check nearby hotels
          </Button>
        </div>
      )}

      {total > 0 && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={total}
          loading={loading}
          onPage={(p) => {
            setPage(p);
            document.getElementById('destinations-results')?.scrollIntoView({ block: 'start' });
          }}
          onPageSize={setPageSize}
        />
      )}

      {editing && (
        <DestinationDrawer
          destination={editing.destination}
          countries={countries}
          cities={cities}
          onClose={() => setEditing(null)}
          onSaved={(name, isNew) => {
            setEditing(null);
            toast.success(isNew ? `Added ${name}` : `Saved changes to ${name}`);
            refresh();
          }}
          onAddedAnother={(name) => {
            toast.success(`Added ${name}. Add the next one.`);
            refresh();
          }}
        />
      )}
      {deleting && (
        <DestinationDeleteDialog
          destination={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            toast.success(`Deleted ${deleting.name}`);
            setDeleting(null);
            refresh();
          }}
        />
      )}
      {editingAirports && selectedCity && (
        <CityAirportsDialog
          city={selectedCity}
          onClose={() => setEditingAirports(false)}
          onSaved={() => {
            setEditingAirports(false);
            toast.success(`Saved the settings for ${selectedCity.city}`);
            refresh();
          }}
        />
      )}
      {hotelCheck && (
        <HotelCheckDialog
          cities={cities}
          initialCity={hotelCheck.city}
          initialDestination={hotelCheck.destination}
          onClose={() => setHotelCheck(null)}
        />
      )}
      {importing && <ImportDialog onClose={() => setImporting(false)} onImported={refresh} />}
    </div>
  );
}
