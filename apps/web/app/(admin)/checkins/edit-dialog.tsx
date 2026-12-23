'use client';

import { CircleAlert, LoaderCircle, Plus, Trash2 } from 'lucide-react';
import {
  AIRLINE_CATALOG,
  type CheckinBookingDetailsDto,
  type CheckinJobDto,
} from '@izhinga/contracts';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Alert } from '@/components/ui/alert';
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

type Flight = NonNullable<CheckinBookingDetailsDto['flights']>[number];
type Person = NonNullable<CheckinBookingDetailsDto['passengers']>[number];
type Trip = NonNullable<CheckinBookingDetailsDto['trip']>;

const blankFlight = (): Flight => ({
  airline: '',
  flightNumber: '',
  from: '',
  to: '',
  departs: '',
});
const blankPerson = (): Person => ({ firstName: '', lastName: '', paxType: 'ADT' });

/** Empty text becomes "not set", so a cleared box is not saved as an empty value. */
const clean = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T;

function Box({
  label,
  value,
  onChange,
  className,
  wrap,
  ...rest
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  className?: string;
  /** Classes for the whole labelled box, for example to span two columns. */
  wrap?: string;
} & Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange'>) {
  return (
    <label
      className={`flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground ${wrap ?? ''}`}
    >
      {label}
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`text-sm font-normal text-foreground ${className ?? ''}`}
        {...rest}
      />
    </label>
  );
}

