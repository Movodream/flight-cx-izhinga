'use client';

import {
  SHOP_CATEGORIES,
  SHOP_CATEGORY_OTHER,
  type CuisineDto,
  type PlaceDto,
} from '@izhinga/contracts';
import { Ban, Check, Compass, LoaderCircle, MapPin, Pencil, Plane, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { apiFetch } from '@/lib/client';
import { KIND_LABEL, STATUS_LABEL } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { fmtDate, KIND_ICON, KIND_TINT, STATUS_VARIANT } from './place-meta';

function Block({
  icon: Icon,
  title,
  tone,
  children,
}: {
  icon: typeof Check;
  title: string;
  tone?: 'good' | 'bad';
  children: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        'rounded-xl border p-3.5',
        tone === 'good' && 'border-success/30 bg-success/5',
        tone === 'bad' && 'border-destructive/25 bg-destructive/5',
        !tone && 'border-border bg-secondary/30',
      )}
    >
      <h3 className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold">
        <Icon
          className={cn(
            'size-4',
            tone === 'good' && 'text-success',
            tone === 'bad' && 'text-destructive',
            !tone && 'text-primary',
          )}
        />
        {title}
      </h3>
      <p className="whitespace-pre-line text-sm leading-relaxed">{children}</p>
    </section>
  );
}

/** Everything saved about a place, read only. Edit is one click away. */
export function PlaceViewDialog({
  place: p,
  onClose,
  onEdit,
}: {
  place: PlaceDto;
  onClose: () => void;
  onEdit: () => void;
}) {
  const Icon = KIND_ICON[p.kind];
  const isShop = p.kind === 'shop';
  // Cuisine names come from the shared list; the place only holds their codes.
  const [cuisineNames, setCuisineNames] = useState<string[]>([]);
  useEffect(() => {
    if (p.kind !== 'cafe' || !p.cuisines?.length) return;
    apiFetch<{ cuisines: CuisineDto[] }>('/api/v1/admin/cuisines')
      .then((r) => {
        const byCode = new Map(r.cuisines.map((c) => [c.code, c.name]));
        setCuisineNames(
          (p.cuisines ?? []).map((c) => byCode.get(c)).filter((n): n is string => Boolean(n)),
        );
      })
      .catch(() => undefined);
  }, [p.kind, p.cuisines]);
  const where = [p.locality, p.city].filter(Boolean).join(', ');
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl gap-4">
        <div className="flex items-start gap-3 pr-6">
          <span
            className={cn(
              'grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br',
              KIND_TINT[p.kind],
            )}
          >
            <Icon className="size-5" strokeWidth={1.75} />
          </span>
          <div className="min-w-0">
            <DialogTitle className="pt-0 text-lg">{p.name}</DialogTitle>
            <DialogDescription className="mt-1 flex flex-wrap items-center gap-2">
              <span>{KIND_LABEL[p.kind]}</span>
              <Badge variant={STATUS_VARIANT[p.status]} dot>
                {STATUS_LABEL[p.status]}
              </Badge>
              {p.airportCode && (
                <span className="inline-flex h-6 items-center gap-1 rounded-md bg-primary-dark px-1.5 text-xs font-bold tabular-nums tracking-wider text-white">
                  <Plane className="size-3 -rotate-45" /> {p.airportCode}
                </span>
              )}
            </DialogDescription>
          </div>
        </div>

        {p.images && p.images.length > 0 && (
          <ul className="grid grid-cols-3 gap-2">
            {p.images.map((img, i) => (
              <li
                key={img.id}
                className={cn(
                  'overflow-hidden rounded-xl bg-secondary',
                  i === 0 ? 'col-span-3 aspect-[16/8]' : 'aspect-[4/3]',
                )}
              >
                <img
                  src={img.url}
                  alt={i === 0 ? `Cover photo of ${p.name}` : `${p.name}, photo ${i + 1}`}
                  loading="lazy"
                  className="size-full object-cover"
                />
              </li>
            ))}
          </ul>
        )}

        <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Where</dt>
          <dd>
            <MapPin className="mr-1 inline size-3.5 text-muted-foreground" />
            {[where, p.country].filter(Boolean).join(', ')}
          </dd>
          {p.address && (
            <>
              <dt className="text-muted-foreground">Address</dt>
              <dd>{p.address}</dd>
            </>
          )}
          {p.zone && (
            <>
              <dt className="text-muted-foreground">Terminal or zone</dt>
              <dd>{p.zone}</dd>
            </>
          )}
          {p.rating !== undefined && (
            <>
              <dt className="text-muted-foreground">Rating</dt>
              <dd className="tabular-nums">{p.rating.toFixed(1)} / 10</dd>
            </>
          )}
          {p.kind === 'shop' && p.shopCategories && p.shopCategories.length > 0 && (
            <>
              <dt className="text-muted-foreground">Categories</dt>
              <dd>
                {p.shopCategories
                  .map((c) =>
                    c === SHOP_CATEGORY_OTHER && p.shopCategoryOther
                      ? `Others: ${p.shopCategoryOther}`
                      : (SHOP_CATEGORIES.find((x) => x.code === c)?.name ?? c),
                  )
                  .join(', ')}
              </dd>
            </>
          )}
          {cuisineNames.length > 0 && (
            <>
              <dt className="text-muted-foreground">Cuisines</dt>
              <dd>{cuisineNames.join(', ')}</dd>
            </>
          )}
          <dt className="text-muted-foreground">Last verified</dt>
          <dd>
            {p.verifiedOn ? (
              <time dateTime={p.verifiedOn}>{fmtDate(p.verifiedOn)}</time>
            ) : (
              'Not yet'
            )}
          </dd>
        </dl>

        {p.description && (
          <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
            {p.description}
          </p>
        )}

        {p.whatToEat && (
          <Block icon={Check} tone="good" title={isShop ? 'What to buy' : 'What to eat'}>
            {p.whatToEat}
          </Block>
        )}
        {p.whatNotToEat && (
          <Block icon={Ban} tone="bad" title={isShop ? 'What not to buy' : 'What not to eat'}>
            {p.whatNotToEat}
          </Block>
        )}
        {p.insight && (
          <Block icon={Compass} title="Local Guru insight">
            {p.insight}
          </Block>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button variant="gradient" onClick={onEdit}>
            <Pencil /> Edit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Asks before deleting. Deleting removes the place and its photos for good. */
export function PlaceDeleteDialog({
  place: p,
  onClose,
  onDeleted,
}: {
  place: PlaceDto;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/admin/places/${p.id}`, { method: 'DELETE' });
      onDeleted();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete the place.');
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <span className="grid size-11 place-items-center rounded-full bg-destructive/10 text-destructive">
          <Trash2 className="size-5" />
        </span>
        <DialogTitle>Delete {p.name}?</DialogTitle>
        <DialogDescription>
          {p.status === 'published'
            ? 'It is published, so travellers will stop seeing it in the app. '
            : ''}
          This removes the place
          {p.images?.length ? ` and its ${p.images.length === 1 ? 'photo' : 'photos'}` : ''} for
          good. It cannot be undone. To hide it without deleting, set it to Archived instead.
        </DialogDescription>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={busy} onClick={() => void confirm()}>
            {busy ? <LoaderCircle className="animate-spin" /> : <Trash2 />}
            {busy ? 'Deleting…' : 'Delete place'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
