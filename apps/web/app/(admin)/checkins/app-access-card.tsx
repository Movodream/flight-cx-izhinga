'use client';

import { CircleAlert, Copy, KeyRound, LoaderCircle, Plus, ShieldOff } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/client';

interface ClientRow {
  id: string;
  name: string;
  prefix: string;
  active: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    : 'Never';

/** Keys the app team uses to send bookings. A key is shown once, when it is made. */
export function AppAccessCard() {
  const [rows, setRows] = useState<ClientRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<{ name: string; key: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ items: ClientRow[] }>('/api/v1/admin/api-clients');
      setRows(res.items);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the keys.');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ name: string; key: string }>('/api/v1/admin/api-clients', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim() }),
      });
      setFresh({ name: res.name, key: res.key });
      setName('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not make the key.');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (row: ClientRow) => {
    if (
      !window.confirm(
        `Switch off the key for "${row.name}"? The app will stop being able to send bookings.`,
      )
    ) {
      return;
    }
    try {
      await apiFetch(`/api/v1/admin/api-clients/${row.id}`, { method: 'DELETE' });
      toast.success('Key switched off');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not switch the key off.');
    }
  };

  return (
    <Card>
      <CardHeader className="px-4 pt-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <KeyRound className="size-4" aria-hidden /> App access
        </CardTitle>
        <CardDescription>
          Keys the app uses to send bookings (header <span className="font-mono">X-Api-Key</span>).
          Make one per app; switch it off if it is ever shared.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 p-4 pt-2">
        {fresh && (
          <Alert variant="warning">
            <CircleAlert />
            <div className="flex min-w-0 flex-col gap-2">
              <p>
                <span className="font-semibold">Copy the key for {fresh.name} now.</span> It is
                shown only once and cannot be looked up later.
              </p>
              <p className="break-all rounded-md border bg-background px-2 py-1.5 font-mono text-xs">
                {fresh.key}
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() =>
                    void navigator.clipboard.writeText(fresh.key).then(
                      () => toast.success('Key copied'),
                      () => toast.error('Could not copy. Select it and copy by hand.'),
                    )
                  }
                >
                  <Copy /> Copy key
                </Button>
                <Button size="sm" variant="outline" onClick={() => setFresh(null)}>
                  I have saved it
                </Button>
              </div>
            </div>
          </Alert>
        )}
        <form onSubmit={create} className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-48 flex-1 flex-col gap-1">
            <Input
              id="client-name"
              aria-label="Name for the new key"
              className="h-9"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="For example, Android app backend"
              maxLength={60}
            />
          </div>
          <Button type="submit" size="sm" className="h-9" disabled={busy || name.trim().length < 2}>
            {busy ? <LoaderCircle className="animate-spin" /> : <Plus />} Make key
          </Button>
        </form>
        {error && (
          <Alert variant="destructive">
            <CircleAlert />
            <span>{error}</span>
          </Alert>
        )}
        {rows && rows.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No keys yet. The app cannot send bookings.
          </p>
        )}
        {rows && rows.length > 0 && (
          <ul className="flex flex-col divide-y rounded-lg border">
            {rows.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-3 px-3 py-1.5"
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    <span className="break-words">{r.name}</span>
                    <Badge variant={r.active ? 'success' : 'secondary'} dot>
                      {r.active ? 'Active' : 'Switched off'}
                    </Badge>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    <span className="font-mono">{r.prefix}…</span> · Made {when(r.createdAt)} · Last
                    used {when(r.lastUsedAt)}
                  </p>
                </div>
                {r.active && (
                  <Button size="sm" variant="outline" onClick={() => void revoke(r)}>
                    <ShieldOff /> Switch off
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
