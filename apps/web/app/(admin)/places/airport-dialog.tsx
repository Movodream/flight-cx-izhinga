'use client';

import { LoaderCircle } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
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
import { apiFetch, ClientApiError } from '@/lib/client';

export type NewAirport = { iata: string; name: string; city?: string };

/** "28.5562, 77.1000" as latitude and longitude, or null when it is not two numbers in range. */
function parseCoordinates(text: string): { latitude: number; longitude: number } | null {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  if (!m) return null;
  const latitude = Number(m[1]);
  const longitude = Number(m[2]);
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
}

/** Lets the team add an airport that is missing from the list. */
export function AddAirportDialog({
  countries,
  country: startCountry,
  city: startCity,
  onClose,
  onAdded,
}: {
  countries: Array<{ code: string; name: string }>;
  country: string;
  city: string;
  onClose: () => void;
  onAdded: (airport: NewAirport, country: string) => void;
}) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [country, setCountry] = useState(startCountry);
  const [cityText, setCityText] = useState(startCity);
  const [cities, setCities] = useState<string[]>([]);
  const [typing, setTyping] = useState(false);
  const [coords, setCoords] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The cities that already have an airport in the chosen country.
  useEffect(() => {
    if (!country) {
      setCities([]);
      return;
    }
    let live = true;
    apiFetch<{ cities: string[] }>(`/api/v1/admin/geography/cities?country=${country}`)
      .then((r) => live && setCities(r.cities))
      .catch(() => live && setCities([]));
    return () => {
      live = false;
    };
  }, [country]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setErrors({});
    setFormError(null);
    if (!country) {
      setErrors({ country: 'Choose the country' });
      return;
    }
    if (!cityText.trim()) {
      setErrors({ city: 'Choose or enter the city' });
      return;
    }
    const point = parseCoordinates(coords);
    if (!point) {
      setErrors({ coords: 'Enter latitude and longitude, for example 28.5562, 77.1000' });
      return;
    }
    setBusy(true);
    try {
      const { airport } = await apiFetch<{ airport: NewAirport }>(
        '/api/v1/admin/geography/airports',
        {
          method: 'POST',
          body: JSON.stringify({
            iata: code,
            name,
            city: cityText,
            country,
            ...point,
          }),
        },
      );
      onAdded(airport, country);
    } catch (err) {
      if (err instanceof ClientApiError) {
        setErrors(
          err.code === 'DUPLICATE'
            ? { iata: 'An airport with this code already exists' }
            : err.fieldErrors,
        );
        setFormError(err.code === 'DUPLICATE' ? null : err.message);
      } else setFormError('Could not add the airport. Try again.');
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle>Add an airport</DialogTitle>
        <DialogDescription>
          For an airport that is not in the list. It can be chosen straight away.
        </DialogDescription>
        <form onSubmit={submit} className="flex flex-col gap-4">
          {formError && <Alert variant="destructive">{formError}</Alert>}
          <div className="grid grid-cols-2 gap-4">
            <Field label="Country" error={errors.country}>
              {({ id, describedBy, invalid }) => (
                <Combobox
                  id={id}
                  value={country}
                  options={countries.map((c) => ({ value: c.code, label: c.name, hint: c.code }))}
                  onChange={(code) => {
                    setCountry(code);
                    setCityText('');
                    setTyping(false);
                  }}
                  placeholder="Choose a country"
                  searchPlaceholder="Search countries"
                  emptyText="No country matches"
                  invalid={invalid}
                  describedBy={describedBy}
                />
              )}
            </Field>
            <Field label="City" error={errors.city}>
              {({ id, describedBy, invalid }) =>
                typing ? (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    maxLength={80}
                    value={cityText}
                    onChange={(e) => setCityText(e.target.value)}
                  />
                ) : (
                  <Combobox
                    id={id}
                    value={cityText}
                    options={[
                      ...(cityText && !cities.includes(cityText)
                        ? [{ value: cityText, label: cityText }]
                        : []),
                      ...cities.map((c) => ({ value: c, label: c })),
                    ]}
                    disabled={!country}
                    onChange={setCityText}
                    placeholder={country ? 'Choose a city' : 'Choose a country first'}
                    searchPlaceholder="Search cities"
                    emptyText="No city matches"
                    invalid={invalid}
                    describedBy={describedBy}
                  />
                )
              }
            </Field>
          </div>
          <button
            type="button"
            className="-mt-2 self-start text-sm text-primary underline underline-offset-2"
            onClick={() => {
              setTyping((t) => !t);
              setCityText('');
            }}
          >
            {typing ? 'Choose the city from the list' : 'City not listed? Type it'}
          </button>
          <Field label="Airport code" hint="3 letters" error={errors.iata}>
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                aria-invalid={invalid}
                required
                maxLength={3}
                autoCapitalize="characters"
                className="max-w-28 uppercase"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
              />
            )}
          </Field>
          <Field label="Airport name" error={errors.name}>
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                aria-invalid={invalid}
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field
            label="Location"
            hint="Latitude and longitude. In Google Maps, right-click the airport and click the numbers to copy them"
            error={errors.coords}
          >
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                aria-invalid={invalid}
                required
                inputMode="decimal"
                placeholder="31.7096, 74.7973"
                value={coords}
                onChange={(e) => setCoords(e.target.value)}
              />
            )}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="gradient" disabled={busy}>
              {busy && <LoaderCircle className="animate-spin" />}
              {busy ? 'Adding…' : 'Add airport'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
