'use client';

import {
  Ban,
  CircleCheck,
  Copy,
  Download,
  Eye,
  EyeOff,
  LoaderCircle,
  Pencil,
  Plane,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  AIRLINE_CATALOG,
  type CheckinJobDto,
  type CheckinStatus,
  type DeclinedBookingDto,
} from '@izhinga/contracts';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/client';
import {
  CHECKIN_STATUS_LABEL,
  CHECKIN_STATUS_VARIANT,
  formatDateTime,
  formatFileSize,
} from '@/lib/labels';
import { CheckinLinkButton } from './manual-dialogs';

const airlineName = (code: string) => AIRLINE_CATALOG.find((a) => a.code === code)?.name ?? code;

const dateLabel = (iso?: string) =>
  iso
    ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : 'Date not given';

/** How soon the flight leaves, in India time, so the team works the most urgent first. */
function departure(iso?: string): { text: string; tone: 'urgent' | 'late' | 'calm' } | null {
  if (!iso) return null;
  const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  const days = Math.round(
    (Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 864e5,
  );
  if (days < 0) {
    const n = -days;
    return { text: `Departed ${n} day${n === 1 ? '' : 's'} ago`, tone: 'late' };
  }
  if (days === 0) return { text: 'Departs today', tone: 'urgent' };
  if (days === 1) return { text: 'Departs tomorrow', tone: 'urgent' };
  return { text: `Departs in ${days} days`, tone: days <= 3 ? 'urgent' : 'calm' };
}

const TONE_BADGE = { urgent: 'warning', late: 'destructive', calm: 'muted' } as const;

/** The tint of the tear-off stub says where the check-in stands before any text is read. */
const STUB_TINT: Record<CheckinStatus | 'declined', string> = {
  waiting: 'bg-warning/[0.07]',
  completed: 'bg-success/[0.07]',
  cancelled: 'bg-muted/60',
  declined: 'bg-muted/60',
};

export interface CardHandlers {
  busyId: string | null;
  onView: (j: CheckinJobDto) => void;
  onUpload: (j: CheckinJobDto) => void;
  onEdit: (j: CheckinJobDto) => void;
  onCancel: (j: CheckinJobDto) => void;
  onDelete: (j: CheckinJobDto) => void;
  onStatus: (j: CheckinJobDto, to: 'completed' | 'waiting') => void;
  onOpenPass: (passId: string, view: boolean) => void;
  onDeletePass: (pass: { id: string; name: string }) => void;
}

/** The two half-moon notches where the stub tears off. Only drawn when the stub sits on the left. */
function Perforation() {
  return (
    <>
      <span
        aria-hidden
        className="absolute -top-2 right-[-9px] z-10 hidden size-4 rounded-full border border-border bg-background sm:block"
      />
      <span
        aria-hidden
        className="absolute -bottom-2 right-[-9px] z-10 hidden size-4 rounded-full border border-border bg-background sm:block"
      />
    </>
  );
}

function Shell({
  tint,
  stub,
  children,
}: {
  tint: string;
  stub: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <li className="relative flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xs transition-shadow hover:shadow-md sm:flex-row">
      <div
        className={`relative flex shrink-0 flex-col justify-center gap-2 border-b-2 border-dashed border-border p-3 sm:w-[15.5rem] sm:border-b-0 sm:border-r-2 ${tint}`}
      >
        {stub}
        <Perforation />
      </div>
      <div className="grid min-w-0 flex-1 items-center gap-x-6 gap-y-3 p-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_11rem]">
        {children}
      </div>
    </li>
  );
}

function Route({ route }: { route?: string | undefined }) {
  const [from, to] = (route ?? '').split('-');
  if (!from || !to)
    return <p className="text-lg font-bold text-muted-foreground">Route not given</p>;
  return (
    <p className="flex items-center gap-2.5 text-2xl font-extrabold leading-none tracking-tight">
      {from}
      <Plane className="size-4 text-primary" aria-hidden />
      {to}
    </p>
  );
}

function CopyId({ value }: { value: string }) {
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(value).then(
          () => toast.success('Booking ID copied'),
          () => toast.error('Could not copy. Select it and copy by hand.'),
        );
      }}
      className="group/id inline-flex max-w-full items-center gap-1.5 rounded-md text-left font-mono text-xs font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/40"
      title="Copy booking ID"
      aria-label={`Copy booking ID ${value}`}
    >
      <span className="break-all">{value}</span>
      <Copy className="size-3 shrink-0 opacity-0 transition-opacity group-hover/id:opacity-100 group-focus-visible/id:opacity-100" />
    </button>
  );
}

