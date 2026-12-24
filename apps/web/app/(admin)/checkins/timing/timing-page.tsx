'use client';

import type { AirlineTiming, TimingRule, TimingRuleRowDto } from '@izhinga/contracts';
import {
  CircleAlert,
  ExternalLink,
  Info,
  LoaderCircle,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CheckinSwitch } from '../checkin-switch';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
import { formatDateTime } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { FlightsView } from './flights-view';
import { span } from './format';
import { RuleDialog } from './rule-dialog';

type Section = 'airlines' | 'flights';
type Kind = 'all' | 'indian' | 'foreign';
type Status = 'all' | 'confirmed' | 'differ' | 'none';
type Source = 'all' | 'default' | 'edited' | 'added';
type Applies = 'all' | 'domestic' | 'international';

function RuleText({ rule, empty }: { rule: TimingRule | undefined; empty: string }) {
  if (!rule) return <span className="text-xs text-muted-foreground">{empty}</span>;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm">
        {rule.opensMinutesBefore === null
          ? 'Open from booking'
          : `Opens ${span(rule.opensMinutesBefore)} before`}
        {' → '}
        closes {span(rule.closesMinutesBefore)} before
      </span>
      {rule.confirmed ? (
        <Badge variant="success" className="w-fit">
          On the airline’s site
        </Badge>
      ) : (
        <Badge variant="warning" className="w-fit">
          Sources differ: confirm
        </Badge>
      )}
      {rule.note && <span className="max-w-72 text-xs text-muted-foreground">{rule.note}</span>}
    </div>
  );
}

function statusOf(t: AirlineTiming): Status {
  const rules = [t.domestic, t.international].filter((r): r is TimingRule => Boolean(r));
  if (rules.length === 0) return t.autoCheckin ? 'confirmed' : 'none';
  return rules.every((r) => r.confirmed) ? 'confirmed' : 'differ';
}

const SOURCE_BADGE = {
  edited: { label: 'Edited by you', variant: 'secondary' },
  added: { label: 'Added by you', variant: 'secondary' },
} as const;

