'use client';

import { Download, Eye, LoaderCircle, Search, Ticket, Trash2, TriangleAlert } from 'lucide-react';
import type { BoardingPassRecordDto, Page } from '@izhinga/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { apiFetch } from '@/lib/client';
import { formatDateTime, formatFileSize } from '@/lib/labels';

const PAGE_SIZE = 25;

const formatTravelDate = (d: string) =>
  new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(`${d}T00:00:00Z`),
  );

const daysLeft = (iso: string) => Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);

export function BoardingPassesView() {
  const [items, setItems] = useState<BoardingPassRecordDto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<BoardingPassRecordDto | null>(null);
  // Only the newest request may write to the screen, so a slow answer never overwrites a newer one.
  const seq = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(
    async (after?: string) => {
      const mine = ++seq.current;
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ limit: String(PAGE_SIZE) });
        if (q) qs.set('q', q);
        if (after) qs.set('cursor', after);
        const page = await apiFetch<Page<BoardingPassRecordDto>>(
          `/api/v1/admin/boarding-passes?${qs}`,
        );
        if (mine !== seq.current) return;
        setItems((prev) => (after ? [...prev, ...page.items] : page.items));
        setCursor(page.nextCursor);
      } catch (e) {
        if (mine === seq.current) {
          setError(e instanceof Error ? e.message : 'Could not load boarding passes.');
        }
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    },
    [q],
  );

  useEffect(() => {
    void load();
  }, [load]);

  /** Opens a short-lived link: in the browser for a view, or as a file for a download. */
  async function open(pass: BoardingPassRecordDto, view: boolean) {
    setBusyId(pass.id);
    try {
      const { url } = await apiFetch<{ url: string }>(
        `/api/v1/admin/boarding-passes/${pass.id}/download${view ? '?view=1' : ''}`,
      );
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open the boarding pass.');
    } finally {
      setBusyId(null);
    }
  }

  async function remove(pass: BoardingPassRecordDto) {
    setBusyId(pass.id);
    try {
      await apiFetch(`/api/v1/admin/boarding-passes/${pass.id}`, { method: 'DELETE' });
      toast.success('Boarding pass deleted');
      setConfirmDelete(null);
      setItems((prev) => prev.filter((p) => p.id !== pass.id));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not delete the boarding pass.');
    } finally {
      setBusyId(null);
    }
  }

  const firstLoad = loading && items.length === 0;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Boarding passes"
        description="Every successful web check-in, with its boarding pass. Open or download one to check it."
      />

      <div className="relative max-w-sm">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          aria-label="Search by customer or reference"
          placeholder="Search customer or reference"
          className="pl-9"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {error && (
        <Alert variant="destructive">
          <TriangleAlert />
          <span className="flex-1">{error}</span>
          <Button size="sm" variant="outline" onClick={() => load()}>
            Try again
          </Button>
        </Alert>
      )}

      <Card className="overflow-hidden">
        {!loading && !error && items.length === 0 ? (
          <EmptyState
            icon={q ? Search : Ticket}
            title={q ? 'Nothing matches' : 'No boarding passes yet'}
          >
            {q
              ? 'Try a different name or reference.'
              : 'When a web check-in succeeds, its boarding pass appears here.'}
          </EmptyState>
        ) : (
          <Table className="min-w-[56rem]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Customer</TableHead>
                <TableHead>Flight</TableHead>
                <TableHead>Checked in</TableHead>
                <TableHead>Kept until</TableHead>
                <TableHead className="text-right">Boarding pass</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {firstLoad
                ? Array.from({ length: 5 }, (_, i) => (
                    <TableRow key={i} className="hover:bg-transparent">
                      {Array.from({ length: 5 }, (_, c) => (
                        <TableCell key={c}>
                          <Skeleton className="h-4 w-full max-w-28" />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                : items.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell>
                        <p className="font-semibold">{p.customerName}</p>
                        <p className="text-xs text-muted-foreground">
                          {[p.customerRef, p.passengerLabel].filter(Boolean).join(' · ')}
                        </p>
                      </TableCell>
                      <TableCell>
                        <p className="flex items-center gap-2 font-semibold">
                          <span className="font-mono text-xs">{p.airline}</span>
                          {p.route ?? 'Route not recorded'}
                          {p.manual && <Badge variant="muted">By hand</Badge>}
                        </p>
                        {p.travelDate && (
                          <p className="text-xs text-muted-foreground">
                            Flying {formatTravelDate(p.travelDate)}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        <time dateTime={p.checkedInAt}>{formatDateTime(p.checkedInAt)}</time>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <time dateTime={p.expiresAt} className="text-muted-foreground">
                          {formatDateTime(p.expiresAt)}
                        </time>
                        {daysLeft(p.expiresAt) <= 7 && (
                          <Badge variant="warning" className="ml-2">
                            {daysLeft(p.expiresAt) <= 0
                              ? 'Deleting soon'
                              : `${daysLeft(p.expiresAt)} days left`}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === p.id}
                            onClick={() => open(p, true)}
                            title={`View ${p.fileName}`}
                          >
                            {busyId === p.id ? <LoaderCircle className="animate-spin" /> : <Eye />}
                            View
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === p.id}
                            onClick={() => open(p, false)}
                            title={`Download ${p.fileName}`}
                          >
                            <Download />
                            {formatFileSize(p.sizeBytes)}
                          </Button>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            disabled={busyId === p.id}
                            onClick={() => setConfirmDelete(p)}
                            aria-label={`Delete ${p.customerName}'s boarding pass`}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
            </TableBody>
          </Table>
        )}
      </Card>

      {cursor && (
        <div className="flex justify-center">
          <Button variant="outline" disabled={loading} onClick={() => load(cursor)}>
            {loading ? 'Loading…' : 'Load more'}
          </Button>
        </div>
      )}

      <Dialog open={confirmDelete !== null} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <DialogContent>
          <DialogTitle>Delete this boarding pass?</DialogTitle>
          <DialogDescription>
            {confirmDelete?.customerName}&rsquo;s boarding pass is removed from storage for good.
            This cannot be undone.
          </DialogDescription>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(null)}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              disabled={busyId === confirmDelete?.id}
              onClick={() => confirmDelete && remove(confirmDelete)}
            >
              Delete boarding pass
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
