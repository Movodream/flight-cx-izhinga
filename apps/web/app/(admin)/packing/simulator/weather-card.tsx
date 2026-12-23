'use client';

import { ChartColumn, CloudOff, CloudSun, Table } from 'lucide-react';
import { useState } from 'react';
import type { PlaceReport, WeatherReport } from '@/lib/packing-geo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { MONTHS } from './labels';

type Climate = NonNullable<WeatherReport['climate']>;
type MonthNormal = Climate['months'][number];

/** Round axis limits and ticks so the gridlines land on friendly numbers. */
function scaleOf(min: number, max: number, target: number) {
  const span = Math.max(max - min, 1);
  const raw = span / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let t = lo; t <= hi + step / 2; t += step) ticks.push(Math.round(t * 100) / 100);
  return { lo, hi, ticks };
}

const deg = (n: number) => `${Math.round(n)}°`;
const monthShort = (i: number) => (MONTHS[i] ?? '').slice(0, 3);
const describe = (m: MonthNormal, i: number) =>
  `${MONTHS[i]}: daytime high ${Math.round(m.tMaxC)} degrees, night low ${Math.round(m.tMinC)} degrees, ${Math.round(m.rainMm)} millimetres of rain`;

interface ColumnsProps {
  title: string;
  unit: string;
  months: MonthNormal[];
  /** 1 to 12, or undefined when no month is chosen yet. */
  selected: number | undefined;
  hovered: number | null;
  onHover: (month: number | null) => void;
  onPick: (month: number) => void;
  kind: 'temperature' | 'rain';
  height: number;
}

