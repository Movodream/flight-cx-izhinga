'use client';

import {
  PLACE_IMAGE_MAX_BYTES,
  PLACE_IMAGE_MAX_COUNT,
  type PlaceImageDto,
} from '@izhinga/contracts';
import { ImagePlus, LoaderCircle, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/client';

const ACCEPT = 'image/jpeg,image/png,image/webp';
/** Aim a little under the server's limit, which also covers the form's own overhead. */
const TARGET_BYTES = PLACE_IMAGE_MAX_BYTES - 256 * 1024;
const MAX_SIDE = 2560;

/**
 * Gets a photo ready to send. A photo that already fits is sent as it is. A bigger one is scaled
 * down and saved again as JPEG, at the best quality that fits, so any size can be chosen.
 */
export async function preparePhoto(file: File): Promise<File> {
  if (file.size <= TARGET_BYTES) return file;
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    let scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    for (let attempt = 0; attempt < 6; attempt++) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      // A flat white base, because JPEG has no see-through areas.
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.88, 0.8, 0.7]) {
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality));
        if (blob && blob.size <= TARGET_BYTES) {
          return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', {
            type: 'image/jpeg',
          });
        }
      }
      scale *= 0.75;
    }
  } finally {
    bitmap.close();
  }
  throw new Error('could not be made small enough to upload.');
}

/** Uploads one photo to a saved place and returns the place's photos. */
export async function uploadPlacePhoto(placeId: string, file: File): Promise<PlaceImageDto[]> {
  const body = new FormData();
  body.set('file', file);
  const res = await apiFetch<{ images: PlaceImageDto[] }>(
    `/api/v1/admin/places/${placeId}/images`,
    {
      method: 'POST',
      body,
    },
  );
  return res.images;
}

/**
 * Photos of a place. On a saved place a chosen photo uploads at once and a remove button deletes it.
 * On a new place the chosen photos wait here and the form uploads them once the place is saved.
 */
export function PlacePhotos({
  placeId,
  images,
  onImages,
  pending,
  onPending,
}: {
  placeId: string | null;
  images: PlaceImageDto[];
  onImages: (images: PlaceImageDto[]) => void;
  pending: File[];
  onPending: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const previews = useMemo(() => pending.map((f) => URL.createObjectURL(f)), [pending]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);
  const used = images.length + pending.length;

  async function choose(list: FileList | null) {
    const files = [...(list ?? [])];
    if (input.current) input.current.value = '';
    if (files.length === 0) return;
    const room = PLACE_IMAGE_MAX_COUNT - used;
    if (room <= 0) {
      toast.error(`A place can have up to ${PLACE_IMAGE_MAX_COUNT} photos.`);
      return;
    }
    const usable: File[] = [];
    for (const f of files) {
      if (!ACCEPT.split(',').includes(f.type))
        toast.error(`${f.name}: use a JPEG, PNG or WebP photo.`);
      else usable.push(f);
    }
    if (usable.length > room) {
      toast.error(
        `Only ${room} more photo${room === 1 ? '' : 's'} can be added. The rest were skipped.`,
      );
    }
    const chosen = usable.slice(0, room);
    if (chosen.length === 0) return;
    setBusy(true);
    const take: File[] = [];
    for (const f of chosen) {
      try {
        take.push(await preparePhoto(f));
      } catch (err) {
        toast.error(`${f.name}: ${err instanceof Error ? err.message : 'could not be read.'}`);
      }
    }
    setBusy(false);
    if (take.length === 0) return;
    if (!placeId) {
      onPending([...pending, ...take]);
      return;
    }
    setBusy(true);
    for (const f of take) {
      try {
        onImages(await uploadPlacePhoto(placeId, f));
      } catch (err) {
        toast.error(`${f.name}: ${err instanceof Error ? err.message : 'could not upload.'}`);
      }
    }
    setBusy(false);
  }

  async function remove(image: PlaceImageDto) {
    if (!placeId) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v1/admin/places/${placeId}/images/${image.id}`, { method: 'DELETE' });
      onImages(images.filter((i) => i.id !== image.id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not remove the photo.');
    } finally {
      setBusy(false);
    }
  }

  const [over, setOver] = useState(false);
  const full = used >= PLACE_IMAGE_MAX_COUNT;
  const thumb =
    'relative aspect-square overflow-hidden rounded-xl border border-border bg-secondary shadow-xs';
  const removeBtn =
    'absolute right-1.5 top-1.5 grid size-6 cursor-pointer place-items-center rounded-full bg-background/95 shadow outline-none transition hover:bg-background focus-visible:ring-[3px] focus-visible:ring-ring/40';

  return (
    <div className="flex flex-col gap-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!full) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!full && !busy) void choose(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors ${
          over ? 'border-primary bg-secondary' : 'border-border bg-secondary/30'
        } ${full ? 'opacity-60' : ''}`}
      >
        <span className="grid size-11 place-items-center rounded-full bg-card text-primary shadow-xs">
          {busy ? (
            <LoaderCircle className="size-5 animate-spin" />
          ) : (
            <ImagePlus className="size-5" />
          )}
        </span>
        <p className="text-sm font-medium">
          {full ? 'This place has all its photos' : 'Drop photos here'}
        </p>
        <p className="text-xs text-muted-foreground">
          Up to {PLACE_IMAGE_MAX_COUNT} photos, JPEG, PNG or WebP, any size. Large photos are shrunk
          for you. The first one is the cover.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy || full}
          onClick={() => input.current?.click()}
        >
          Choose photos
        </Button>
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          aria-label="Choose photos"
          onChange={(e) => void choose(e.target.files)}
        />
      </div>
      {used > 0 && (
        <ul className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
          {images.map((i, n) => (
            <li key={i.id} className={thumb}>
              <img src={i.url} alt="" className="size-full object-cover" />
              {n === 0 && (
                <span className="absolute bottom-1.5 left-1.5 rounded-md bg-primary-dark px-1.5 py-0.5 text-[11px] font-semibold text-white">
                  Cover
                </span>
              )}
              <button
                type="button"
                aria-label="Remove photo"
                disabled={busy}
                onClick={() => void remove(i)}
                className={removeBtn}
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
          {pending.map((f, n) => (
            <li key={`${f.name}-${n}`} className={`${thumb} border-dashed`}>
              <img src={previews[n]} alt="" className="size-full object-cover" />
              <span className="absolute bottom-1.5 left-1.5 rounded-md bg-background/95 px-1.5 py-0.5 text-[11px] font-medium">
                {images.length === 0 && n === 0 ? 'Cover · on save' : 'On save'}
              </span>
              <button
                type="button"
                aria-label="Remove photo"
                onClick={() => onPending(pending.filter((_, i) => i !== n))}
                className={removeBtn}
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
