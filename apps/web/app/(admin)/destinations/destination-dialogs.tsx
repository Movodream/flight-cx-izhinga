'use client';

import {
  DESTINATION_CATEGORIES,
  type DestinationDto,
  type DestinationImportResult,
} from '@izhinga/contracts';
import {
  CircleAlert,
  Compass,
  LoaderCircle,
  MapPin,
  NotebookPen,
  Plane,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Combobox } from '@/components/combobox';
import { Field } from '@/components/field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { apiFetch, ClientApiError } from '@/lib/client';
import { DESTINATION_LABEL } from '@/lib/labels';
import type { CityChoice } from './destinations-view';

export type Country = { code: string; name: string };

/** "DEL, goi" → ["DEL","GOI"]. Anything that is not 3 letters is kept so the server can say so. */
export const parseCodes = (text: string) =>
  text
    .split(/[\s,;]+/)
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);

/** "28.6129, 77.2295" (as Google Maps copies it) → the two numbers, or null. */
export function parsePosition(text: string): { latitude: number; longitude: number } | null {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  if (!m) return null;
  return { latitude: Number(m[1]), longitude: Number(m[2]) };
}

type Form = {
  country: string;
  city: string;
  name: string;
  category: string;
  position: string;
  order: string;
  airports: string;
  note: string;
  verified: boolean;
};

const LAST_KEY = 'destinations.lastCity';

function blank(country: string): Form {
  return {
    country,
    city: '',
    name: '',
    category: '',
    position: '',
    order: '',
    airports: '',
    note: '',
    verified: true,
  };
}

function fromDto(d: DestinationDto): Form {
  return {
    country: d.country,
    city: d.city,
    name: d.name,
    category: d.category,
    position: `${d.latitude}, ${d.longitude}`,
    order: String(d.order),
    airports: d.airportCodes.join(', '),
    note: d.note ?? '',
    verified: d.verified,
  };
}

