import { randomUUID } from 'node:crypto';

export function newRequestId(): string {
  return randomUUID();
}

/** Accept an inbound id only if it is a short, safe token; otherwise mint a new one. */
export function requestIdFrom(inbound: string | null | undefined): string {
  return inbound && /^[A-Za-z0-9._-]{8,64}$/.test(inbound) ? inbound : newRequestId();
}