/**
 * The booking reference. It is stored encrypted, so the card shows only the last two characters.
 * The eye opens the full reference (the server records every view) with a copy button, and it
 * hides itself again after 30 seconds.
 */
function PnrReveal({ job }: { job: CheckinJobDto }) {
  const [pnr, setPnr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  async function show() {
    setBusy(true);
    try {
      const d = await apiFetch<{ pnr: string }>(`/api/v1/admin/checkins/${job.id}/reveal`, {
        method: 'POST',
      });
      setPnr(d.pnr);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setPnr(null), 30_000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open the booking reference.');
    } finally {
      setBusy(false);
    }
  }

  if (pnr) {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-lg border border-primary/25 bg-primary/5 py-0.5 pl-2.5 pr-0.5">
        <span className="font-mono text-base font-bold tracking-[0.2em]">{pnr}</span>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Copy booking reference"
          title="Copy"
          onClick={() => {
            void navigator.clipboard.writeText(pnr).then(
              () => toast.success('Booking reference copied'),
              () => toast.error('Could not copy. Select it and copy by hand.'),
            );
          }}
        >
          <Copy />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Hide booking reference"
          title="Hide"
          onClick={() => setPnr(null)}
        >
          <EyeOff />
        </Button>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-muted/40 py-0.5 pl-2.5 pr-0.5">
      <span className="font-mono text-sm font-semibold tracking-[0.2em] text-muted-foreground">
        {job.bookingHint}
      </span>
      {job.status === 'waiting' ? (
        <Button
          size="icon-sm"
          variant="ghost"
          disabled={busy}
          onClick={() => void show()}
          aria-label={`Show ${job.customerName}'s booking reference`}
          title="Show booking reference"
        >
          {busy ? <LoaderCircle className="animate-spin" /> : <Eye />}
        </Button>
      ) : (
        <span className="w-2" />
      )}
    </span>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-1 md:items-end">
      <span className="text-[11px] leading-none text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

/** A compact button for the stub: one clear label, same size, two to a row. */
const SB = 'h-8 w-full justify-center bg-card/80 px-2 text-[13px]';

function Stub({ j, h }: { j: CheckinJobDto; h: CardHandlers }) {
  const busy = h.busyId === j.id;

  if (j.status === 'waiting') {
    return (
      <>
        <CheckinLinkButton airline={j.airline} consent waiting className="w-full" />
        <div className="grid grid-cols-2 gap-1.5">
          <Button
            size="sm"
            variant="outline"
            className={SB}
            disabled={busy}
            onClick={() => h.onStatus(j, 'completed')}
            title="Mark this web check-in as done"
          >
            <CircleCheck className="text-success" /> Mark done
          </Button>
          <Button size="sm" variant="outline" className={SB} onClick={() => h.onView(j)}>
            <Eye /> View
          </Button>
          <Button size="sm" variant="outline" className={SB} onClick={() => h.onUpload(j)}>
            <Upload /> Upload
          </Button>
          <Button size="sm" variant="outline" className={SB} onClick={() => h.onEdit(j)}>
            <Pencil /> Edit
          </Button>
        </div>
        <Button
          size="sm"
          variant="ghost"
          className="h-8 w-full text-[13px] text-destructive hover:bg-destructive/10"
          disabled={busy}
          onClick={() => h.onCancel(j)}
        >
          <Ban /> Cancel check-in
        </Button>
      </>
    );
  }

  const pass = j.passes[0];
  return (
    <>
      <p
        className={`flex items-center gap-1.5 text-sm font-bold ${
          j.status === 'completed' ? 'text-success' : 'text-muted-foreground'
        }`}
      >
        {j.status === 'completed' ? <CircleCheck className="size-4" /> : <Ban className="size-4" />}
        {j.status === 'completed' ? 'Checked in' : 'Cancelled'}
      </p>
      {pass && (
        <Button
          size="sm"
          variant="outline"
          className={SB}
          disabled={h.busyId === pass.id}
          onClick={() => h.onOpenPass(pass.id, true)}
          title={`View ${pass.fileName}`}
        >
          {h.busyId === pass.id ? <LoaderCircle className="animate-spin" /> : <Eye />}
          Open pass
        </Button>
      )}
      <div className="grid grid-cols-2 gap-1.5">
        {pass ? (
          <Button
            size="sm"
            variant="outline"
            className={SB}
            onClick={() => h.onOpenPass(pass.id, false)}
            title={`Download ${pass.fileName} (${formatFileSize(pass.sizeBytes)})`}
          >
            <Download /> Download
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            className={SB}
            disabled={busy}
            onClick={() => h.onStatus(j, 'waiting')}
            title="Mark this web check-in as not done"
          >
            <Undo2 /> Not done
          </Button>
        )}
        <Button size="sm" variant="outline" className={SB} onClick={() => h.onView(j)}>
          <Eye /> View
        </Button>
      </div>
      {pass ? (
        <Button
          size="sm"
          variant="ghost"
          className="h-8 w-full text-[13px] text-destructive hover:bg-destructive/10"
          onClick={() => h.onDeletePass({ id: pass.id, name: j.customerName })}
        >
          <Trash2 /> Delete boarding pass
        </Button>
      ) : (
        <Button
          size="sm"
          variant="ghost"
          className="h-8 w-full text-[13px] text-destructive hover:bg-destructive/10"
          disabled={busy}
          onClick={() => h.onDelete(j)}
        >
          <Trash2 /> Delete check-in
        </Button>
      )}
    </>
  );
}

/** One web check-in, laid out like a boarding pass: actions on the stub, the flight on the pass. */
export function CheckinCard({ job: j, h }: { job: CheckinJobDto; h: CardHandlers }) {
  const when = j.status === 'waiting' ? departure(j.travelDate) : null;
  return (
    <Shell tint={STUB_TINT[j.status]} stub={<Stub j={j} h={h} />}>
      <div className="flex min-w-0 flex-col gap-1.5">
        <Route route={j.route} />
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
          <span>
            {airlineName(j.airline)}, {dateLabel(j.travelDate)}
          </span>
          {when && (
            <Badge variant={TONE_BADGE[when.tone]} className="px-2 py-0 text-[11px]">
              {when.text}
            </Badge>
          )}
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <button
          type="button"
          onClick={() => h.onView(j)}
          className="w-fit max-w-full truncate rounded text-left text-base font-bold leading-tight outline-none hover:text-primary hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/40"
          title="View all details"
        >
          {j.customerName}
        </button>
        {j.passengerLabel && (
          <span className="truncate text-xs text-muted-foreground">{j.passengerLabel}</span>
        )}
        <CopyId value={j.customerRef} />
      </div>
      <div className="flex items-start gap-4 md:flex-col md:items-end md:gap-2.5">
        <Badge
          variant={CHECKIN_STATUS_VARIANT[j.status]}
          dot
          title={`${j.manual ? 'Marked by the team. ' : ''}Updated ${formatDateTime(j.updatedAt)}`}
        >
          {CHECKIN_STATUS_LABEL[j.status]}
        </Badge>
        <Field label="Booking reference">
          <PnrReveal job={j} />
        </Field>
      </div>
    </Shell>
  );
}

/** A booking the customer did not agree to check in. Read-only, with the button faded. */
export function DeclinedCard({ d }: { d: DeclinedBookingDto }) {
  return (
    <Shell
      tint={STUB_TINT.declined}
      stub={
        <>
          <CheckinLinkButton
            airline={d.airline}
            consent={false}
            waiting={false}
            className="w-full"
          />
          <p className="text-xs leading-snug text-muted-foreground">
            The customer chose not to use web check-in.
          </p>
        </>
      }
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        <Route route={d.route} />
        <p className="text-sm text-muted-foreground">
          {airlineName(d.airline)}, {dateLabel(d.travelDate)}
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <span className="truncate text-base font-bold leading-tight">{d.customerName}</span>
        <CopyId value={d.bookingId} />
      </div>
      <div className="flex items-start md:justify-end">
        <Badge variant="muted" dot title={`Received ${formatDateTime(d.receivedAt)}`}>
          No consent
        </Badge>
      </div>
    </Shell>
  );
}

export function CardSkeleton() {
  return (
    <li className="flex overflow-hidden rounded-2xl border border-border bg-card">
      <div className="w-[15.5rem] shrink-0 border-r-2 border-dashed border-border bg-muted/40 p-3">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="mt-2 h-8 w-full" />
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-4 w-56" />
      </div>
    </li>
  );
}