function Group({
  title,
  hint,
  action,
  children,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-end justify-between gap-2 border-b border-border pb-1">
        <div>
          <h3 className="text-sm font-bold">{title}</h3>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/**
 * Edit everything stored for a check-in: the record, the booking reference and contact, the trip,
 * every flight and every traveller. The stored values open already filled in (opening them is
 * recorded in the activity log, as for the View window).
 */
export function EditCheckinDialog({
  job,
  onClose,
  onDone,
}: {
  job: CheckinJobDto;
  onClose: () => void;
  onDone: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [loadNote, setLoadNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [customerName, setCustomerName] = useState(job.customerName);
  const [passengerLabel, setPassengerLabel] = useState(job.passengerLabel ?? '');
  const [airline, setAirline] = useState(job.airline);
  const [route, setRoute] = useState(job.route ?? '');
  const [travelDate, setTravelDate] = useState(job.travelDate ?? '');

  const [pnr, setPnr] = useState('');
  const [altPnr, setAltPnr] = useState('');
  const [contact, setContact] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');

  const [trip, setTrip] = useState<Trip | null>(null);
  const [airlineName, setAirlineName] = useState('');
  const [cabinClass, setCabinClass] = useState('');
  const [flightStatus, setFlightStatus] = useState('');
  const [adults, setAdults] = useState('0');
  const [children, setChildren] = useState('0');
  const [infants, setInfants] = useState('0');

  const [flights, setFlights] = useState<Flight[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  /** What was loaded, so only real changes are sent. */
  const [start, setStart] = useState<{ flights: string; people: string } | null>(null);
  const [hasDetails, setHasDetails] = useState(false);

  useEffect(() => {
    let live = true;
    apiFetch<CheckinBookingDetailsDto>(`/api/v1/admin/checkins/${job.id}/reveal`, {
      method: 'POST',
    })
      .then((d) => {
        if (!live) return;
        setPnr(d.pnr);
        setAltPnr(d.altPnr ?? '');
        setContact(d.contact);
        setPhone(d.phone ?? '');
        setEmail(d.email ?? '');
        setFlights(d.flights ?? []);
        setPeople(d.passengers ?? []);
        setStart({
          flights: JSON.stringify(d.flights ?? []),
          people: JSON.stringify(d.passengers ?? []),
        });
        if (d.trip) {
          setTrip(d.trip);
          setAirlineName(d.trip.airlineName ?? '');
          setCabinClass(d.trip.cabinClass ?? '');
          setFlightStatus(d.trip.flightStatus ?? '');
          setAdults(String(d.trip.adults));
          setChildren(String(d.trip.children));
          setInfants(String(d.trip.infants));
        }
        setHasDetails(true);
      })
      .catch(() => {
        if (live) {
          setLoadNote(
            'The stored booking details could not be opened, so only the record can be edited now.',
          );
        }
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [job.id]);

  const flightsDrive = hasDetails && flights.length > 0;
  const setFlight = (i: number, patch: Partial<Flight>) =>
    setFlights((l) => l.map((f, n) => (n === i ? { ...f, ...patch } : f)));
  const setPerson = (i: number, patch: Partial<Person>) =>
    setPeople((l) => l.map((p, n) => (n === i ? { ...p, ...patch } : p)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body: Record<string, unknown> = {
      customerName,
      passengerLabel,
      airline,
      pnr,
      contact,
    };
    if (!flightsDrive) {
      body.route = route;
      body.travelDate = travelDate;
    }
    if (hasDetails) {
      Object.assign(body, { altPnr, phone, email });
      if (JSON.stringify(flights) !== start?.flights && flights.length > 0) {
        body.flights = flights.map((f) => clean(f));
      }
      if (JSON.stringify(people) !== start?.people) body.passengers = people.map((p) => clean(p));
    }
    if (trip) {
      Object.assign(body, {
        airlineName,
        cabinClass,
        flightStatus,
        adults: Number(adults) || 0,
        children: Number(children) || 0,
        infants: Number(infants) || 0,
      });
    }
    try {
      await apiFetch(`/api/v1/admin/checkins/${job.id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      toast.success('Check-in updated');
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the changes.');
      setBusy(false);
    }
  }

  const off = busy || loading;

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-3xl">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div>
            <DialogTitle>Edit check-in</DialogTitle>
            <DialogDescription>
              Change anything the team sees for {job.customerName}. A new booking from the app for
              the same booking ID will overwrite these edits.
            </DialogDescription>
          </div>
          {error && (
            <Alert variant="destructive">
              <CircleAlert />
              <span>{error}</span>
            </Alert>
          )}
          {loadNote && (
            <Alert>
              <CircleAlert />
              <span>{loadNote}</span>
            </Alert>
          )}
          {loading && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" /> Opening the stored details…
            </p>
          )}

          <Group title="Customer">
            <div className="grid gap-2 sm:grid-cols-2">
              <Box
                label="Customer name"
                value={customerName}
                onChange={setCustomerName}
                required
                maxLength={100}
                disabled={off}
              />
              <Box
                label="Passenger label"
                value={passengerLabel}
                onChange={setPassengerLabel}
                maxLength={80}
                disabled={off}
              />
            </div>
          </Group>

          <Group title="Booking reference and contact" hint="What the airline's site asks for.">
            <div className="grid gap-2 sm:grid-cols-3">
              <Box
                label="Booking reference (PNR)"
                value={pnr}
                onChange={(v) => setPnr(v.toUpperCase())}
                maxLength={8}
                autoComplete="off"
                spellCheck={false}
                className="font-mono uppercase tracking-widest"
                disabled={off}
              />
              <Box
                label="Reseller reference"
                value={altPnr}
                onChange={(v) => setAltPnr(v.toUpperCase())}
                maxLength={12}
                autoComplete="off"
                className="font-mono uppercase"
                disabled={off || !hasDetails}
              />
              <Box
                label="Email or last name"
                value={contact}
                onChange={setContact}
                maxLength={120}
                autoComplete="off"
                disabled={off}
              />
              <Box
                label="Phone"
                value={phone}
                onChange={setPhone}
                maxLength={20}
                autoComplete="off"
                disabled={off || !hasDetails}
              />
              <Box
                label="Email"
                value={email}
                onChange={setEmail}
                maxLength={120}
                autoComplete="off"
                disabled={off || !hasDetails}
              />
            </div>
          </Group>

          <Group
            title="Flight"
            hint={flightsDrive ? 'The route and date follow the first and last flight.' : undefined}
          >
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                Airline
                <Input
                  list="edit-airlines"
                  value={airline}
                  onChange={(e) => setAirline(e.target.value.toUpperCase())}
                  maxLength={3}
                  disabled={off}
                  className="text-sm font-normal text-foreground"
                />
                <datalist id="edit-airlines">
                  {AIRLINE_CATALOG.map((a) => (
                    <option key={a.code} value={a.code}>
                      {a.name}
                    </option>
                  ))}
                </datalist>
              </label>
              {!flightsDrive && (
                <>
                  <Box
                    label="Route"
                    value={route}
                    onChange={(v) => setRoute(v.toUpperCase())}
                    placeholder="DEL-BOM"
                    maxLength={7}
                    disabled={off}
                  />
                  <Box
                    label="Travel date"
                    value={travelDate}
                    onChange={setTravelDate}
                    placeholder="2026-12-31"
                    maxLength={10}
                    disabled={off}
                  />
                </>
              )}
              {trip && (
                <>
                  <Box
                    label="Airline name"
                    value={airlineName}
                    onChange={setAirlineName}
                    maxLength={60}
                    disabled={off}
                  />
                  <Box
                    label="Cabin"
                    value={cabinClass}
                    onChange={setCabinClass}
                    maxLength={30}
                    disabled={off}
                  />
                  <Box
                    label="Flight status"
                    value={flightStatus}
                    onChange={setFlightStatus}
                    maxLength={30}
                    disabled={off}
                  />
                  <Box
                    label="Adults"
                    type="number"
                    min={0}
                    max={9}
                    value={adults}
                    onChange={setAdults}
                    disabled={off}
                  />
                  <Box
                    label="Children"
                    type="number"
                    min={0}
                    max={9}
                    value={children}
                    onChange={setChildren}
                    disabled={off}
                  />
                  <Box
                    label="Infants"
                    type="number"
                    min={0}
                    max={9}
                    value={infants}
                    onChange={setInfants}
                    disabled={off}
                  />
                </>
              )}
            </div>
          </Group>

          {hasDetails && (
            <Group
              title={`Flights (${flights.length})`}
              hint="Times are local to the airport, as the booking gave them."
              action={
                flights.length < 6 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={off}
                    onClick={() => setFlights((l) => [...l, blankFlight()])}
                  >
                    <Plus /> Add flight
                  </Button>
                )
              }
            >
              {flights.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  No flights stored. Add one if you need it.
                </p>
              )}
              {flights.map((f, i) => (
                <div
                  key={i}
                  className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold">Flight {i + 1}</p>
                    {flights.length > 1 && (
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Remove flight ${i + 1}`}
                        title="Remove"
                        disabled={off}
                        onClick={() => setFlights((l) => l.filter((_, n) => n !== i))}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <Box
                      label="Airline"
                      value={f.airline}
                      onChange={(v) => setFlight(i, { airline: v.toUpperCase() })}
                      maxLength={3}
                      disabled={off}
                    />
                    <Box
                      label="Flight number"
                      value={f.flightNumber}
                      onChange={(v) => setFlight(i, { flightNumber: v })}
                      maxLength={8}
                      disabled={off}
                    />
                    <Box
                      label="Fare class"
                      value={f.fareClass ?? ''}
                      onChange={(v) => setFlight(i, { fareClass: v.toUpperCase() })}
                      maxLength={4}
                      disabled={off}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <Box
                      label="From"
                      value={f.from}
                      onChange={(v) => setFlight(i, { from: v.toUpperCase() })}
                      maxLength={3}
                      placeholder="DEL"
                      disabled={off}
                    />
                    <Box
                      label="From terminal"
                      value={f.fromTerminal ?? ''}
                      onChange={(v) => setFlight(i, { fromTerminal: v })}
                      maxLength={8}
                      disabled={off}
                    />
                    <Box
                      label="Departs"
                      value={f.departs}
                      onChange={(v) => setFlight(i, { departs: v })}
                      maxLength={40}
                      placeholder="2027-02-10T04:30:00"
                      wrap="col-span-2"
                      disabled={off}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <Box
                      label="To"
                      value={f.to}
                      onChange={(v) => setFlight(i, { to: v.toUpperCase() })}
                      maxLength={3}
                      placeholder="DXB"
                      disabled={off}
                    />
                    <Box
                      label="To terminal"
                      value={f.toTerminal ?? ''}
                      onChange={(v) => setFlight(i, { toTerminal: v })}
                      maxLength={8}
                      disabled={off}
                    />
                    <Box
                      label="Arrives"
                      value={f.arrives ?? ''}
                      onChange={(v) => setFlight(i, { arrives: v })}
                      maxLength={40}
                      placeholder="2027-02-10T07:00:00"
                      wrap="col-span-2"
                      disabled={off}
                    />
                  </div>
                </div>
              ))}
            </Group>
          )}

          {hasDetails && (
            <Group
              title={`Passengers (${people.length})`}
              action={
                people.length < 9 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={off}
                    onClick={() => setPeople((l) => [...l, blankPerson()])}
                  >
                    <Plus /> Add passenger
                  </Button>
                )
              }
            >
              {people.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  No passengers stored. Add one if you need it.
                </p>
              )}
              {people.map((p, i) => (
                <div
                  key={i}
                  className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold">Passenger {i + 1}</p>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Remove passenger ${i + 1}`}
                      title="Remove"
                      disabled={off}
                      onClick={() => setPeople((l) => l.filter((_, n) => n !== i))}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <Box
                      label="Title"
                      value={p.title ?? ''}
                      onChange={(v) => setPerson(i, { title: v })}
                      maxLength={10}
                      disabled={off}
                    />
                    <Box
                      label="First name"
                      value={p.firstName}
                      onChange={(v) => setPerson(i, { firstName: v })}
                      maxLength={60}
                      required
                      disabled={off}
                    />
                    <Box
                      label="Last name"
                      value={p.lastName}
                      onChange={(v) => setPerson(i, { lastName: v })}
                      maxLength={60}
                      required
                      disabled={off}
                    />
                    <Box
                      label="Type (ADT, CHD, INF)"
                      value={p.paxType}
                      onChange={(v) => setPerson(i, { paxType: v.toUpperCase() })}
                      maxLength={4}
                      disabled={off}
                    />
                    <Box
                      label="Date of birth"
                      value={p.dateOfBirth ?? ''}
                      onChange={(v) => setPerson(i, { dateOfBirth: v })}
                      maxLength={30}
                      placeholder="1990-05-21"
                      disabled={off}
                    />
                    <Box
                      label="Ticket number"
                      value={p.ticketNumber ?? ''}
                      onChange={(v) => setPerson(i, { ticketNumber: v })}
                      maxLength={30}
                      disabled={off}
                    />
                    <Box
                      label="Nationality"
                      value={p.nationality ?? ''}
                      onChange={(v) => setPerson(i, { nationality: v.toUpperCase() })}
                      maxLength={3}
                      placeholder="IN"
                      disabled={off}
                    />
                    <Box
                      label="Passport country"
                      value={p.passportCountry ?? ''}
                      onChange={(v) => setPerson(i, { passportCountry: v.toUpperCase() })}
                      maxLength={3}
                      placeholder="IN"
                      disabled={off}
                    />
                    <Box
                      label="Passport number"
                      value={p.passportNumber ?? ''}
                      onChange={(v) => setPerson(i, { passportNumber: v.toUpperCase() })}
                      maxLength={20}
                      wrap="col-span-2"
                      disabled={off}
                    />
                    <Box
                      label="Passport expiry"
                      value={p.passportExpiry ?? ''}
                      onChange={(v) => setPerson(i, { passportExpiry: v })}
                      maxLength={30}
                      placeholder="2031-05-01"
                      wrap="col-span-2"
                      disabled={off}
                    />
                  </div>
                </div>
              ))}
            </Group>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="gradient" disabled={off}>
              {busy && <LoaderCircle className="animate-spin" />}
              Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
