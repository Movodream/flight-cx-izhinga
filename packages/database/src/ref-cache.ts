/**
 * A short in-memory cache for reference data that changes rarely (airports, countries, climate, the
 * packing rules). Only the customer-facing reads use it; the dashboard always reads live. A change
 * made in the dashboard reaches customers within `TTL_MS`. Outlets, hotels, bookings and the hotel
 * search are never cached. Concurrent misses for one key share a single database read.
 */
const TTL_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 500;

const store = new Map<string, { at: number; value: Promise<unknown> }>();

export function refCached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && now - hit.at < TTL_MS) return hit.value as Promise<T>;
  if (store.size >= MAX_ENTRIES) store.clear();
  const value = load();
  store.set(key, { at: now, value });
  // A failed read is never kept, so the next request tries again.
  value.catch(() => {
    if (store.get(key)?.value === value) store.delete(key);
  });
  return value;
}

/** For tests and for a read that must see a write made a moment ago. */
export function clearRefCache(): void {
  store.clear();
}
