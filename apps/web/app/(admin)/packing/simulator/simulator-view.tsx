'use client';

import type {
  Checklist,
  ContextValue,
  CustomItem,
  FieldDef,
  FieldInput,
  RankedQuestion,
  TripContext,
  UserState,
} from '@izhinga/packing-engine';
import { STANDARD_FIELDS } from '@izhinga/packing-engine';
import type { GeoReport } from '@/lib/packing-geo';
import {
  FlaskConical,
  LoaderCircle,
  Luggage,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Field } from '@/components/field';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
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
import { apiFetch, ClientApiError } from '@/lib/client';
import { ChecklistPanel } from './checklist-panel';
import { DestinationSnapshot } from './destination-panel';
import { fieldLabel } from './labels';
import { WeatherCard } from './weather-card';

type Trust = 'confirmed' | 'inferred' | 'unavailable';
interface Entry {
  value: string;
  trust: Trust;
}
type Values = Record<string, Entry>;
interface Traveller {
  id: string;
  values: Values;
}
type Source = 'sample' | 'starter' | 'draft' | 'published';

const TRUST_LABEL: Record<Trust, string> = {
  confirmed: 'Confirmed',
  inferred: 'Guessed',
  unavailable: 'Source down',
};

const GROUPS: Array<{ title: string; keys: string[] }> = [
  {
    title: 'Journey',
    keys: [
      'international',
      'originCountry',
      'originAirport',
      'destinationAirport',
      'transitCountries',
      'flightHours',
      'layovers',
      'flying',
    ],
  },
  {
    title: 'Destination',
    keys: [
      'destinationCity',
      'destinationCountry',
      'destinationRegion',
      'destinationSubdivision',
      'latitude',
      'longitude',
      'elevationM',
      'terrain',
      'timezone',
    ],
  },
  {
    title: 'Time and weather',
    keys: [
      'month',
      'hemisphere',
      'latitudeBand',
      'temperateSeason',
      'koppen',
      'avgTempMaxC',
      'avgTempMinC',
      'avgRainfallMm',
      'wetSeason',
      'forecastSummary',
      'climate',
      'forecast',
    ],
  },
  {
    title: 'Stay',
    keys: [
      'startDate',
      'endDate',
      'durationDays',
      'purpose',
      'activities',
      'accommodationFacilities',
      'laundry',
    ],
  },
  {
    title: 'Baggage and power',
    keys: ['checkedAllowanceKg', 'cabinAllowanceKg', 'plugTypes', 'voltageV'],
  },
];

const ok = (value: string): Entry => ({ value, trust: 'confirmed' });

const SAMPLE_PRESETS: Array<{ name: string; hint: string; trip: Values; travellers: Values[] }> = [
  { name: 'Nothing known', hint: 'Only the universal list', trip: {}, travellers: [] },
  {
    name: 'Monsoon beach trip abroad',
    hint: 'One adult, dates, 15 kg allowance',
    trip: {
      'trip.climate': ok('monsoon'),
      'trip.international': ok('yes'),
      'trip.flying': ok('yes'),
      'trip.activities': ok('beach'),
      'trip.startDate': ok('2027-07-10'),
      'trip.endDate': ok('2027-07-16'),
      'trip.checkedAllowanceKg': ok('15'),
    },
    travellers: [{ 'traveller.ageBand': ok('adult') }],
  },
  {
    name: 'Cold, flying with a child',
    hint: 'Laundry available, 5 days',
    trip: {
      'trip.climate': ok('cold'),
      'trip.international': ok('no'),
      'trip.flying': ok('yes'),
      'trip.laundry': ok('yes'),
      'trip.durationDays': ok('5'),
    },
    travellers: [{ 'traveller.ageBand': ok('adult') }, { 'traveller.ageBand': ok('child') }],
  },
  {
    name: 'Weather only guessed',
    hint: 'Monsoon, but not trusted',
    trip: { 'trip.climate': { value: 'monsoon', trust: 'inferred' } },
    travellers: [],
  },
];

