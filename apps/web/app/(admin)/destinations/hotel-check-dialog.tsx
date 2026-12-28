'use client';

import type {
  DestinationDto,
  HotelCheckHotel,
  HotelCheckResult,
  PagedResult,
} from '@izhinga/contracts';
import { BedDouble, CircleAlert, ExternalLink, LoaderCircle, Search, Star } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Field } from '@/components/field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { apiFetch } from '@/lib/client';
import type { CityChoice } from './destinations-view';

const cityKey = (c: { country: string; city: string }) => `${c.country}|${c.city}`;
/** India's date. The hotel search prices nights from today onwards. */
const indiaDay = (plusDays: number) =>
  new Date(Date.now() + 330 * 60_000 + plusDays * 86_400_000).toISOString().slice(0, 10);

const money = (currency: string, n: number) => {
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(n);
  } catch {
    return `${currency} ${Math.round(n)}`;
  }
};

function HotelRow({
  hotel,
  rank,
  from,
}: {
  hotel: HotelCheckHotel;
  rank: number;
  /** The destination the hotel is listed under. Then the distance shown is to that place. */
  from?: string;
}) {
  const near = from ? hotel.near.filter((n) => n.destination !== from) : hotel.near;
  const [first, ...rest] = from ? [{ destination: from, km: hotel.nearest_km }, ...near] : near;
  return (
    <li className="flex gap-3 rounded-xl border border-border bg-card px-3 py-2.5">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-xs font-bold text-primary">
        {rank}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <p className="truncate font-semibold">{hotel.name}</p>
          <p className="whitespace-nowrap text-sm font-semibold">
            {money(hotel.price.currency, hotel.price.per_night)}
            <span className="font-normal text-muted-foreground"> / night</span>
          </p>
        </div>
        <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
          {hotel.star_rating ? (
            <span className="inline-flex items-center gap-0.5">
              {hotel.star_rating} <Star className="size-3 fill-current" />
            </span>
          ) : (
            <span>Stars not given</span>
          )}
          {hotel.user_rating ? (
            <span>
              Guests {hotel.user_rating} ({hotel.total_reviews})
            </span>
          ) : null}
          {hotel.price.meal ? <span>{hotel.price.meal.replaceAll('_', ' ')}</span> : null}
          <span className="font-mono">{hotel.hotel_code}</span>
        </p>
        <p className="mt-1 text-sm">
          <strong>{hotel.nearest_km.toFixed(1)} km</strong> from {first?.destination}
          {rest.length > 0 && (
            <span className="text-muted-foreground">
              {' '}
              · also {rest.map((r) => `${r.destination} ${r.km.toFixed(1)} km`).join(', ')}
            </span>
          )}
        </p>
        <p className="truncate text-xs text-muted-foreground">{hotel.address}</p>
      </div>
      <span
        className="grid size-10 shrink-0 cursor-help place-items-center self-start rounded-lg bg-secondary text-center text-sm font-bold leading-none text-primary"
        title={`Score ${hotel.score} of 100\nCloseness ${hotel.score_parts.nearest} of 45\nNear several places ${hotel.score_parts.coverage} of 10\nService quality score ${hotel.score_parts.quality} of 20\nStars ${hotel.score_parts.stars} of 10\nGuest rating ${hotel.score_parts.guests} of 5\nFacilities ${hotel.score_parts.facilities} of 5\nService pick ${hotel.score_parts.pick} of 5`}
      >
        {Math.round(hotel.score)}
      </span>
      <a
        href={`https://www.google.com/maps?q=${hotel.latitude},${hotel.longitude}`}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex shrink-0 items-center gap-1 self-start text-xs font-semibold text-primary hover:underline"
      >
        Map <ExternalLink className="size-3" />
      </a>
    </li>
  );
}

/**
 * Shows what the app's hotel call would suggest around a city's popular destinations, or around
 * one of them. It is the same live search and the same nearest-first ranking, for checking the
 * data. Nothing is saved.
 */
