'use client';

import { MapPin } from 'lucide-react';
import type { FieldDef } from '@izhinga/packing-engine';
import type { GeoReport } from '@/lib/packing-geo';
import { Card, CardContent } from '@/components/ui/card';
import { fieldLabel, sourceLabel } from './labels';

const coord = (n: number, pos: string, neg: string) =>
  `${Math.abs(n).toFixed(2)}° ${n >= 0 ? pos : neg}`;

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function valueText(value: unknown): string {
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

function Fact({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={muted ? 'text-sm text-muted-foreground' : 'text-sm font-semibold'}>{value}</dd>
    </div>
  );
}

/** What the reference data knows about the destination, in words, with every fact's source one click away. */
export function DestinationSnapshot({
  geo,
  defs,
}: {
  geo: GeoReport | undefined;
  defs: FieldDef[];
}) {
  const place = geo?.place;
  if (!geo || !place) {
    const missing = geo?.trail.find((t) => /not in the reference data/i.test(t));
    return missing ? (
      <Card>
        <CardContent className="flex items-center gap-3 text-sm text-muted-foreground">
          <MapPin className="size-5 shrink-0" aria-hidden />
          {missing} Check the code, or add the airport in Places and climate data.
        </CardContent>
      </Card>
    ) : null;
  }

  const fact = (field: string) => geo.added.find((a) => a.field === field)?.value;
  const band = fact('trip.latitudeBand');
  const hemisphere = fact('trip.hemisphere');
  const plugs = fact('trip.plugTypes');
  const volts = fact('trip.voltageV');
  const title = [place.city ?? place.airportName, place.countryName].filter(Boolean).join(', ');
  const sub = [
    place.airportName && place.airportCode
      ? `${place.airportName} (${place.airportCode})`
      : place.airportName,
    place.region,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <MapPin className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-lg font-bold tracking-tight">{title || 'Destination'}</h3>
            {sub && <p className="text-sm text-muted-foreground">{sub}</p>}
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          {place.latitude !== undefined && place.longitude !== undefined && (
            <Fact
              label="Coordinates"
              value={`${coord(place.latitude, 'N', 'S')}, ${coord(place.longitude, 'E', 'W')}`}
            />
          )}
          {place.elevationM !== undefined && (
            <Fact label="Height above sea" value={`${place.elevationM} m`} />
          )}
          {typeof band === 'string' && (
            <Fact
              label="Climate zone"
              value={`${capital(band)}${typeof hemisphere === 'string' ? `, ${hemisphere}ern hemisphere` : ''}`}
            />
          )}
          <Fact
            label="Plugs and voltage"
            value={
              Array.isArray(plugs) && typeof volts === 'number'
                ? `Type ${plugs.join(', ')} · ${volts} V`
                : 'Not on file yet'
            }
            muted={!(Array.isArray(plugs) && typeof volts === 'number')}
          />
        </dl>
        {geo.added.length > 0 && (
          <details className="group text-sm">
            <summary className="w-fit cursor-pointer rounded-md px-1 text-xs font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
              Show every fact added ({geo.added.length})
            </summary>
            <ul className="mt-2 grid gap-1 sm:grid-cols-2">
              {geo.added.map((a, i) => (
                <li
                  key={`${a.field}-${i}`}
                  className="flex min-w-0 flex-col gap-0.5 rounded-md bg-muted/50 px-3 py-2"
                >
                  <span className="text-xs font-medium text-muted-foreground">
                    {fieldLabel(a.field, defs, true)}
                  </span>
                  <span className="min-w-0 break-words text-sm font-semibold [overflow-wrap:anywhere]">
                    {a.status === 'stale' ? 'out of date' : valueText(a.value)}
                  </span>
                  <span className="text-[11px] text-muted-foreground">{sourceLabel(a.source)}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </CardContent>
    </Card>
  );
}