function AirlineTimes({
  rows,
  loading,
  error,
  onReload,
  onEdit,
  onReset,
}: {
  rows: TimingRuleRowDto[];
  loading: boolean;
  error: string | null;
  onReload: () => void;
  onEdit: (row: TimingRuleRowDto) => void;
  onReset: (row: TimingRuleRowDto) => void;
}) {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const [status, setStatus] = useState<Status>('all');
  const [source, setSource] = useState<Source>('all');
  const [applies, setApplies] = useState<Applies>('all');

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (q && !r.code.toLowerCase().includes(q) && !r.name.toLowerCase().includes(q)) return false;
      if (kind !== 'all' && r.kind !== kind) return false;
      if (source !== 'all' && r.source !== source) return false;
      if (status !== 'all' && statusOf(r.timing) !== status) return false;
      if (applies === 'domestic' && !r.timing.domestic) return false;
      if (applies === 'international' && !r.timing.international) return false;
      return true;
    });
  }, [rows, search, kind, status, source, applies]);
  const filtered =
    search.trim() !== '' ||
    kind !== 'all' ||
    status !== 'all' ||
    source !== 'all' ||
    applies !== 'all';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Search airlines"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search airline or code"
            className="h-10 w-60 pl-9"
          />
        </div>
        <Select value={kind} onValueChange={(v) => setKind(v as Kind)}>
          <SelectTrigger aria-label="Airline type" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All airlines</SelectItem>
            <SelectItem value="indian">Indian</SelectItem>
            <SelectItem value="foreign">Foreign</SelectItem>
          </SelectContent>
        </Select>
        <Select value={applies} onValueChange={(v) => setApplies(v as Applies)}>
          <SelectTrigger aria-label="Flights it applies to" className="w-60">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Domestic or international</SelectItem>
            <SelectItem value="domestic">Has a domestic rule</SelectItem>
            <SelectItem value="international">Has an international rule</SelectItem>
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={(v) => setStatus(v as Status)}>
          <SelectTrigger aria-label="Rule status" className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Any rule status</SelectItem>
            <SelectItem value="confirmed">On the airline’s site</SelectItem>
            <SelectItem value="differ">Sources differ</SelectItem>
            <SelectItem value="none">No rule saved</SelectItem>
          </SelectContent>
        </Select>
        <Select value={source} onValueChange={(v) => setSource(v as Source)}>
          <SelectTrigger aria-label="Who set the rule" className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Built-in and yours</SelectItem>
            <SelectItem value="default">Built-in only</SelectItem>
            <SelectItem value="edited">Edited by you</SelectItem>
            <SelectItem value="added">Added by you</SelectItem>
          </SelectContent>
        </Select>
        {filtered && (
          <Button
            variant="ghost"
            onClick={() => {
              setSearch('');
              setKind('all');
              setStatus('all');
              setSource('all');
              setApplies('all');
            }}
          >
            Clear filters
          </Button>
        )}
      </div>

      <Alert variant="warning">
        <Info />
        <span>
          <strong>Sources differ</strong> means only third-party sites gave the figure, or the
          airline’s own pages disagree. The later opening and the earlier closing are kept, so the
          team never plans around a window that may not exist. Airlines change these: edit a row
          when they do.
        </span>
      </Alert>

      {error && (
        <Alert variant="destructive">
          <CircleAlert />
          <span className="flex-1">{error}</span>
          <Button size="sm" variant="outline" onClick={onReload}>
            Try again
          </Button>
        </Alert>
      )}

      <Card className="overflow-hidden">
        {loading && rows.length === 0 ? (
          <div className="flex flex-col gap-2 p-4">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : shown.length === 0 ? (
          <EmptyState icon={Search} title="No airline matches">
            Try the airline’s name or its two-letter code, or clear the filters.
          </EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Airline</TableHead>
                <TableHead>Domestic flights</TableHead>
                <TableHead>International flights</TableHead>
                <TableHead>Airline page</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((r) => {
                const t = r.timing;
                return (
                  <TableRow key={r.code} className="align-top">
                    <TableCell>
                      <div className="flex flex-col items-start gap-0.5">
                        <span className="font-semibold">{r.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {r.code} · {r.kind === 'indian' ? 'Indian' : 'Foreign'}
                        </span>
                        {r.source !== 'default' && (
                          <Badge variant={SOURCE_BADGE[r.source].variant} className="mt-1">
                            {SOURCE_BADGE[r.source].label}
                          </Badge>
                        )}
                        {r.updatedAt && (
                          <span className="text-xs text-muted-foreground">
                            Changed {formatDateTime(r.updatedAt)}
                          </span>
                        )}
                        {t.autoCheckin && (
                          <Badge variant="secondary" className="mt-1">
                            Checks in automatically
                          </Badge>
                        )}
                        {t.note && (
                          <span className="mt-1 max-w-56 text-xs text-muted-foreground">
                            {t.note}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <RuleText
                        rule={t.domestic}
                        empty={r.kind === 'foreign' ? 'Not flown inside India' : 'No rule saved'}
                      />
                    </TableCell>
                    <TableCell>
                      <RuleText
                        rule={t.international}
                        empty={t.domesticOnly ? 'Not flown abroad' : 'No rule saved'}
                      />
                    </TableCell>
                    <TableCell>
                      {r.checkinUrl ? (
                        <Button variant="outline" size="sm" asChild>
                          <a href={r.checkinUrl} target="_blank" rel="noopener noreferrer">
                            Open <ExternalLink />
                          </a>
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">No link saved</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button variant="outline" size="sm" onClick={() => onEdit(r)}>
                          <Pencil /> Edit
                        </Button>
                        {r.source === 'edited' && (
                          <Button variant="outline" size="sm" onClick={() => onReset(r)}>
                            <RotateCcw /> Reset
                          </Button>
                        )}
                        {r.source === 'added' && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="text-destructive"
                            onClick={() => onReset(r)}
                          >
                            <Trash2 /> Delete
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>
      <p className="text-xs text-muted-foreground">
        {shown.length} of {rows.length} airlines. Built-in times were checked on 24 Dec 2026.
      </p>
    </div>
  );
}

/** The check-in timing page: every airline's times, which the team can edit, plus a day view. */
export function TimingPage() {
  const [section, setSection] = useState<Section>('airlines');
  const [rows, setRows] = useState<TimingRuleRowDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ row: TimingRuleRowDto | null } | null>(null);
  const [confirm, setConfirm] = useState<TimingRuleRowDto | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ items: TimingRuleRowDto[] }>(
        '/api/v1/admin/checkin-timing/rules',
      );
      setRows(res.items);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the airlines.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function removeRule(row: TimingRuleRowDto) {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/admin/checkin-timing/rules/${row.code}`, { method: 'DELETE' });
      toast.success(row.source === 'added' ? 'Airline deleted' : 'Back to the built-in times');
      setConfirm(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'That did not work. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Check-in timing"
        description="When each airline’s web check-in opens and closes. Change a row when an airline changes its times."
        action={
          section === 'airlines' ? (
            <Button variant="gradient" onClick={() => setDialog({ row: null })}>
              <Plus /> Add airline
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div
          role="group"
          aria-label="What to show"
          className="inline-flex items-center gap-1 rounded-xl border border-border bg-card p-1"
        >
          {(
            [
              ['airlines', 'Airline times'],
              ['flights', 'Flights by date'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={section === id}
              onClick={() => setSection(id)}
              className={cn(
                'h-8 cursor-pointer rounded-lg px-3 text-sm font-semibold outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/40',
                section === id
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <CheckinSwitch active="timing" />
      </div>

      {section === 'airlines' ? (
        <AirlineTimes
          rows={rows}
          loading={loading}
          error={error}
          onReload={() => void load()}
          onEdit={(row) => setDialog({ row })}
          onReset={setConfirm}
        />
      ) : (
        <FlightsView rules={rows} />
      )}

      {dialog && (
        <RuleDialog
          row={dialog.row}
          onClose={() => setDialog(null)}
          onSaved={(message) => {
            toast.success(message);
            setDialog(null);
            void load();
          }}
        />
      )}

      <Dialog open={confirm !== null} onOpenChange={(o) => !o && !busy && setConfirm(null)}>
        <DialogContent>
          <DialogTitle>
            {confirm?.source === 'added' ? `Delete ${confirm.name}?` : `Reset ${confirm?.name}?`}
          </DialogTitle>
          <DialogDescription>
            {confirm?.source === 'added'
              ? 'The airline and its times are removed from this list. Flights already received keep working, but show no rule for it.'
              : 'Your changes are removed and the built-in times for this airline are used again.'}
          </DialogDescription>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)} disabled={busy}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => confirm && void removeRule(confirm)}
            >
              {busy && <LoaderCircle className="animate-spin" />}
              {confirm?.source === 'added' ? 'Delete airline' : 'Reset to built-in'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
