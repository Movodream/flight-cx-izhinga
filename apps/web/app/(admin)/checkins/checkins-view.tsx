'use client';

import {
  CircleAlert,
  Info,
  LoaderCircle,
  PlaneTakeoff,
  Plus,
  Search,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import {
  AIRLINE_CATALOG,
  CHECKIN_STATUSES,
  type CheckinAirline,
  type CheckinJobDto,
  type CheckinOverviewDto,
  type CheckinStatus,
  type DeclinedBookingDto,
  type Page,
} from '@izhinga/contracts';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { CheckinSwitch } from './checkin-switch';
import { EditCheckinDialog } from './edit-dialog';
import { CardSkeleton, CheckinCard, DeclinedCard, type CardHandlers } from './checkin-card';
import { ManualUploadDialog, ViewCheckinDialog } from './manual-dialogs';
import { EmptyState } from '@/components/empty-state';
import { Field } from '@/components/field';
import { PageHeader } from '@/components/page-header';
import { AppAccessCard } from './app-access-card';
import { Alert } from '@/components/ui/alert';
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { apiFetch, ClientApiError } from '@/lib/client';
import { CHECKIN_STATUS_LABEL } from '@/lib/labels';

type ListResponse = Page<CheckinJobDto> & {
  overview: CheckinOverviewDto;
  declined: DeclinedBookingDto[];
};

export function CheckinsView() {
  const [items, setItems] = useState<CheckinJobDto[]>([]);
  const [overview, setOverview] = useState<CheckinOverviewDto | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [declined, setDeclined] = useState<DeclinedBookingDto[]>([]);
  const [status, setStatus] = useState<CheckinStatus | 'all' | 'no_consent'>('all');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const [uploadJob, setUploadJob] = useState<CheckinJobDto | null>(null);
  const [editJob, setEditJob] = useState<CheckinJobDto | null>(null);
  const [viewJob, setViewJob] = useState<CheckinJobDto | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<CheckinJobDto | null>(null);
  const [confirmCancel, setConfirmCancel] = useState<CheckinJobDto | null>(null);
  const [confirmStatus, setConfirmStatus] = useState<{
    job: CheckinJobDto;
    to: 'completed' | 'waiting';
  } | null>(null);
  const [confirmDeletePass, setConfirmDeletePass] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(
    async (opts: { after?: string | null; quiet?: boolean } = {}) => {
      const ticket = ++latest.current;
      if (!opts.quiet) setLoading(true);
      try {
        const qs = new URLSearchParams({ limit: '25' });
        if (status === 'no_consent') qs.set('consent', 'declined');
        else if (status !== 'all') qs.set('status', status);
        if (q) qs.set('q', q);
        if (opts.after) qs.set('cursor', opts.after);
        const page = await apiFetch<ListResponse>(`/api/v1/admin/checkins?${qs}`);
        if (ticket !== latest.current) return;
        setItems((prev) => (opts.after ? [...prev, ...page.items] : page.items));
        if (!opts.after) setDeclined(page.declined ?? []);
        setCursor(page.nextCursor);
        setOverview(page.overview);
        setError(null);
      } catch (e) {
        if (ticket === latest.current && !opts.quiet) {
          setError(e instanceof Error ? e.message : 'Could not load check-ins.');
        }
      } finally {
        if (ticket === latest.current && !opts.quiet) setLoading(false);
      }
    },
    [status, q],
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function cancel(job: CheckinJobDto) {
    setBusyId(job.id);
    try {
      await apiFetch(`/api/v1/admin/checkins/${job.id}/cancel`, { method: 'POST' });
      toast.success('Check-in cancelled');
      await load({ quiet: true });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'That did not work. Try again.');
    } finally {
      setBusyId(null);
      setConfirmCancel(null);
    }
  }

  async function setJobStatus(job: CheckinJobDto, to: 'completed' | 'waiting') {
    setBusyId(job.id);
    try {
      const res = await apiFetch<{ restored?: boolean } | undefined>(
        `/api/v1/admin/checkins/${job.id}/status`,
        { method: 'POST', body: JSON.stringify({ status: to }) },
      );
      if (to === 'completed') toast.success('Marked as done');
      else if (res && res.restored === false) {
        toast.success(
          'Marked as not done. The booking details were not stored: add them with Edit.',
        );
      } else toast.success('Marked as not done');
      await load({ quiet: true });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not change the status.');
    } finally {
      setBusyId(null);
      setConfirmStatus(null);
    }
  }

  async function remove(job: CheckinJobDto) {
    setBusyId(job.id);
    try {
      await apiFetch(`/api/v1/admin/checkins/${job.id}`, { method: 'DELETE' });
      toast.success('Check-in deleted');
      await load({ quiet: true });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not delete the check-in.');
    } finally {
      setBusyId(null);
      setConfirmDelete(null);
    }
  }

  /** Opens a short-lived link: in the browser for a view, or as a file for a download. */
  async function openPass(passId: string, view: boolean) {
    setBusyId(passId);
    try {
      const { url } = await apiFetch<{ url: string }>(
        `/api/v1/admin/boarding-passes/${passId}/download${view ? '?view=1' : ''}`,
      );
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open the boarding pass.');
    } finally {
      setBusyId(null);
    }
  }

  async function removePass(passId: string) {
    setBusyId(passId);
    try {
      await apiFetch(`/api/v1/admin/boarding-passes/${passId}`, { method: 'DELETE' });
      toast.success('Boarding pass deleted');
      setConfirmDeletePass(null);
      await load({ quiet: true });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not delete the boarding pass.');
    } finally {
      setBusyId(null);
    }
  }

  const firstLoad = loading && items.length === 0 && declined.length === 0;
  const handlers: CardHandlers = {
    busyId,
    onView: setViewJob,
    onUpload: setUploadJob,
    onEdit: setEditJob,
    onCancel: setConfirmCancel,
    onDelete: setConfirmDelete,
    onStatus: (job, to) => setConfirmStatus({ job, to }),
    onOpenPass: (passId, view) => void openPass(passId, view),
    onDeletePass: setConfirmDeletePass,
  };
  const filtered = status !== 'all' || q !== '';

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Web check-in"
        description="Check each customer in by hand on the airline site, then upload the boarding pass."
        action={
          <Button
            variant="gradient"
            onClick={() => setCreating(true)}
            disabled={!overview || !overview.keyReady}
          >
            <Plus /> New check-in
          </Button>
        }
      />

      {overview && !overview.keyReady && (
        <Alert variant="warning">
          <TriangleAlert />
          <span>
            <strong>Booking details cannot be protected yet.</strong> The server needs its
            encryption key before bookings can be stored.
          </span>
        </Alert>
      )}
      {overview && !overview.storageReady && (
        <Alert variant="warning">
          <Info />
          <span>
            <strong>File storage is not connected.</strong> Boarding passes cannot be uploaded until
            S3 is set up.
          </span>
        </Alert>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Search check-ins"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customer or reference"
              className="h-9 w-64 pl-9"
            />
          </div>
          <Select
            value={status}
            onValueChange={(v) => setStatus(v as CheckinStatus | 'all' | 'no_consent')}
          >
            <SelectTrigger aria-label="Status" className="h-9 w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {CHECKIN_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {CHECKIN_STATUS_LABEL[s]}
                </SelectItem>
              ))}
              <SelectItem value="no_consent">No consent</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <CheckinSwitch active="checkins" />
      </div>

      {error && (
        <Alert variant="destructive">
          <CircleAlert />
          <span className="flex-1">{error}</span>
          <Button size="sm" variant="outline" onClick={() => load()}>
            Try again
          </Button>
        </Alert>
      )}

      {!loading && !error && items.length === 0 && declined.length === 0 ? (
        <Card className="overflow-hidden">
          {filtered ? (
            <EmptyState icon={Search} title="Nothing matches">
              Try a different search, or clear the status filter.
            </EmptyState>
          ) : (
            <EmptyState
              icon={PlaneTakeoff}
              title="No check-ins yet"
              action={
                overview?.keyReady ? (
                  <Button variant="gradient" onClick={() => setCreating(true)}>
                    <Plus /> New check-in
                  </Button>
                ) : undefined
              }
            >
              Customers who agree to web check-in in the app appear here. You can also add one
              yourself.
            </EmptyState>
          )}
        </Card>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Web check-ins">
          {firstLoad
            ? Array.from({ length: 4 }, (_, i) => <CardSkeleton key={i} />)
            : items.map((j) => <CheckinCard key={j.id} job={j} h={handlers} />)}
          {!firstLoad &&
            declined.map((d) => <DeclinedCard key={`${d.bookingId}-${d.journeyLeg}`} d={d} />)}
        </ul>
      )}

      {cursor && (
        <div className="flex justify-center">
          <Button variant="outline" disabled={loading} onClick={() => load({ after: cursor })}>
            {loading ? 'Loading…' : 'Load more'}
          </Button>
        </div>
      )}

      {creating && (
        <NewCheckinSheet
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            toast.success('Check-in added');
            void load({ quiet: true });
          }}
        />
      )}

      {uploadJob && (
        <ManualUploadDialog
          job={uploadJob}
          onClose={() => setUploadJob(null)}
          onDone={() => {
            setUploadJob(null);
            void load({ quiet: true });
          }}
        />
      )}

      <Dialog
        open={confirmDeletePass !== null}
        onOpenChange={(o) => !o && setConfirmDeletePass(null)}
      >
        <DialogContent>
          <DialogTitle>Delete this boarding pass?</DialogTitle>
          <DialogDescription>
            {confirmDeletePass?.name}&rsquo;s boarding pass is removed from storage for good. The
            check-in stays in the list. This cannot be undone.
          </DialogDescription>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDeletePass(null)}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              disabled={busyId === confirmDeletePass?.id}
              onClick={() => confirmDeletePass && removePass(confirmDeletePass.id)}
            >
              Delete boarding pass
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmCancel !== null} onOpenChange={(o) => !o && setConfirmCancel(null)}>
        <DialogContent>
          <DialogTitle>Cancel this check-in?</DialogTitle>
          <DialogDescription>
            {confirmCancel?.customerName}&rsquo;s booking details are deleted and nothing more is
            sent to the airline. You can mark it as not done later to bring it back.
          </DialogDescription>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmCancel(null)}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              disabled={busyId === confirmCancel?.id}
              onClick={() => confirmCancel && cancel(confirmCancel)}
            >
              Cancel check-in
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={confirmStatus !== null} onOpenChange={(o) => !o && setConfirmStatus(null)}>
        <DialogContent>
          <DialogTitle>
            {confirmStatus?.to === 'completed' ? 'Mark as done?' : 'Mark as not done?'}
          </DialogTitle>
          <DialogDescription>
            {confirmStatus?.to === 'completed'
              ? `${confirmStatus.job.customerName} will show as checked in. Their booking details are removed from the dashboard. You can still upload the boarding pass from Boarding passes.`
              : `${confirmStatus?.job.customerName} goes back to waiting for the team, with the booking details restored when they are stored.`}
          </DialogDescription>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmStatus(null)}>
              Keep as it is
            </Button>
            <Button
              variant="gradient"
              disabled={busyId === confirmStatus?.job.id}
              onClick={() => confirmStatus && setJobStatus(confirmStatus.job, confirmStatus.to)}
            >
              {confirmStatus?.to === 'completed' ? 'Mark as done' : 'Mark as not done'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {viewJob && (
        <ViewCheckinDialog job={viewJob} onClose={() => setViewJob(null)} onUpload={setUploadJob} />
      )}

      {editJob && (
        <EditCheckinDialog
          job={editJob}
          onClose={() => setEditJob(null)}
          onDone={() => {
            setEditJob(null);
            void load({ quiet: true });
          }}
        />
      )}

      <Dialog open={confirmDelete !== null} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <DialogContent>
          <DialogTitle>Delete this check-in?</DialogTitle>
          <DialogDescription>
            The record for {confirmDelete?.customerName} is removed from this list. This cannot be
            undone. A check-in that still has a boarding pass must have the pass deleted first.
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
              Delete check-in
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <ShieldCheck className="size-3.5 text-success" />
        Booking details are encrypted, never logged, and removed once a check-in is done.
      </p>
      <AppAccessCard />
    </div>
  );
}

