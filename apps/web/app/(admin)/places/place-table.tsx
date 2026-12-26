'use client';

import type { PlaceDto } from '@izhinga/contracts';
import { Eye, Pencil, Plane, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { KIND_LABEL, STATUS_LABEL } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { fmtDate, KIND_ICON, KIND_TINT, STATUS_VARIANT } from './place-meta';

/** The small picture at the start of a row: the cover photo, or the kind's icon. */
export function PlaceThumb({ place: p, className }: { place: PlaceDto; className?: string }) {
  const Icon = KIND_ICON[p.kind];
  const cover = p.images?.[0];
  return (
    <span
      className={cn(
        'grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-gradient-to-br',
        KIND_TINT[p.kind],
        className,
      )}
    >
      {cover ? (
        <img src={cover.url} alt="" loading="lazy" className="size-full object-cover" />
      ) : (
        <Icon className="size-5" strokeWidth={1.75} />
      )}
    </span>
  );
}

export function PlaceTable({
  items,
  loading,
  onView,
  onEdit,
  onDelete,
}: {
  items: PlaceDto[];
  loading: boolean;
  onView: (p: PlaceDto) => void;
  onEdit: (p: PlaceDto) => void;
  onDelete: (p: PlaceDto) => void;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
      <Table className="min-w-[56rem]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="sticky left-0 z-10 w-32 bg-card pl-4">Actions</TableHead>
            <TableHead>Place</TableHead>
            <TableHead>Location</TableHead>
            <TableHead>Airport</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="pr-4">Verified</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading && items.length === 0
            ? Array.from({ length: 6 }, (_, i) => (
                <TableRow key={i} className="hover:bg-transparent">
                  <TableCell className="px-4" colSpan={6}>
                    <Skeleton className="h-11 w-full" />
                  </TableCell>
                </TableRow>
              ))
            : items.map((p) => {
                const where = [p.locality, p.city].filter(Boolean).join(', ');
                return (
                  <TableRow key={p.id}>
                    <TableCell className="sticky left-0 z-10 bg-card py-3 pl-4">
                      <div className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="View"
                          aria-label={`View ${p.name}`}
                          onClick={() => onView(p)}
                        >
                          <Eye />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="Edit"
                          aria-label={`Edit ${p.name}`}
                          onClick={() => onEdit(p)}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="Delete"
                          aria-label={`Delete ${p.name}`}
                          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                          onClick={() => onDelete(p)}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </TableCell>
                    <TableCell className="py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <PlaceThumb place={p} />
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => onView(p)}
                            className="block max-w-64 cursor-pointer truncate text-left font-semibold outline-none hover:text-primary focus-visible:underline"
                          >
                            {p.name}
                          </button>
                          <p className="text-xs text-muted-foreground">{KIND_LABEL[p.kind]}</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="max-w-56 truncate text-muted-foreground">
                      {where}
                    </TableCell>
                    <TableCell>
                      {p.airportCode ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="inline-flex h-6 items-center gap-1 rounded-md bg-primary-dark px-1.5 text-xs font-bold tabular-nums tracking-wider text-white">
                            <Plane className="size-3 -rotate-45" /> {p.airportCode}
                          </span>
                          {p.inAirport === false ? (
                            <span className="text-xs text-muted-foreground">In the city</span>
                          ) : (
                            p.zone && (
                              <span className="max-w-32 truncate text-xs text-muted-foreground">
                                {p.zone}
                              </span>
                            )
                          )}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={STATUS_VARIANT[p.status]} dot>
                        {STATUS_LABEL[p.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap pr-4 text-muted-foreground">
                      {p.verifiedOn ? (
                        <time dateTime={p.verifiedOn}>{fmtDate(p.verifiedOn)}</time>
                      ) : (
                        'Not yet'
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
        </TableBody>
      </Table>
    </div>
  );
}
