'use client';

import type { PlaceDto, PlaceKind } from '@izhinga/contracts';
import {
  Armchair,
  Ban,
  Check,
  Coffee,
  Images,
  Landmark,
  Pencil,
  Plane,
  Store,
  type LucideIcon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { KIND_LABEL, STATUS_LABEL } from '@/lib/labels';
import { cn } from '@/lib/utils';

export const KIND_ICON: Record<PlaceKind, LucideIcon> = {
  hotel: Store,
  cafe: Coffee,
  shop: Store,
  poi: Landmark,
  lounge: Armchair,
};

/** The cover of a place with no photo yet: a soft tint per kind, with its icon drawn large. */
export const KIND_TINT: Record<PlaceKind, string> = {
  hotel: 'from-primary/15 to-primary/5 text-primary',
  cafe: 'from-warning/25 to-warning/5 text-warning-foreground',
  shop: 'from-destructive/15 to-destructive/5 text-destructive',
  poi: 'from-info/20 to-info/5 text-info',
  lounge: 'from-primary/20 to-brand-blue/10 text-primary',
};

const STATUS_VARIANT = { published: 'success', draft: 'warning', archived: 'muted' } as const;

const fmtDate = (d: string) =>
  new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(d));

export function PlaceCard({ place: p, onEdit }: { place: PlaceDto; onEdit: () => void }) {
  const Icon = KIND_ICON[p.kind];
  const cover = p.images?.[0];
  const where = [p.locality, p.city].filter(Boolean).join(', ');
  return (
    <li className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xs transition-shadow duration-200 hover:shadow-lg">
      <div
        className={cn(
          'relative aspect-[16/9] overflow-hidden bg-gradient-to-br',
          KIND_TINT[p.kind],
        )}
      >
        {cover ? (
          <img
            src={cover.url}
            alt=""
            loading="lazy"
            className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
          />
        ) : (
          <Icon
            aria-hidden
            strokeWidth={1}
            className="absolute -bottom-4 -right-3 size-28 opacity-30"
          />
        )}
        {cover && (
          <div
            aria-hidden
            className="absolute inset-0 bg-gradient-to-t from-primary-dark/55 via-transparent to-transparent"
          />
        )}
        <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-background/90 px-2.5 py-1 text-xs font-semibold text-foreground shadow-xs backdrop-blur">
          <Icon className="size-3.5 text-primary" strokeWidth={1.75} /> {KIND_LABEL[p.kind]}
        </span>
        <span className="absolute right-3 top-3 rounded-full bg-background/95 shadow-xs backdrop-blur">
          <Badge variant={STATUS_VARIANT[p.status]} dot>
            {STATUS_LABEL[p.status]}
          </Badge>
        </span>
        {p.airportCode && (
          <span className="absolute bottom-3 left-3 inline-flex items-center gap-2 rounded-lg bg-primary-dark px-2.5 py-1.5 text-xs font-semibold text-white shadow-md">
            <Plane className="size-3.5 -rotate-45" />
            <span className="text-sm tracking-wider tabular-nums">{p.airportCode}</span>
            {p.zone && <span className="border-l border-white/25 pl-2 font-medium">{p.zone}</span>}
          </span>
        )}
        {p.images && p.images.length > 1 && (
          <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-background/90 px-2 py-1 text-xs font-medium backdrop-blur">
            <Images className="size-3.5" /> {p.images.length}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold leading-snug">{p.name}</h3>
          <p className="truncate text-sm text-muted-foreground">
            {where}
            {!p.airportCode && p.zone ? ` · ${p.zone}` : ''}
          </p>
        </div>

        {(p.whatToEat || p.whatNotToEat) && (
          <div className="flex flex-col gap-1.5 text-sm">
            {p.whatToEat && (
              <p className="flex gap-2">
                <Check className="mt-0.5 size-4 shrink-0 text-success" />
                <span className="line-clamp-2 whitespace-pre-line">{p.whatToEat}</span>
              </p>
            )}
            {p.whatNotToEat && (
              <p className="flex gap-2">
                <Ban className="mt-0.5 size-4 shrink-0 text-destructive" />
                <span className="line-clamp-2 whitespace-pre-line text-muted-foreground">
                  {p.whatNotToEat}
                </span>
              </p>
            )}
          </div>
        )}

        <div className="mt-auto flex items-center justify-between gap-3 border-t border-border pt-3">
          <p className="text-xs text-muted-foreground">
            {p.verifiedOn ? (
              <>
                Verified <time dateTime={p.verifiedOn}>{fmtDate(p.verifiedOn)}</time>
              </>
            ) : (
              'Not verified yet'
            )}
          </p>
          <Button variant="outline" size="sm" onClick={onEdit} aria-label={`Edit ${p.name}`}>
            <Pencil /> Edit
          </Button>
        </div>
      </div>
    </li>
  );
}

export function PlaceCardSkeleton() {
  return (
    <li className="overflow-hidden rounded-2xl border border-border bg-card">
      <Skeleton className="aspect-[16/9] w-full rounded-none" />
      <div className="flex flex-col gap-3 p-4">
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-4 w-full" />
      </div>
    </li>
  );
}
