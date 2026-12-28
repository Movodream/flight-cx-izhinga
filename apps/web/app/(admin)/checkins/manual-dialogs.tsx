'use client';

import {
  CircleAlert,
  Copy,
  ExternalLink,
  LoaderCircle,
  Plane,
  ShieldCheck,
  Upload,
  Users,
} from 'lucide-react';
import {
  airlineCheckinUrl,
  AIRLINE_CATALOG,
  MANUAL_PASS_MAX_BYTES,
  type CheckinBookingDetailsDto,
  type CheckinJobDto,
} from '@izhinga/contracts';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/client';
import {
  CHECKIN_STATUS_LABEL,
  CHECKIN_STATUS_VARIANT,
  formatDateTime,
  formatFileSize,
  legName,
} from '@/lib/labels';

/**
 * Opens the airline's own web check-in page in a new tab. It is only live when the customer agreed
 * to web check-in AND the check-in is still waiting; otherwise it stays faded and says why.
 */
export function CheckinLinkButton({
  airline,
  consent,
  waiting,
  size = 'sm',
  className,
}: {
  airline: string;
  consent: boolean;
  waiting: boolean;
  size?: 'sm' | 'default';
  className?: string;
}) {
  const url = airlineCheckinUrl(airline);
  const reason = !consent
    ? 'The customer did not agree to web check-in.'
    : !waiting
      ? 'This check-in is already finished or cancelled.'
      : !url
        ? `No official check-in page is saved for ${airline} yet.`
        : null;
  return (
    <Button
      size={size}
      variant="gradient"
      className={className}
      disabled={reason !== null}
      title={reason ?? 'Open the airline’s check-in page in a new tab'}
      onClick={() => url && window.open(url, '_blank', 'noopener,noreferrer')}
    >
      <ExternalLink /> Check-in
    </Button>
  );
}

/** A value the team types into the airline's site, with a one-click copy. */
function CopyField({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 py-1.5 pl-3 pr-1.5">
      <div className="min-w-0">
        <p className="text-[11px] leading-tight text-muted-foreground">{label}</p>
        <p
          className={
            strong
              ? 'break-all font-mono text-lg font-bold leading-tight tracking-widest'
              : 'break-all font-mono text-sm font-semibold leading-tight'
          }
        >
          {value}
        </p>
      </div>
      <Button
        size="icon-sm"
        variant="ghost"
        onClick={() => {
          void navigator.clipboard.writeText(value).then(
            () => toast.success(`${label} copied`),
            () => toast.error('Could not copy. Select it and copy by hand.'),
          );
        }}
        aria-label={`Copy ${label}`}
        title="Copy"
      >
        <Copy />
      </Button>
    </div>
  );
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-baseline justify-between gap-4 border-b border-border/60 py-1 last:border-0">
    <dt className="shrink-0 text-xs text-muted-foreground">{label}</dt>
    <dd className="min-w-0 text-right text-sm font-medium">{children}</dd>
  </div>
);

const Section = ({
  title,
  icon,
  children,
}: {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
}) => (
  <section className="flex flex-col gap-2">
    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
      {icon}
      {title}
    </h3>
    {children}
  </section>
);

/** Local airport time exactly as the booking gave it, so it is shown without any conversion. */
const localTime = (iso?: string) =>
  iso
    ? new Date(`${iso.slice(0, 19)}Z`).toLocaleString('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'UTC',
      })
    : undefined;

const plural = (n: number, word: string) => (n > 0 ? `${n} ${word}${n === 1 ? '' : 's'}` : null);

/**
 * Everything the app sent for one check-in, laid out for the person who checks the customer in by
 * hand: the flight, the references to type in, and every traveller. Nothing is fetched until this
 * opens, each view is audited by the server, and closing it discards the details from the page.
 * Once a check-in is finished or cancelled the sensitive details are gone, so only the summary is
 * shown.
 */