/** Add or change one destination. */
export function DestinationDrawer({
  destination,
  countries,
  cities,
  onClose,
  onSaved,
  onAddedAnother,
}: {
  destination: DestinationDto | null;
  countries: Country[];
  cities: CityChoice[];
  onClose: () => void;
  onSaved: (name: string, isNew: boolean) => void;
  onAddedAnother: (name: string) => void;
}) {
  const [form, setForm] = useState<Form>(() => {
    if (destination) return fromDto(destination);
    let start = blank('IN');
    try {
      const last = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null') as {
        country?: string;
        city?: string;
        airports?: string;
      } | null;
      if (last?.city) {
        start = {
          ...start,
          country: last.country ?? 'IN',
          city: last.city,
          airports: last.airports ?? '',
        };
      }
    } catch {
      /* the first one just starts empty */
    }
    return start;
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [airportsTouched, setAirportsTouched] = useState(Boolean(destination));
  const nameRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const cityNames = cities.filter((c) => c.country === form.country).map((c) => c.city);

  function changeCity(city: string) {
    setForm((f) => {
      const known = cities.find(
        (c) => c.country === f.country && c.city.toLowerCase() === city.trim().toLowerCase(),
      );
      // A city that already has destinations brings its airports along, unless they were typed.
      return {
        ...f,
        city,
        airports: known && !airportsTouched ? known.airportCodes.join(', ') : f.airports,
      };
    });
  }

  async function save(addAnother: boolean) {
    setBusy(true);
    setErrors({});
    setFormError(null);
    const point = parsePosition(form.position);
    const positionProblem = 'Enter latitude and longitude, for example 28.6129, 77.2295';
    const order = form.order.trim() === '' ? undefined : Number(form.order);
    const payload = {
      country: form.country,
      city: form.city,
      name: form.name,
      category: form.category,
      // A position that cannot be read is left out, so the server still reports every other problem.
      ...(point ?? {}),
      ...(order !== undefined ? { order } : {}),
      note: form.note,
      verified: form.verified,
      airportCodes: parseCodes(form.airports),
    };
    try {
      if (destination) {
        await apiFetch(`/api/v1/admin/popular-destinations/${destination.id}`, {
          method: 'PUT',
          body: JSON.stringify({ ...payload, expectedVersion: destination.version }),
        });
      } else {
        await apiFetch('/api/v1/admin/popular-destinations', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      try {
        localStorage.setItem(
          LAST_KEY,
          JSON.stringify({ country: form.country, city: form.city, airports: form.airports }),
        );
      } catch {
        /* private mode */
      }
      if (addAnother && !destination) {
        onAddedAnother(form.name);
        setForm((f) => ({ ...blank(f.country), city: f.city, airports: f.airports }));
        setBusy(false);
        scrollRef.current?.scrollTo({ top: 0 });
        nameRef.current?.focus();
        return;
      }
      onSaved(form.name, !destination);
    } catch (err) {
      if (err instanceof ClientApiError) {
        const fe = { ...err.fieldErrors };
        const air = Object.entries(fe).find(([k]) => k.startsWith('airportCodes'));
        if (air) fe.airportCodes = air[1];
        if (fe.latitude || fe.longitude) fe.position = fe.latitude ?? fe.longitude ?? '';
        if (!point) fe.position = positionProblem;
        setErrors(fe);
        setFormError(err.message);
      } else setFormError('Could not save. Try again.');
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void save(false);
  }

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="sm:max-w-[34rem]">
        <SheetHeader className="flex-row items-center gap-3.5">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary/15 to-primary/5 text-primary">
            <Compass className="size-5" />
          </span>
          <div className="min-w-0">
            <SheetTitle className="truncate">
              {destination ? destination.name : 'Add a popular destination'}
            </SheetTitle>
            <SheetDescription>
              Hotels are suggested near the destinations of the traveller’s city.
            </SheetDescription>
          </div>
        </SheetHeader>
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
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
            <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 shadow-xs">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <MapPin className="size-4 text-primary" /> City
              </h3>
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
                      onChange={(v) => set('country', v)}
                      placeholder="Choose a country"
                      searchPlaceholder="Search countries"
                      invalid={invalid}
                      describedBy={describedBy}
                    />
                  )}
                </Field>
                <Field label="City" error={errors.city} hint="Pick one, or type a new city">
                  {({ id, describedBy, invalid }) => (
                    <>
                      <Input
                        id={id}
                        name="city"
                        list={`${id}-cities`}
                        value={form.city}
                        onChange={(e) => changeCity(e.target.value)}
                        aria-invalid={invalid}
                        aria-describedby={describedBy}
                        maxLength={80}
                        autoComplete="off"
                      />
                      <datalist id={`${id}-cities`}>
                        {cityNames.map((c) => (
                          <option key={c} value={c} />
                        ))}
                      </datalist>
                    </>
                  )}
                </Field>
              </div>
              <Field
                label="Airports it serves"
                error={errors.airportCodes}
                hint="3-letter codes, separated by commas. Passengers landing there get hotel suggestions around this city."
              >
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    value={form.airports}
                    onChange={(e) => {
                      setAirportsTouched(true);
                      set('airports', e.target.value);
                    }}
                    placeholder="DEL"
                    aria-invalid={invalid}
                    aria-describedby={describedBy}
                    autoComplete="off"
                  />
                )}
              </Field>
            </section>

            <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 shadow-xs">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <Compass className="size-4 text-primary" /> The destination
              </h3>
              <Field label="Name" error={errors.name}>
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    ref={nameRef}
                    name="destination-name"
                    value={form.name}
                    onChange={(e) => set('name', e.target.value)}
                    maxLength={120}
                    placeholder="India Gate, or Hazrat Nizamuddin railway station"
                    aria-invalid={invalid}
                    aria-describedby={describedBy}
                  />
                )}
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Category" error={errors.category}>
                  {({ id, invalid }) => (
                    <Select value={form.category} onValueChange={(v) => set('category', v)}>
                      <SelectTrigger id={id} aria-invalid={invalid}>
                        <SelectValue placeholder="Choose a category" />
                      </SelectTrigger>
                      <SelectContent>
                        {DESTINATION_CATEGORIES.map((c) => (
                          <SelectItem key={c} value={c}>
                            {DESTINATION_LABEL[c]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </Field>
                <Field
                  label="Position in the list"
                  error={errors.order}
                  hint="Leave empty to add at the end"
                >
                  {({ id, describedBy, invalid }) => (
                    <Input
                      id={id}
                      inputMode="numeric"
                      value={form.order}
                      onChange={(e) => set('order', e.target.value.replace(/\D/g, '').slice(0, 3))}
                      aria-invalid={invalid}
                      aria-describedby={describedBy}
                    />
                  )}
                </Field>
              </div>
              <Field
                label="Latitude, longitude"
                error={errors.position}
                hint="Right-click the spot in Google Maps and click the numbers to copy them"
              >
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    value={form.position}
                    onChange={(e) => set('position', e.target.value)}
                    placeholder="28.6129, 77.2295"
                    aria-invalid={invalid}
                    aria-describedby={describedBy}
                    autoComplete="off"
                  />
                )}
              </Field>
            </section>

            <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 shadow-xs">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <NotebookPen className="size-4 text-primary" /> Notes
              </h3>
              <Field label="Note" error={errors.note} hint="Optional. Up to 400 characters">
                {({ id, describedBy, invalid }) => (
                  <Textarea
                    id={id}
                    value={form.note}
                    onChange={(e) => set('note', e.target.value)}
                    rows={3}
                    maxLength={400}
                    aria-invalid={invalid}
                    aria-describedby={describedBy}
                  />
                )}
              </Field>
              <label className="flex items-center justify-between gap-4 rounded-xl border border-border bg-secondary/30 p-3">
                <span>
                  <span className="block text-sm font-semibold">Position and name checked</span>
                  <span className="block text-xs text-muted-foreground">
                    Turn off when someone still needs to check it
                  </span>
                </span>
                <Switch checked={form.verified} onCheckedChange={(v) => set('verified', v)} />
              </label>
            </section>
          </div>
          <SheetFooter className="items-center justify-end">
            <div className="flex flex-1 justify-end gap-2 sm:flex-none">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              {!destination && (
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
                {busy ? 'Saving…' : destination ? 'Save changes' : 'Save'}
              </Button>
            </div>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}

export function DestinationDeleteDialog({
  destination: d,
  onClose,
  onDeleted,
}: {
  destination: DestinationDto;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  async function confirm() {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/admin/popular-destinations/${d.id}`, { method: 'DELETE' });
      onDeleted();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete the destination.');
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <span className="grid size-11 place-items-center rounded-full bg-destructive/10 text-destructive">
          <Trash2 className="size-5" />
        </span>
        <DialogTitle>Delete {d.name}?</DialogTitle>
        <DialogDescription>
          Hotel suggestions in {d.city} will no longer be made near it. This cannot be undone.
        </DialogDescription>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={busy} onClick={() => void confirm()}>
            {busy ? <LoaderCircle className="animate-spin" /> : <Trash2 />}
            {busy ? 'Deleting…' : 'Delete destination'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Sets the airports for every destination of one city. */
export function CityAirportsDialog({
  city,
  onClose,
  onSaved,
}: {
  city: CityChoice;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [text, setText] = useState(city.airportCodes.join(', '));
  const [hotelCode, setHotelCode] = useState(city.hotelCityCode ?? '');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setCodeError(null);
    try {
      await apiFetch('/api/v1/admin/popular-destinations/city-airports', {
        method: 'PUT',
        body: JSON.stringify({
          country: city.country,
          city: city.city,
          airportCodes: parseCodes(text),
          hotelCityCode: hotelCode.trim() === '' ? null : hotelCode.trim(),
        }),
      });
      onSaved();
    } catch (err) {
      const air =
        err instanceof ClientApiError
          ? Object.entries(err.fieldErrors).find(([k]) => k.startsWith('airportCodes'))?.[1]
          : undefined;
      const code = err instanceof ClientApiError ? err.fieldErrors.hotelCityCode : undefined;
      setCodeError(code ?? null);
      setError(air ?? (code ? null : err instanceof Error ? err.message : 'Could not save.'));
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <span className="grid size-11 place-items-center rounded-full bg-secondary text-primary">
          <Plane className="size-5" />
        </span>
        <DialogTitle>Settings for {city.city}</DialogTitle>
        <DialogDescription>
          Passengers landing at these airports get hotel suggestions near the {city.count}{' '}
          destinations in {city.city}. These settings apply to every destination of the city.
        </DialogDescription>
        <form onSubmit={save} className="flex flex-col gap-4">
          <Field
            label="Airport codes"
            error={error ?? undefined}
            hint="For example DEL, or GOI, GOX"
          >
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                value={text}
                onChange={(e) => setText(e.target.value)}
                aria-invalid={invalid}
                aria-describedby={describedBy}
                autoComplete="off"
                autoFocus
              />
            )}
          </Field>
          <Field
            label="Hotel city code"
            error={codeError ?? undefined}
            hint="The number the hotel search uses for this city. Leave empty until you have it."
          >
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                value={hotelCode}
                onChange={(e) => setHotelCode(e.target.value)}
                aria-invalid={invalid}
                aria-describedby={describedBy}
                inputMode="numeric"
                autoComplete="off"
                placeholder="128734"
              />
            )}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="gradient" disabled={busy}>
              {busy && <LoaderCircle className="animate-spin" />}
              Save settings
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Adds destinations from a JSON file. Rows already in the list are left as they are. */
export function ImportDialog({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DestinationImportResult | null>(null);

  async function choose(file: File | undefined) {
    if (!file) return;
    setError(null);
    setResult(null);
    if (file.size > 1024 * 1024) {
      setError('That file is larger than 1 MB. Split it into smaller files.');
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      setError('That file is not valid JSON.');
      return;
    }
    const list = Array.isArray(parsed)
      ? parsed
      : (parsed as { destinations?: unknown })?.destinations;
    if (!Array.isArray(list)) {
      setError('The file needs a "destinations" list.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<DestinationImportResult>(
        '/api/v1/admin/popular-destinations/import',
        { method: 'POST', body: JSON.stringify({ destinations: list }) },
      );
      setResult(res);
      if (res.inserted > 0) onImported();
    } catch (err) {
      // The server names the problem per field, for example "destinations: The file has no destinations".
      const detail = err instanceof ClientApiError ? Object.values(err.fieldErrors)[0] : undefined;
      setError(detail ?? (err instanceof Error ? err.message : 'Could not import the file.'));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <span className="grid size-11 place-items-center rounded-full bg-secondary text-primary">
          <Upload className="size-5" />
        </span>
        <DialogTitle>Import destinations from a file</DialogTitle>
        <DialogDescription>
          Choose a JSON file with a list of destinations. Ones already in the list (same country,
          city and name) are left exactly as they are, so nothing your team corrected is
          overwritten.
        </DialogDescription>
        {error && (
          <Alert variant="destructive">
            <CircleAlert />
            <span>{error}</span>
          </Alert>
        )}
        {result && (
          <div className="flex flex-col gap-2 rounded-xl border border-border bg-secondary/30 p-3.5 text-sm">
            <p>
              <strong>{result.inserted}</strong> added, <strong>{result.skipped}</strong> already
              there, <strong>{result.invalid.length}</strong> not valid.
            </p>
            {result.invalid.length > 0 && (
              <ul className="max-h-40 list-disc overflow-y-auto pl-5 text-xs text-muted-foreground">
                {result.invalid.map((r) => (
                  <li key={r.row}>
                    Row {r.row}
                    {r.name ? ` (${r.name})` : ''}: {r.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          hidden
          aria-label="Choose a file"
          onChange={(e) => void choose(e.target.files?.[0])}
        />
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {result ? 'Done' : 'Cancel'}
          </Button>
          <Button variant="gradient" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <LoaderCircle className="animate-spin" /> : <Upload />}
            {busy ? 'Importing…' : 'Choose a file'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