/** One month per column. The columns are buttons: hover or focus to read, press to pick that month. */
function MonthColumns({
  title,
  unit,
  months,
  selected,
  hovered,
  onHover,
  onPick,
  kind,
  height,
}: ColumnsProps) {
  const scale =
    kind === 'temperature'
      ? scaleOf(Math.min(...months.map((m) => m.tMinC)), Math.max(...months.map((m) => m.tMaxC)), 4)
      : scaleOf(0, Math.max(10, ...months.map((m) => m.rainMm)), 3);
  const span = scale.hi - scale.lo || 1;
  const pct = (v: number) => ((v - scale.lo) / span) * 100;

  return (
    <figure className="flex flex-col gap-1.5" aria-label={title}>
      <figcaption className="text-xs font-semibold text-muted-foreground">
        {title} <span className="font-normal">({unit})</span>
      </figcaption>
      <div className="mt-3 flex gap-2">
        <div
          className="relative w-8 shrink-0 text-right text-[11px] text-muted-foreground"
          style={{ height }}
          aria-hidden
        >
          {scale.ticks.map((t) => (
            <span
              key={t}
              className="absolute right-0 translate-y-1/2 tabular-nums"
              style={{ bottom: `${pct(t)}%` }}
            >
              {t}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1" style={{ height }}>
          {scale.ticks.map((t) => (
            <div
              key={t}
              aria-hidden
              className={cn(
                'absolute inset-x-0 border-t',
                t === 0 && kind === 'temperature' ? 'border-foreground/25' : 'border-border',
              )}
              style={{ bottom: `${pct(t)}%` }}
            />
          ))}
          <div className="absolute inset-0 grid grid-cols-12">
            {months.map((m, i) => {
              const month = i + 1;
              const isSelected = selected === month;
              const isHover = hovered === month;
              const tone =
                selected === undefined
                  ? 'bg-primary/60'
                  : isSelected
                    ? 'bg-primary'
                    : isHover
                      ? 'bg-primary/45'
                      : 'bg-[#d6cfe9]';
              const from = kind === 'temperature' ? pct(m.tMinC) : 0;
              const size = kind === 'temperature' ? pct(m.tMaxC) - pct(m.tMinC) : pct(m.rainMm);
              return (
                <button
                  key={month}
                  type="button"
                  aria-label={describe(m, i)}
                  aria-pressed={isSelected}
                  onClick={() => onPick(month)}
                  onPointerEnter={() => onHover(month)}
                  onPointerLeave={() => onHover(null)}
                  onFocus={() => onHover(month)}
                  onBlur={() => onHover(null)}
                  className="group relative h-full rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span
                    aria-hidden
                    className={cn(
                      'absolute left-1/2 w-2.5 -translate-x-1/2 transition-colors',
                      kind === 'temperature' ? 'rounded-full' : 'rounded-t-[4px]',
                      tone,
                    )}
                    style={{
                      bottom: `${from}%`,
                      height: `max(${size}%, ${kind === 'temperature' ? 8 : m.rainMm > 0 ? 2 : 0}px)`,
                    }}
                  />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </figure>
  );
}

function MonthAxis({ selected }: { selected: number | undefined }) {
  return (
    <div className="flex gap-2" aria-hidden>
      <div className="w-8 shrink-0" />
      <div className="grid min-w-0 flex-1 grid-cols-12 text-center text-[11px]">
        {MONTHS.map((_, i) => (
          <span
            key={i}
            className={cn('text-muted-foreground', selected === i + 1 && 'font-bold text-primary')}
          >
            <span className="sm:hidden">{monthShort(i).charAt(0)}</span>
            <span className="hidden sm:inline">{monthShort(i)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function ClimateTable({
  months,
  selected,
}: {
  months: MonthNormal[];
  selected: number | undefined;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-sm">
        <caption className="sr-only">Typical weather by month</caption>
        <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-3 py-2 font-semibold">
              Month
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              Daytime high
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              Night low
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              Rainfall
            </th>
          </tr>
        </thead>
        <tbody>
          {months.map((m, i) => (
            <tr
              key={i}
              className={cn(
                'border-t border-border',
                selected === i + 1 && 'bg-primary/5 font-semibold',
              )}
            >
              <th scope="row" className="px-3 py-1.5 text-left font-medium">
                {MONTHS[i]}
              </th>
              <td className="px-3 py-1.5 tabular-nums">{Math.round(m.tMaxC)}°C</td>
              <td className="px-3 py-1.5 tabular-nums">{Math.round(m.tMinC)}°C</td>
              <td className="px-3 py-1.5 tabular-nums">{Math.round(m.rainMm)} mm</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

function Stat({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className="text-3xl font-extrabold tracking-tight">
        {value}
        <span className="ml-0.5 text-base font-semibold text-muted-foreground">{unit}</span>
      </span>
    </div>
  );
}

export function WeatherCard({
  weather,
  place,
  month,
  onPickMonth,
  loading,
  hasDestination,
}: {
  weather: WeatherReport | undefined;
  place: PlaceReport | undefined;
  /** The month of travel, 1 to 12, when known. */
  month: number | undefined;
  onPickMonth: (month: number) => void;
  loading: boolean;
  hasDestination: boolean;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const climate = weather?.climate;

  if (!hasDestination) {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 text-sm text-muted-foreground">
          <CloudSun className="size-5 shrink-0 text-primary" aria-hidden />
          Enter an airport code above and the typical weather there shows up here.
        </CardContent>
      </Card>
    );
  }
  if (!climate) {
    return (
      <Card>
        <CardContent className="flex flex-col gap-3">
          {loading && !weather ? (
            <>
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-32 w-full" />
            </>
          ) : (
            <p className="flex items-start gap-3 text-sm text-muted-foreground">
              <CloudOff className="mt-0.5 size-5 shrink-0" aria-hidden />
              <span>
                <span className="font-semibold text-foreground">No weather for this place.</span>{' '}
                {weather?.note ?? 'No weather is on file for this destination.'} The list is built
                without it, and weather-based items stay as suggestions.
              </span>
            </p>
          )}
        </CardContent>
      </Card>
    );
  }

  const shown = hovered ?? month;
  const row = shown ? climate.months[shown - 1] : undefined;
  const where = place?.city ?? place?.airportName ?? 'this destination';
  const saved = new Date(`${climate.verifiedOn}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

  return (
    <Card>
      <CardContent className="flex flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h3 className="text-lg font-bold tracking-tight">Weather in {where}</h3>
            <p className="text-sm text-muted-foreground">
              {month
                ? `What ${MONTHS[month - 1]} is usually like. Press any month to compare.`
                : 'Pick travel dates, or press a month, to see what it is usually like.'}
            </p>
          </div>
          <Badge variant={climate.lookedUpNow ? 'success' : 'muted'} dot>
            {climate.lookedUpNow ? 'Looked up just now' : `Saved ${saved}`}
          </Badge>
        </div>

        {weather?.forecast && (
          <div className="flex flex-col gap-2 rounded-xl bg-primary/5 p-3">
            <p className="text-sm">
              <span className="font-semibold">Forecast for your dates.</span>{' '}
              {weather.forecast.summary}
            </p>
            <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="Forecast by day">
              {weather.forecast.days.map((d) => (
                <li
                  key={d.date}
                  className="flex min-w-16 shrink-0 flex-col items-center rounded-lg border border-border bg-card px-2 py-1.5 text-xs"
                >
                  <span className="text-muted-foreground">{shortDate(d.date)}</span>
                  <span className="font-semibold tabular-nums">
                    {deg(d.tMaxC)} / {deg(d.tMinC)}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {d.rainMm >= 1 ? `${Math.round(d.rainMm)} mm` : 'dry'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap items-end gap-x-8 gap-y-3" aria-live="polite">
          {row && shown ? (
            <>
              <div className="flex flex-col">
                <span className="text-xs font-semibold text-primary">{MONTHS[shown - 1]}</span>
                <span className="text-xs text-muted-foreground">typical</span>
              </div>
              <Stat label="Daytime high" value={String(Math.round(row.tMaxC))} unit="°C" />
              <Stat label="Night low" value={String(Math.round(row.tMinC))} unit="°C" />
              <Stat label="Rainfall" value={String(Math.round(row.rainMm))} unit=" mm" />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Hover or press a month to read it.</p>
          )}
        </div>

        {asTable ? (
          <ClimateTable months={climate.months} selected={month} />
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <MonthColumns
                title="Daytime high to night low"
                unit="°C"
                months={climate.months}
                selected={month}
                hovered={hovered}
                onHover={setHovered}
                onPick={onPickMonth}
                kind="temperature"
                height={120}
              />
              <MonthAxis selected={month} />
            </div>
            <div className="flex flex-col gap-1">
              <MonthColumns
                title="Rain in the month"
                unit="mm"
                months={climate.months}
                selected={month}
                hovered={hovered}
                onHover={setHovered}
                onPick={onPickMonth}
                kind="rain"
                height={72}
              />
              <MonthAxis selected={month} />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
          <p className="max-w-xl">
            {climate.source}.{' '}
            {weather?.attribution && (
              <a
                href="https://open-meteo.com/"
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-2 hover:text-foreground"
              >
                {weather.attribution}
              </a>
            )}
          </p>
          <Button size="sm" variant="ghost" onClick={() => setAsTable((v) => !v)}>
            {asTable ? <ChartColumn /> : <Table />}
            {asTable ? 'Show chart' : 'Show as table'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