function toContextValue(def: FieldDef, entry: Entry | undefined): ContextValue | undefined {
  if (!entry) return undefined;
  if (entry.trust === 'unavailable') return { status: 'unavailable', source: 'import' };
  const raw = entry.value.trim();
  if (raw === '') return undefined;
  const meta =
    entry.trust === 'confirmed'
      ? { status: 'confirmed' as const, source: 'customer' }
      : { status: 'inferred' as const, source: 'import' };
  if (def.type === 'boolean') return { value: raw === 'yes', ...meta };
  if (def.type === 'number') {
    return Number.isFinite(Number(raw)) ? { value: Number(raw), ...meta } : undefined;
  }
  if (def.type === 'string[]') {
    return {
      value:
        raw.toLowerCase() === 'none'
          ? []
          : raw
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
      ...meta,
    };
  }
  return { value: raw, ...meta };
}

function buildFields(defs: FieldDef[], prefix: string, values: Values): Record<string, FieldInput> {
  const out: Record<string, FieldInput> = {};
  for (const def of defs) {
    if (!def.key.startsWith(prefix)) continue;
    const cv = toContextValue(def, values[def.key]);
    if (cv) out[def.key] = cv;
  }
  return out;
}

function FieldControl({
  def,
  entry,
  onChange,
}: {
  def: FieldDef;
  entry: Entry | undefined;
  onChange: (e: Entry) => void;
}) {
  const e = entry ?? { value: '', trust: 'confirmed' as Trust };
  const set = (value: string) => onChange({ ...e, value });
  const label = def.label ?? fieldLabel(def.key);
  const unknown = '__unknown';
  const select = (options: Array<{ value: string; label: string }>) => (
    <Select
      value={e.value === '' ? unknown : e.value}
      onValueChange={(v) => set(v === unknown ? '' : v)}
    >
      <SelectTrigger aria-label={label} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={unknown}>Don’t know</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  const control =
    def.type === 'boolean' ? (
      select([
        { value: 'yes', label: 'Yes' },
        { value: 'no', label: 'No' },
      ])
    ) : def.options && def.type === 'string' ? (
      select(def.options.map((o) => ({ value: o, label: o })))
    ) : (
      <Input
        aria-label={label}
        type={def.type === 'string' && def.key.endsWith('Date') ? 'date' : 'text'}
        inputMode={def.type === 'number' ? 'decimal' : undefined}
        placeholder={def.type === 'string[]' ? 'a, b, c, or “none”' : 'Don’t know'}
        value={e.value}
        onChange={(ev) => set(ev.target.value)}
      />
    );
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold">{label}</span>
      <div className="flex flex-wrap gap-2">
        <div className="min-w-32 flex-1">{control}</div>
        {(e.value !== '' || e.trust === 'unavailable') && (
          <Select value={e.trust} onValueChange={(t) => onChange({ ...e, trust: t as Trust })}>
            <SelectTrigger aria-label={`How sure are we about ${label}`} className="w-36 shrink-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(TRUST_LABEL) as Trust[]).map((t) => (
                <SelectItem key={t} value={t}>
                  {TRUST_LABEL[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
    </div>
  );
}

interface Response {
  source: Source;
  label: string;
  version: number;
  fields: FieldDef[];
  geo?: GeoReport;
  checklist: Checklist;
  questions: RankedQuestion[];
}

interface Lookup {
  geo: GeoReport;
  fields?: FieldDef[];
}

interface Request {
  source: Source;
  context: TripContext;
  destination: { airport?: string; country?: string } | undefined;
}

/** Dates live in the "Where to" panel, so the long form skips them. */
const IN_TOP_PANEL = new Set(['trip.startDate', 'trip.endDate']);

const asString = (e: Entry | undefined) => (e && e.value !== '' ? e.value : undefined);

export function SimulatorView() {
  const [source, setSource] = useState<Source>('starter');
  const [trip, setTrip] = useState<Values>({});
  const [travellers, setTravellers] = useState<Traveller[]>([]);
  const [userState, setUserState] = useState<Record<string, UserState>>({});
  const [custom, setCustom] = useState<Array<Omit<CustomItem, 'user'>>>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [airport, setAirport] = useState('');
  const [country, setCountry] = useState('');
  const [request, setRequest] = useState<Request | null>(null);
  const [autoGenerate, setAutoGenerate] = useState(false);
  const [result, setResult] = useState<Response | null>(null);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [fields, setFields] = useState<FieldDef[]>(STANDARD_FIELDS);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [newItem, setNewItem] = useState('');
  const previous = useRef<Checklist | undefined>(undefined);
  const sequence = useRef(0);
  const lookupSequence = useRef(0);
  const counter = useRef(1);

  // The standard fields are always understood, even when the chosen rules do not list them, so the
  // month picked on the weather chart and the trip dates reach the engine whichever rules are used.
  const contextFields = useMemo(
    () => [...fields, ...STANDARD_FIELDS.filter((s) => !fields.some((f) => f.key === s.key))],
    [fields],
  );
  const context = useMemo<TripContext>(
    () => ({
      trip: buildFields(contextFields, 'trip.', trip),
      travellers: travellers.map((t) => ({
        id: t.id,
        fields: buildFields(contextFields, 'traveller.', t.values),
      })),
    }),
    [contextFields, trip, travellers],
  );

  const destination = useMemo(() => {
    const a = /^[A-Za-z]{3}$/.test(airport.trim()) ? airport.trim().toUpperCase() : undefined;
    const c = /^[A-Za-z]{2}$/.test(country.trim()) ? country.trim().toUpperCase() : undefined;
    return a || c ? { ...(a ? { airport: a } : {}), ...(c ? { country: c } : {}) } : undefined;
  }, [airport, country]);

  const startDate = asString(trip['trip.startDate']);
  const endDate = asString(trip['trip.endDate']);
  const monthEntry = asString(trip['trip.month']);

  /** The month the chart highlights: the one chosen by hand, else the month of the start date. */
  const month = useMemo(() => {
    const picked = Number(monthEntry);
    if (Number.isInteger(picked) && picked >= 1 && picked <= 12) return picked;
    const at = startDate ? Date.parse(startDate) : NaN;
    return Number.isNaN(at) ? undefined : new Date(at).getUTCMonth() + 1;
  }, [monthEntry, startDate]);

  // Live preview of the destination and its weather. It never builds the list.
  useEffect(() => {
    const mine = ++lookupSequence.current;
    setLookingUp(true);
    const timer = setTimeout(async () => {
      const given = (value: string | undefined) =>
        value ? { value, status: 'confirmed', source: 'customer' } : undefined;
      const tripFields = Object.fromEntries(
        Object.entries({
          'trip.startDate': given(startDate),
          'trip.endDate': given(endDate),
          'trip.month': given(monthEntry),
        }).filter(([, v]) => v),
      );
      try {
        const res = await apiFetch<Lookup>('/api/v1/admin/packing/simulate', {
          method: 'POST',
          body: JSON.stringify({
            source,
            lookupOnly: true,
            context: { trip: tripFields, travellers: [] },
            destination,
          }),
        });
        if (mine !== lookupSequence.current) return;
        setLookup(res);
        const incoming = res.fields;
        if (incoming) {
          setFields((cur) => (JSON.stringify(cur) === JSON.stringify(incoming) ? cur : incoming));
        }
      } catch {
        if (mine === lookupSequence.current) setLookup(null);
      } finally {
        if (mine === lookupSequence.current) setLookingUp(false);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [source, destination, startDate, endDate, monthEntry]);

  const generate = () => {
    previous.current = undefined;
    setError(null);
    setRequest({ source, context, destination });
  };

  // A preset fills the form and builds its list straight away.
  useEffect(() => {
    if (!autoGenerate) return;
    setAutoGenerate(false);
    previous.current = undefined;
    setError(null);
    setRequest({ source, context, destination });
  }, [autoGenerate, source, context, destination]);

  // Builds the list when asked, and again when you pack, remove or add an item on it.
  useEffect(() => {
    if (!request) return;
    const mine = ++sequence.current;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch<Response>('/api/v1/admin/packing/simulate', {
          method: 'POST',
          body: JSON.stringify({
            source: request.source,
            context: request.context,
            userState,
            customItems: custom,
            skippedQuestions: skipped,
            destination: request.destination,
            previous: previous.current,
          }),
        });
        if (mine !== sequence.current) return;
        previous.current = res.checklist;
        setResult(res);
        setError(null);
        setErrorCode(null);
      } catch (e) {
        if (mine === sequence.current) {
          setResult(null);
          setErrorCode(e instanceof ClientApiError ? e.code : null);
          setError(
            e instanceof ClientApiError ? e.message : 'Could not build the list. Try again.',
          );
        }
      } finally {
        if (mine === sequence.current) setLoading(false);
      }
    }, 100);
    return () => clearTimeout(timer);
  }, [request, userState, custom, skipped]);

  /** True when the trip details were changed after the list on screen was built. */
  const stale =
    request !== null &&
    JSON.stringify({ source, context, destination }) !== JSON.stringify(request);

  const nameOf = (id: string) => {
    if (id === 'unspecified') return 'Everyone';
    const at = travellers.findIndex((t) => t.id === id);
    return at >= 0 ? `Traveller ${at + 1}` : id;
  };
  const patchUser = (id: string, patch: Partial<UserState>) =>
    setUserState((p) => ({ ...p, [id]: { state: 'pending', ...p[id], ...patch } }));

  const resetState = (nextTrip: Values, nextTravellers: Values[]) => {
    previous.current = undefined;
    setTrip(nextTrip);
    setTravellers(nextTravellers.map((values) => ({ id: `t${counter.current++}`, values })));
    setUserState({});
    setCustom([]);
    setSkipped([]);
  };
  const startOver = () => {
    resetState({}, []);
    setAirport('');
    setCountry('');
    setRequest(null);
    setResult(null);
    setError(null);
  };

  const addItem = (e: FormEvent) => {
    e.preventDefault();
    const label = newItem.trim();
    if (!label) return;
    setCustom((p) => [...p, { id: `custom-${Date.now()}`, label, quantity: 1, bag: 'either' }]);
    setNewItem('');
  };

  const setDate = (key: 'trip.startDate' | 'trip.endDate', value: string) =>
    setTrip((p) => ({ ...p, [key]: ok(value) }));

  const travellerDefs = fields.filter((f) => f.key.startsWith('traveller.'));
  const groups = useMemo(() => {
    const tripDefs = fields.filter((f) => f.key.startsWith('trip.') && !IN_TOP_PANEL.has(f.key));
    const used = new Set<string>();
    const out = GROUPS.map((g) => ({
      title: g.title,
      defs: tripDefs.filter(
        (d) => g.keys.includes(d.key.slice(5)) && !used.has(d.key) && used.add(d.key),
      ),
    }));
    const rest = tripDefs.filter((d) => !used.has(d.key));
    if (rest.length) out.push({ title: 'Other', defs: rest });
    return out.filter((g) => g.defs.length > 0);
  }, [fields]);

  const geo = lookup?.geo ?? result?.geo;
  const place = geo?.place;
  const hasDestination = destination !== undefined;
  const airportHint =
    airport.trim() !== '' && !/^[A-Za-z]{3}$/.test(airport.trim())
      ? 'Airport codes are three letters, like BKK.'
      : 'Three letters, like BKK or DEL.';

  const generateButton = (
    <Button variant="gradient" size="lg" onClick={generate} disabled={loading}>
      {loading ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
      {request ? 'Generate again' : 'Generate packing list'}
    </Button>
  );

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Packing simulator"
        description="Say where the trip is going, press Generate, and see the packing list the rules would give. Nothing is saved."
      />

      <Card>
        <CardContent className="flex flex-col gap-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Destination airport" hint={airportHint}>
              {({ id }) => (
                <Input
                  id={id}
                  value={airport}
                  maxLength={3}
                  autoComplete="off"
                  placeholder="BKK"
                  className="font-mono uppercase tracking-widest"
                  onChange={(e) => setAirport(e.target.value)}
                />
              )}
            </Field>
            <Field label="Country (optional)" hint="Two letters, like TH.">
              {({ id }) => (
                <Input
                  id={id}
                  value={country}
                  maxLength={2}
                  autoComplete="off"
                  placeholder="TH"
                  className="font-mono uppercase tracking-widest"
                  onChange={(e) => setCountry(e.target.value)}
                />
              )}
            </Field>
            <Field label="Leaving on">
              {({ id }) => (
                <Input
                  id={id}
                  type="date"
                  value={startDate ?? ''}
                  onChange={(e) => setDate('trip.startDate', e.target.value)}
                />
              )}
            </Field>
            <Field label="Back on">
              {({ id }) => (
                <Input
                  id={id}
                  type="date"
                  value={endDate ?? ''}
                  min={startDate}
                  onChange={(e) => setDate('trip.endDate', e.target.value)}
                />
              )}
            </Field>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4 border-t border-border pt-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-72 max-w-full">
                <Field label="Rules to use">
                  {({ id }) => (
                    <Select
                      value={source}
                      onValueChange={(v) => {
                        previous.current = undefined;
                        setSource(v as Source);
                      }}
                    >
                      <SelectTrigger id={id} className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="starter">
                          Starter rules (full list, weather aware)
                        </SelectItem>
                        <SelectItem value="sample">Sample rules (invented, for trying)</SelectItem>
                        <SelectItem value="draft">Working copy (not yet published)</SelectItem>
                        <SelectItem value="published">
                          Published rules (what customers get)
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                </Field>
              </div>
              {(source === 'sample' || source === 'starter') && (
                <div className="flex flex-wrap gap-2" aria-label="Example trips">
                  {SAMPLE_PRESETS.map((p) => (
                    <Button
                      key={p.name}
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        resetState(p.trip, p.travellers);
                        setAutoGenerate(true);
                      }}
                      title={p.hint}
                    >
                      {p.name}
                    </Button>
                  ))}
                </div>
              )}
            </div>
            <div className="ml-auto flex items-center gap-2">
              <Button variant="ghost" onClick={startOver}>
                <RotateCcw /> Start over
              </Button>
              {generateButton}
            </div>
          </div>
        </CardContent>
      </Card>

      {source === 'starter' ? (
        <Alert variant="default">
          <FlaskConical />
          <p>
            <span className="font-semibold">Starter rules.</span> A full, weather-aware list for you
            to review. Copy it into your working copy from the Rules tab, edit it and publish.
          </p>
        </Alert>
      ) : source === 'sample' ? (
        <Alert variant="warning">
          <FlaskConical />
          <p>
            <span className="font-semibold">Sample rules.</span> A small invented set to show how
            the engine behaves. It is not real packing advice. Choose{' '}
            <span className="font-semibold">Published rules</span> to see what customers get.
          </p>
        </Alert>
      ) : (
        result && (
          <Alert variant={source === 'published' ? 'success' : 'default'}>
            <FlaskConical />
            <p>
              <span className="font-semibold">{result.label}.</span>{' '}
              {source === 'draft'
                ? 'This is your working copy. Customers do not see it until you publish.'
                : 'This is what customers get right now.'}
            </p>
          </Alert>
        )
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[22rem_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>More about the trip</CardTitle>
            <CardDescription>
              All optional. Leave anything as “Don’t know”. The small menu beside an answer says how
              sure we are of it.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {groups.map((g, i) => (
              <details
                key={g.title}
                open={i === 0 || source === 'sample'}
                className="group rounded-lg border border-border"
              >
                <summary className="cursor-pointer list-none px-3 py-2 text-sm font-bold">
                  {g.title}
                </summary>
                <div className="flex flex-col gap-3 px-3 pb-3">
                  {g.defs.map((d) => (
                    <FieldControl
                      key={d.key}
                      def={d}
                      entry={trip[d.key]}
                      onChange={(e) => setTrip((p) => ({ ...p, [d.key]: e }))}
                    />
                  ))}
                </div>
              </details>
            ))}

            <div className="flex flex-col gap-3 border-t border-border pt-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold">Travellers</p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setTravellers((p) => [...p, { id: `t${counter.current++}`, values: {} }])
                  }
                >
                  <Plus /> Add
                </Button>
              </div>
              {travellers.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  None added. The list is planned for one unspecified traveller.
                </p>
              )}
              {travellers.map((t, index) => (
                <div key={t.id} className="flex flex-col gap-3 rounded-lg border border-border p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold">Traveller {index + 1}</p>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Remove traveller ${index + 1}`}
                      onClick={() => setTravellers((p) => p.filter((x) => x.id !== t.id))}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  {travellerDefs.map((d) => (
                    <FieldControl
                      key={d.key}
                      def={d}
                      entry={t.values[d.key]}
                      onChange={(e) =>
                        setTravellers((p) =>
                          p.map((x) =>
                            x.id === t.id ? { ...x, values: { ...x.values, [d.key]: e } } : x,
                          ),
                        )
                      }
                    />
                  ))}
                </div>
              ))}
            </div>

            <form onSubmit={addItem} className="flex flex-col gap-2 border-t border-border pt-4">
              <Field label="Add your own item">
                {({ id }) => (
                  <Input
                    id={id}
                    value={newItem}
                    maxLength={80}
                    onChange={(e) => setNewItem(e.target.value)}
                    placeholder="For example, a camera"
                  />
                )}
              </Field>
              <Button type="submit" variant="outline" disabled={!newItem.trim()}>
                <Plus /> Add to list
              </Button>
            </form>

            <div className="border-t border-border pt-4">
              <Button
                variant="gradient"
                size="lg"
                className="w-full"
                onClick={generate}
                disabled={loading}
              >
                {loading ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
                {request ? 'Generate again' : 'Generate packing list'}
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="flex min-w-0 flex-col gap-4" aria-live="polite">
          <DestinationSnapshot geo={geo} defs={fields} />
          {hasDestination && (
            <WeatherCard
              weather={geo?.weather}
              place={place}
              month={month}
              loading={lookingUp}
              hasDestination={hasDestination}
              onPickMonth={(m) => setTrip((p) => ({ ...p, 'trip.month': ok(String(m)) }))}
            />
          )}

          {error && errorCode === 'NO_PUBLISHED_RULES' ? (
            <Alert variant="warning">
              <FlaskConical />
              <div className="flex flex-col gap-2">
                <p>
                  <span className="font-semibold">No rules are published yet</span>, so customers
                  would get an empty list. Load the starter rules in the Rules tab, review them,
                  then Publish.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" asChild>
                    <a href="/packing?tab=rules">Go to Rules</a>
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setSource('starter')}>
                    Preview with starter rules
                  </Button>
                </div>
              </div>
            </Alert>
          ) : (
            error && (
              <Alert variant="destructive">
                <p>{error}</p>
              </Alert>
            )
          )}

          {!request && (
            <Card>
              <CardContent className="flex flex-col items-center gap-3 py-6 text-center">
                <span className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
                  <Luggage className="size-6" aria-hidden />
                </span>
                <h3 className="text-lg font-bold tracking-tight">No packing list yet</h3>
                <p className="max-w-md text-sm text-muted-foreground">
                  Enter where the trip is going and when, then press the button. You can also press
                  it with nothing filled in to see the list everyone gets.
                </p>
                {generateButton}
              </CardContent>
            </Card>
          )}

          {request && !result && loading && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" /> Building the list…
            </p>
          )}

          {request && result && (
            <div className="flex flex-col gap-4">
              {stale && (
                <Alert variant="warning">
                  <RotateCcw />
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>
                      <span className="font-semibold">The trip details have changed.</span> This
                      list was built from the earlier details.
                    </span>
                    <Button size="sm" variant="outline" onClick={generate} disabled={loading}>
                      Generate again
                    </Button>
                  </p>
                </Alert>
              )}
              <div className={loading ? 'opacity-70 transition-opacity' : 'transition-opacity'}>
                <ChecklistPanel
                  checklist={result.checklist}
                  questions={result.questions}
                  nameOf={nameOf}
                  labelOf={(key) => fieldLabel(key, fields, true)}
                  onUser={patchUser}
                  onDeleteCustom={(id) => setCustom((p) => p.filter((c) => c.id !== id))}
                  onSkipQuestion={(key) => setSkipped((p) => [...p, key])}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
