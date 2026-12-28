'use client';

import { CircleAlert, History } from 'lucide-react';
import type { AuditEntryDto, Page } from '@izhinga/contracts';
import { useCallback, useEffect, useState } from 'react';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
import { actionLabel, formatDateTime, targetLabel } from '@/lib/labels';

export function ActivityLog() {
  const [items, setItems] = useState<AuditEntryDto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (after?: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const page = await apiFetch<Page<AuditEntryDto>>(
        `/api/v1/admin/audit-logs?limit=25${after ? `&cursor=${after}` : ''}`,
      );
      setItems((prev) => (after ? [...prev, ...page.items] : page.items));
      setCursor(page.nextCursor);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load activity.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const firstLoad = loading && items.length === 0;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Activity log"
        description="Every sign-in and every change to content, newest first. Entries cannot be edited or deleted."
      />
      {error && (
        <Alert variant="destructive">
          <CircleAlert />
          <span className="flex-1">{error}</span>
          <Button size="sm" variant="outline" onClick={() => load()}>
            Try again
          </Button>
        </Alert>
      )}
      <Card className="overflow-hidden">
        {!loading && !error && items.length === 0 ? (
          <EmptyState icon={History} title="No activity yet">
            Sign-ins and content changes will be listed here.
          </EmptyState>
        ) : (
          <Table className="min-w-[52rem]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>When</TableHead>
                <TableHead>Who</TableHead>
                <TableHead>What</TableHead>
                <TableHead>Result</TableHead>
                <TableHead>Request</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {firstLoad
                ? Array.from({ length: 8 }, (_, i) => (
                    <TableRow key={i} className="hover:bg-transparent">
                      {Array.from({ length: 5 }, (_, j) => (
                        <TableCell key={j}>
                          <Skeleton className="h-4 w-full max-w-32" />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                : items.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        <time dateTime={e.at}>{formatDateTime(e.at)}</time>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col items-start gap-1">
                          <span className="break-all">{e.actor ?? 'Not recorded'}</span>
                          <Badge variant={e.actorKind === 'app' ? 'secondary' : 'outline'}>
                            {e.actorKind === 'admin'
                              ? 'Team member'
                              : e.actorKind === 'app'
                                ? 'App (API key)'
                                : 'Not signed in'}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          <span className="font-semibold">{actionLabel(e.action)}</span>
                          {e.target && (
                            <span className="text-sm text-muted-foreground">
                              {targetLabel(e.target)}
                            </span>
                          )}
                          {e.detail && (
                            <span className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                              {Object.entries(e.detail)
                                .slice(0, 6)
                                .map(([k, v]) => (
                                  <span key={k}>
                                    {k}: <span className="text-foreground">{String(v)}</span>
                                  </span>
                                ))}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={e.outcome === 'success' ? 'success' : 'destructive'} dot>
                          {e.outcome === 'success' ? 'Done' : 'Failed'}
                        </Badge>
                      </TableCell>
                      <TableCell
                        className="font-mono text-xs text-muted-foreground"
                        title={e.requestId}
                      >
                        {e.requestId.slice(0, 8)}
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
    </div>
  );
}