export function HotelCheckDialog({
  cities,
  initialCity,
  initialDestination,
  onClose,
}: {
  cities: CityChoice[];
  initialCity?: string | undefined;
  initialDestination?: string | undefined;
  onClose: () => void;
}) {
  const [cityValue, setCityValue] = useState(initialCity ?? '');
  const [places, setPlaces] = useState<DestinationDto[]>([]);
  const [destinationId, setDestinationId] = useState(initialDestination ?? 'all');
  const [checkIn, setCheckIn] = useState(indiaDay(1));
  const [nights, setNights] = useState('1');
  const [adults, setAdults] = useState('2');
  const [children, setChildren] = useState('0');
  const [infants, setInfants] = useState('0');
  const [ages, setAges] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<HotelCheckResult | null>(null);
  const [view, setView] = useState<'place' | 'overall'>('place');
  const abort = useRef<AbortController | null>(null);
  const city = cities.find((c) => cityKey(c) === cityValue);
  const childCount = Math.min(6, Math.max(0, Math.trunc(Number(children) || 0)));

  /** Fills the guests for a common kind of trip. The hotel search knows heads and ages only. */
  const preset = (a: number, c: number, i: number, kidAges: number[]) => {
    setAdults(String(a));
    setChildren(String(c));
    setInfants(String(i));
    setAges(kidAges.map(String));
    setResult(null);
  };
  const setChildCount = (v: string) => {
    setChildren(v);
    const n = Math.min(6, Math.max(0, Math.trunc(Number(v) || 0)));
    setAges((old) => Array.from({ length: n }, (_, k) => old[k] ?? '8'));
  };

  // Closing the dialog cancels a search still waiting for the hotel service.
  useEffect(() => () => abort.current?.abort(), []);

  useEffect(() => {
    if (!city) {
      setPlaces([]);
      return;
    }
    let stale = false;
    const qs = new URLSearchParams({ country: city.country, city: city.city, limit: '100' });
    apiFetch<PagedResult<DestinationDto>>(`/api/v1/admin/popular-destinations?${qs}`)
      .then((r) => {
        if (!stale) setPlaces(r.items);
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [city]);

  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);

  async function search(e: FormEvent) {
    e.preventDefault();
    if (!city || busy) return;
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setBusy(true);
    setSeconds(0);
    setError(null);
    setResult(null);
    try {
      const res = await apiFetch<HotelCheckResult>(
        '/api/v1/admin/popular-destinations/hotel-check',
        {
          method: 'POST',
          signal: ctl.signal,
          body: JSON.stringify({
            country: city.country,
            city: city.city,
            ...(destinationId !== 'all' ? { destinationId } : {}),
            checkIn,
            nights: Number(nights),
            adults: Number(adults),
            children: childCount,
            infants: Number(infants) || 0,
            ...(childCount > 0
              ? { childAges: Array.from({ length: childCount }, (_, k) => Number(ages[k] ?? 8)) }
              : {}),
          }),
        },
      );
      setResult(res);
      setView(res.around.length > 1 ? 'place' : 'overall');
    } catch (err) {
      if (ctl.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'The check did not finish. Try again.');
    } finally {
      if (!ctl.signal.aborted) setBusy(false);
    }
  }

  const distances = result?.hotels.map((h) => h.nearest_km) ?? [];
  const nearest = distances.length ? Math.min(...distances) : undefined;
  const farthest = distances.length ? Math.max(...distances) : undefined;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl">
        <span className="grid size-11 place-items-center rounded-full bg-secondary text-primary">
          <BedDouble className="size-5" />
        </span>
        <DialogTitle>Check nearby hotels</DialogTitle>
        <DialogDescription>
          This runs the same live hotel search the app uses, and lists the best-scoring hotels
          first. The score is mostly how close a hotel is to the popular destinations, then stars,
          guest rating, facilities and the hotel search's own quality score. Hover the score to see
          how it adds up. Nothing is saved. A big city can take up to 30 seconds.
        </DialogDescription>
        <form onSubmit={search} className="grid gap-3 sm:grid-cols-2">
          <Field
            label="City"
            error={
              city && !city.hotelCityCode
                ? 'No hotel city code yet. Add it under City settings.'
                : undefined
            }
          >
            {({ id }) => (
              <Select
                value={cityValue}
                onValueChange={(v) => {
                  setCityValue(v);
                  setDestinationId('all');
                  setResult(null);
                }}
              >
                <SelectTrigger id={id}>
                  <SelectValue placeholder="Pick a city" />
                </SelectTrigger>
                <SelectContent>
                  {cities.map((c) => (
                    <SelectItem key={cityKey(c)} value={cityKey(c)}>
                      {c.city} ({c.count}){c.hotelCityCode ? '' : ' · no code'}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          <Field label="Hotels near">
            {({ id }) => (
              <Select value={destinationId} onValueChange={setDestinationId} disabled={!city}>
                <SelectTrigger id={id}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All destinations of the city</SelectItem>
                  {places.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          <div className="grid grid-cols-2 gap-3 sm:col-span-2">
            <Field label="Check-in">
              {({ id }) => (
                <Input
                  id={id}
                  type="date"
                  min={indiaDay(0)}
                  value={checkIn}
                  onChange={(e) => setCheckIn(e.target.value)}
                  required
                />
              )}
            </Field>
            <Field label="Nights">
              {({ id }) => (
                <Input
                  id={id}
                  type="number"
                  min={1}
                  max={14}
                  value={nights}
                  onChange={(e) => setNights(e.target.value)}
                  required
                />
              )}
            </Field>
          </div>
          <div
            className="flex flex-wrap items-center gap-2 sm:col-span-2"
            role="group"
            aria-label="Who is travelling"
          >
            <span className="text-sm font-medium">Travelling as</span>
            {[
              { label: 'Solo', a: 1, c: 0, i: 0, k: [] as number[] },
              { label: 'Couple', a: 2, c: 0, i: 0, k: [] as number[] },
              { label: 'Family', a: 2, c: 2, i: 0, k: [7, 12] },
              { label: 'Family with a baby', a: 2, c: 1, i: 1, k: [6] },
              { label: 'Women and girls', a: 2, c: 1, i: 0, k: [10] },
              { label: 'Group of 5', a: 5, c: 0, i: 0, k: [] as number[] },
            ].map((p) => (
              <Button
                key={p.label}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => preset(p.a, p.c, p.i, p.k)}
              >
                {p.label}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-3 sm:col-span-2">
            <Field label="Adults">
              {({ id }) => (
                <Input
                  id={id}
                  type="number"
                  min={1}
                  max={8}
                  value={adults}
                  onChange={(e) => setAdults(e.target.value)}
                  required
                />
              )}
            </Field>
            <Field label="Children (2 to 17)">
              {({ id }) => (
                <Input
                  id={id}
                  type="number"
                  min={0}
                  max={6}
                  value={children}
                  onChange={(e) => setChildCount(e.target.value)}
                />
              )}
            </Field>
            <Field label="Infants (under 2)">
              {({ id }) => (
                <Input
                  id={id}
                  type="number"
                  min={0}
                  max={3}
                  value={infants}
                  onChange={(e) => setInfants(e.target.value)}
                />
              )}
            </Field>
          </div>
          {childCount > 0 && (
            <div
              className="flex flex-wrap items-center gap-2 sm:col-span-2"
              role="group"
              aria-label="Children's ages"
            >
              <span className="text-sm font-medium">Ages of the children</span>
              {Array.from({ length: childCount }, (_, k) => (
                <Input
                  key={k}
                  type="number"
                  min={2}
                  max={17}
                  aria-label={`Age of child ${k + 1}`}
                  className="w-20"
                  value={ages[k] ?? '8'}
                  onChange={(e) =>
                    setAges((old) =>
                      Array.from({ length: childCount }, (_, j) =>
                        j === k ? e.target.value : (old[j] ?? '8'),
                      ),
                    )
                  }
                />
              ))}
            </div>
          )}
          <div className="flex items-center justify-between gap-3 sm:col-span-2">
            <p className="text-xs text-muted-foreground">
              Within 5 km, at most 50 hotels, straight-line distance. One room for every 2 adults;
              children and babies share the first room. The search knows head count and ages only.
            </p>
            <Button
              type="submit"
              variant="gradient"
              disabled={!city || !city.hotelCityCode || busy}
            >
              {busy ? <LoaderCircle className="animate-spin" /> : <Search />}
              {busy ? `Searching… ${seconds}s` : 'Search hotels'}
            </Button>
          </div>
        </form>

        {error && (
          <Alert variant="destructive">
            <CircleAlert />
            <span className="flex-1">{error}</span>
          </Alert>
        )}

        {result && (
          <section aria-label="Hotels found" className="flex flex-col gap-2">
            <p className="text-sm">
              <strong>{result.hotel_count}</strong> hotels in {result.city} for {result.stay.nights}{' '}
              {result.stay.nights === 1 ? 'night' : 'nights'} from {result.stay.check_in},{' '}
              {result.stay.adults} {result.stay.adults === 1 ? 'adult' : 'adults'}
              {result.stay.children > 0 &&
                `, ${result.stay.children} ${result.stay.children === 1 ? 'child' : 'children'} (ages ${result.stay.child_ages.join(', ')})`}
              {result.stay.infants > 0 &&
                `, ${result.stay.infants} ${result.stay.infants === 1 ? 'infant' : 'infants'}`}
              , {result.stay.rooms} {result.stay.rooms === 1 ? 'room' : 'rooms'}. Searched around{' '}
              {result.around.length === 1
                ? result.around[0]?.name
                : `${result.around.length} destinations`}
              {nearest !== undefined && farthest !== undefined && (
                <>
                  ; closest {nearest.toFixed(1)} km, farthest listed {farthest.toFixed(1)} km. Took{' '}
                  {(result.took_ms / 1000).toFixed(1)} s.
                </>
              )}
            </p>
            {result.hotel_count === 0 ? (
              <p className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
                No priced hotel within 5 km of{' '}
                {result.around.length === 1 ? 'this destination' : 'these destinations'} for these
                dates.
              </p>
            ) : (
              <>
                {result.around.length > 1 && (
                  <div className="flex gap-2" role="group" aria-label="How to list the hotels">
                    <Button
                      type="button"
                      size="sm"
                      variant={view === 'place' ? 'default' : 'outline'}
                      aria-pressed={view === 'place'}
                      onClick={() => setView('place')}
                    >
                      By place (as the app gets it)
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={view === 'overall' ? 'default' : 'outline'}
                      aria-pressed={view === 'overall'}
                      onClick={() => setView('overall')}
                    >
                      Best overall
                    </Button>
                  </div>
                )}
                {view === 'place' && result.around.length > 1 ? (
                  <div className="flex max-h-[26rem] flex-col gap-4 overflow-y-auto pr-1">
                    {result.corridors.map((c) => (
                      <section key={c.id} aria-label={c.name} className="flex flex-col gap-2">
                        <h3 className="text-sm font-semibold">
                          {c.name}{' '}
                          <span className="font-normal text-muted-foreground">
                            ({c.hotel_count} {c.hotel_count === 1 ? 'hotel' : 'hotels'}, top 10
                            shown)
                          </span>
                        </h3>
                        {c.hotels.length === 0 ? (
                          <p className="text-xs text-muted-foreground">
                            No priced hotel within 5 km.
                          </p>
                        ) : (
                          <ol className="flex flex-col gap-2">
                            {c.hotels.map((h, i) => (
                              <HotelRow
                                key={h.hotel_code}
                                hotel={{ ...h, nearest_km: h.distance_km }}
                                rank={i + 1}
                                from={c.name}
                              />
                            ))}
                          </ol>
                        )}
                      </section>
                    ))}
                  </div>
                ) : (
                  <ol className="flex max-h-[26rem] flex-col gap-2 overflow-y-auto pr-1">
                    {result.hotels.map((h, i) => (
                      <HotelRow key={h.hotel_code} hotel={h} rank={i + 1} />
                    ))}
                  </ol>
                )}
              </>
            )}
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}