function NewCheckinSheet({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [airline, setAirline] = useState<CheckinAirline>('6E');
  const [pnr, setPnr] = useState('');
  const [contact, setContact] = useState('');
  const [customerRef, setCustomerRef] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [passengerLabel, setPassengerLabel] = useState('');
  const [route, setRoute] = useState('');
  const [travelDate, setTravelDate] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    try {
      await apiFetch('/api/v1/admin/checkins', {
        method: 'POST',
        body: JSON.stringify({
          airline,
          pnr,
          contact,
          customerRef,
          customerName,
          passengerLabel,
          route,
          travelDate,
        }),
      });
      onCreated();
    } catch (err) {
      if (err instanceof ClientApiError) {
        setErrors(err.fieldErrors);
        setFormError(
          err.code === 'DUPLICATE'
            ? 'A check-in for this booking is already in progress.'
            : err.message,
        );
      } else setFormError('Could not queue the check-in. Try again.');
      setBusy(false);
    }
  }

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>New web check-in</SheetTitle>
          <SheetDescription>
            Enter the booking exactly as the airline has it. The reference is encrypted and is not
            shown again after you save.
          </SheetDescription>
        </SheetHeader>
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
            {formError && (
              <Alert variant="destructive">
                <CircleAlert />
                <span>{formError}</span>
              </Alert>
            )}
            <Field label="Airline" error={errors.airline}>
              {({ id }) => (
                <Select value={airline} onValueChange={(v) => setAirline(v as CheckinAirline)}>
                  <SelectTrigger id={id}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {AIRLINE_CATALOG.map((a) => (
                      <SelectItem key={a.code} value={a.code}>
                        {a.name} ({a.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Booking reference (PNR)" error={errors.pnr}>
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    required
                    maxLength={6}
                    autoComplete="off"
                    spellCheck={false}
                    className="font-mono uppercase tracking-widest"
                    value={pnr}
                    onChange={(e) => setPnr(e.target.value.toUpperCase())}
                  />
                )}
              </Field>
              <Field label="Email or last name" hint="As the airline asks" error={errors.contact}>
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    required
                    maxLength={120}
                    autoComplete="off"
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                  />
                )}
              </Field>
            </div>

            <div className="flex flex-col gap-1 rounded-xl bg-secondary px-4 py-3">
              <p className="text-sm font-semibold text-secondary-foreground">
                Who is this boarding pass for?
              </p>
              <p className="text-xs text-muted-foreground">
                This is how your team will recognise the pass later.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Customer name" error={errors.customerName}>
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    required
                    maxLength={100}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                  />
                )}
              </Field>
              <Field
                label="Customer reference"
                hint="For example the iZhinga booking ID"
                error={errors.customerRef}
              >
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    required
                    maxLength={64}
                    value={customerRef}
                    onChange={(e) => setCustomerRef(e.target.value)}
                  />
                )}
              </Field>
            </div>
            <Field
              label="Passenger"
              hint="Optional. Use it when one booking has several people"
              error={errors.passengerLabel}
            >
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                  maxLength={80}
                  value={passengerLabel}
                  onChange={(e) => setPassengerLabel(e.target.value)}
                />
              )}
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Route" hint="Optional, like DEL-BOM" error={errors.route}>
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    maxLength={7}
                    value={route}
                    onChange={(e) => setRoute(e.target.value.toUpperCase())}
                  />
                )}
              </Field>
              <Field label="Travel date" hint="Optional" error={errors.travelDate}>
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    type="date"
                    value={travelDate}
                    onChange={(e) => setTravelDate(e.target.value)}
                  />
                )}
              </Field>
            </div>
          </div>
          <SheetFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="gradient" disabled={busy}>
              {busy && <LoaderCircle className="animate-spin" />}
              {busy ? 'Queuing…' : 'Queue check-in'}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