export function ViewCheckinDialog({
  job,
  onClose,
  onUpload,
}: {
  job: CheckinJobDto;
  onClose: () => void;
  onUpload: (job: CheckinJobDto) => void;
}) {
  const waiting = job.status === 'waiting';
  const [d, setD] = useState<CheckinBookingDetailsDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(false);

  useEffect(() => {
    if (!waiting || asked.current) return;
    asked.current = true;
    apiFetch<CheckinBookingDetailsDto>(`/api/v1/admin/checkins/${job.id}/reveal`, {
      method: 'POST',
    })
      .then(setD)
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : 'Could not open the booking details.'),
      );
  }, [job.id, waiting]);

  const airline = AIRLINE_CATALOG.find((a) => a.code === job.airline);
  const travellers = d?.trip
    ? [
        plural(d.trip.adults, 'adult'),
        plural(d.trip.children, 'child'),
        plural(d.trip.infants, 'infant'),
      ]
        .filter(Boolean)
        .join(', ')
    : '';

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <div className="flex flex-col gap-1">
          <DialogTitle>Check-in details</DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-foreground">{job.customerName}</span>
            <Badge variant={CHECKIN_STATUS_VARIANT[job.status]} dot>
              {CHECKIN_STATUS_LABEL[job.status]}
            </Badge>
            {d?.trip && (
              <Badge variant="muted">
                {d.trip.tripKind === 'international' ? 'International' : 'Domestic'} ·{' '}
                {legName(d.trip.journeyLeg)}
              </Badge>
            )}
          </DialogDescription>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <CopyField label="Booking ID" value={job.customerRef} />
          {d ? (
            <CopyField label="Booking reference (PNR)" value={d.pnr} strong />
          ) : (
            <div className="flex min-w-0 flex-col justify-center rounded-lg border border-dashed border-border bg-muted/30 px-3 py-1.5">
              <p className="text-[11px] leading-tight text-muted-foreground">
                Booking reference (PNR)
              </p>
              <p className="font-mono text-lg font-bold leading-tight tracking-widest">
                {job.bookingHint}
              </p>
              <p className="text-[11px] leading-tight text-muted-foreground">
                {waiting
                  ? error
                    ? 'Could not be opened'
                    : 'Opening the full reference…'
                  : 'Removed once a check-in is finished or cancelled'}
              </p>
            </div>
          )}
        </div>

        {error && (
          <Alert variant="destructive">
            <CircleAlert />
            <span>{error}</span>
          </Alert>
        )}
        {waiting && !d && !error && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" aria-hidden /> Opening…
          </p>
        )}
        {!waiting && (
          <p className="rounded-lg bg-secondary px-3 py-2 text-xs text-muted-foreground">
            Booking references and passenger details are removed once a check-in is finished or
            cancelled.
          </p>
        )}

        {d && (
          <div className="flex flex-col gap-4" aria-live="polite">
            <Section title="Flight" icon={<Plane className="size-3.5" aria-hidden />}>
              {d.flights?.map((f, i) => (
                <div key={i} className="rounded-xl border border-border bg-card px-3 py-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <p className="text-lg font-extrabold leading-tight tracking-tight">
                      {f.from} <span className="text-muted-foreground">to</span> {f.to}
                    </p>
                    <p className="text-sm font-semibold">
                      {f.airline} {f.flightNumber}
                      {f.fareClass ? (
                        <span className="font-normal text-muted-foreground">
                          {' '}
                          · fare class {f.fareClass}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <div className="mt-1 grid gap-x-6 gap-y-0.5 text-sm sm:grid-cols-2">
                    <p>
                      <span className="text-muted-foreground">Departs </span>
                      <span className="font-medium">{localTime(f.departs)}</span>
                      {f.fromTerminal && (
                        <span className="text-muted-foreground"> · Terminal {f.fromTerminal}</span>
                      )}
                    </p>
                    {f.arrives && (
                      <p>
                        <span className="text-muted-foreground">Arrives </span>
                        <span className="font-medium">{localTime(f.arrives)}</span>
                        {f.toTerminal && (
                          <span className="text-muted-foreground"> · Terminal {f.toTerminal}</span>
                        )}
                      </p>
                    )}
                  </div>
                </div>
              ))}
              {d.trip && (
                <dl className="grid gap-x-8 sm:grid-cols-2">
                  <Fact label="Airline">
                    {d.trip.airlineName ?? airline?.name ?? job.airline} ({job.airline})
                  </Fact>
                  {d.trip.cabinClass && <Fact label="Cabin">{d.trip.cabinClass}</Fact>}
                  {d.trip.flightStatus && <Fact label="Flight status">{d.trip.flightStatus}</Fact>}
                  {travellers && <Fact label="Travellers">{travellers}</Fact>}
                </dl>
              )}
            </Section>

            <Section title="Contact details the airline asks for">
              <div className="grid gap-2 sm:grid-cols-2">
                <CopyField label="Email or last name" value={d.contact} />
                {d.phone && <CopyField label="Phone" value={d.phone} />}
                {d.email && d.email !== d.contact && <CopyField label="Email" value={d.email} />}
                {d.altPnr && <CopyField label="Reseller reference" value={d.altPnr} />}
              </div>
            </Section>

            <Section
              title={`Passengers (${d.passengers?.length ?? 0})`}
              icon={<Users className="size-3.5" aria-hidden />}
            >
              {d.passengers?.map((p, i) => (
                <div key={i} className="flex flex-col gap-2 rounded-xl border border-border p-2.5">
                  <p className="text-xs font-semibold text-muted-foreground">
                    Passenger {i + 1} · {p.paxType}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <CopyField
                      label="Name"
                      value={[p.title, p.firstName, p.lastName].filter(Boolean).join(' ')}
                    />
                    {p.dateOfBirth && <CopyField label="Date of birth" value={p.dateOfBirth} />}
                    {p.ticketNumber && <CopyField label="Ticket number" value={p.ticketNumber} />}
                    {p.nationality && <CopyField label="Nationality" value={p.nationality} />}
                    {p.passportNumber && (
                      <CopyField label="Passport number" value={p.passportNumber} />
                    )}
                    {p.passportExpiry && (
                      <CopyField label="Passport expiry" value={p.passportExpiry} />
                    )}
                    {p.passportCountry && (
                      <CopyField label="Passport country" value={p.passportCountry} />
                    )}
                  </div>
                </div>
              ))}
            </Section>
          </div>
        )}

        <Section title="Record">
          <dl className="grid gap-x-8 sm:grid-cols-2">
            {!d && (
              <>
                <Fact label="Airline">
                  {airline ? `${airline.name} (${job.airline})` : job.airline}
                </Fact>
                <Fact label="Route">{job.route ?? 'Not given'}</Fact>
                <Fact label="Travel date">{job.travelDate ?? 'Not given'}</Fact>
                <Fact label="Booking reference">
                  <span className="font-mono">{job.bookingHint}</span>
                </Fact>
              </>
            )}
            {job.passengerLabel && <Fact label="Passenger">{job.passengerLabel}</Fact>}
            <Fact label="Added">{formatDateTime(job.createdAt)}</Fact>
            <Fact label="Last changed">{formatDateTime(job.updatedAt)}</Fact>
            {d?.trip?.consentAt && (
              <Fact label="Consent given">{formatDateTime(d.trip.consentAt)}</Fact>
            )}
            {d?.trip && (
              <Fact label="Sent by the app">
                {d.trip.timesSent} {d.trip.timesSent === 1 ? 'time' : 'times'}
              </Fact>
            )}
            {job.finishedAt && (
              <Fact label="Finished">
                {formatDateTime(job.finishedAt)}
                {job.manual ? ' · by hand' : ''}
              </Fact>
            )}
            <Fact label="Boarding passes">{job.passes.length}</Fact>
          </dl>
        </Section>

        {d && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="size-3.5 text-success" aria-hidden />
            This view was recorded in the activity log. Close it when you are done: the details are
            not kept on the page.
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <CheckinLinkButton airline={job.airline} consent waiting={waiting} size="default" />
          {waiting && (
            <Button
              variant="outline"
              onClick={() => {
                onClose();
                onUpload(job);
              }}
            >
              <Upload /> Upload pass
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const ACCEPT = 'application/pdf,image/png,image/jpeg';

/** Uploads the boarding pass a person got by checking in by hand, and finishes the check-in. */
export function ManualUploadDialog({
  job,
  onClose,
  onDone,
}: {
  job: CheckinJobDto;
  onClose: () => void;
  onDone: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function choose(f: File | null) {
    setError(null);
    if (f && f.size > MANUAL_PASS_MAX_BYTES) {
      setFile(null);
      setError(`That file is ${formatFileSize(f.size)}. The limit is 10 MB.`);
      return;
    }
    setFile(f);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      setError('Choose the boarding pass file first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.set('file', file);
      await apiFetch(`/api/v1/admin/checkins/${job.id}/manual-pass`, { method: 'POST', body });
      toast.success('Boarding pass saved. The check-in is marked as done.');
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the boarding pass.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogTitle>Upload the boarding pass</DialogTitle>
          <DialogDescription>
            Only do this after you have checked {job.customerName} in on the airline&rsquo;s website
            yourself. It saves the pass against the customer and marks this check-in as done by
            hand. PDF, PNG or JPEG, up to 10 MB.
          </DialogDescription>
          {error && (
            <Alert variant="destructive">
              <CircleAlert />
              <span>{error}</span>
            </Alert>
          )}
          <Input
            type="file"
            accept={ACCEPT}
            aria-label="Boarding pass file"
            onChange={(e) => choose(e.target.files?.[0] ?? null)}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="gradient" disabled={busy || !file}>
              {busy ? <LoaderCircle className="animate-spin" /> : <Upload />}
              Save boarding pass
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Edits a check-in that is still waiting. The stored booking reference and contact are never shown
 * again, so those two boxes start empty and an empty box keeps the stored value.
 */
