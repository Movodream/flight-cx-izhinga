'use client';

import { History, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/empty-state';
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
import { apiFetch, ClientApiError } from '@/lib/client';

interface Row {
  version: number;
  note: string;
  origin: string;
  retired: boolean;
  createdAt: string;
  rules: number;
  items: number;
}

export function VersionsTab({
  refreshKey,
  onChanged,
}: {
  refreshKey: number;
  onChanged: () => void;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setRows((await apiFetch<{ items: Row[] }>('/api/v1/admin/packing-masters/bundles')).items);
    } catch (e) {
      toast.error(e instanceof ClientApiError ? e.message : 'Could not load versions.');
    }
  }, []);
  useEffect(() => void load(), [load, refreshKey]);

  const activeVersion = rows?.find((r) => !r.retired)?.version;

  async function run(version: number, action: 'rollback' | 'retire' | 'restore') {
    setBusy(version);
    try {
      if (action === 'rollback') {
        const res = await apiFetch<{ version: number }>(
          `/api/v1/admin/packing-masters/bundles/${version}/rollback`,
          {
            method: 'POST',
            body: JSON.stringify({ note: `Rolled back to version ${version}` }),
          },
        );
        toast.success(`Published version ${res.version} from version ${version}.`);
      } else {
        await apiFetch(`/api/v1/admin/packing-masters/bundles/${version}/retire`, {
          method: 'POST',
          body: JSON.stringify({ retired: action === 'retire' }),
        });
        toast.success(
          action === 'retire' ? `Version ${version} retired.` : `Version ${version} restored.`,
        );
      }
      onChanged();
      await load();
    } catch (e) {
      toast.error(e instanceof ClientApiError ? e.message : 'That did not work. Try again.');
    } finally {
      setBusy(null);
    }
  }

  if (!rows) return <Skeleton className="h-40 w-full" />;
  if (rows.length === 0) {
    return (
      <EmptyState icon={History} title="Nothing published yet">
        Publish the working copy to create version 1. Customers get the newest version that is not
        retired.
      </EmptyState>
    );
  }
  return (
    <Card className="overflow-hidden p-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Version</TableHead>
            <TableHead>Published</TableHead>
            <TableHead>Note</TableHead>
            <TableHead>Contents</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.version}>
              <TableCell className="font-semibold">
                {r.version}{' '}
                {r.version === activeVersion ? (
                  <Badge variant="success" dot>
                    Live
                  </Badge>
                ) : r.retired ? (
                  <Badge variant="muted">Retired</Badge>
                ) : null}
              </TableCell>
              <TableCell>{new Date(r.createdAt).toLocaleString()}</TableCell>
              <TableCell className="whitespace-normal">
                {r.note || <span className="text-muted-foreground">No note</span>}
                {r.origin !== 'draft' && (
                  <div className="text-xs text-muted-foreground">
                    Copied from version {r.origin.split(':')[1]}
                  </div>
                )}
              </TableCell>
              <TableCell>
                {r.rules} rules, {r.items} items
              </TableCell>
              <TableCell className="text-right">
                <div className="flex justify-end gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === r.version}
                    onClick={() => run(r.version, 'rollback')}
                  >
                    <Undo2 /> Publish again
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy === r.version}
                    onClick={() => run(r.version, r.retired ? 'restore' : 'retire')}
                  >
                    {r.retired ? 'Restore' : 'Retire'}
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
