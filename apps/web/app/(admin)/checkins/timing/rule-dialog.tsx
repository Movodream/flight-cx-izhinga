'use client';

import { type AirlineTiming, type TimingRuleRowDto, type TimingRule } from '@izhinga/contracts';
import { LoaderCircle } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Field } from '@/components/field';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { apiFetch, ClientApiError } from '@/lib/client';

type Unit = 'h' | 'min';
interface Duration {
  value: string;
  unit: Unit;
}
interface RuleForm {
  enabled: boolean;
  fromBooking: boolean;
  opens: Duration;
  closes: Duration;
  confirmed: boolean;
  note: string;
}

const toDuration = (minutes: number): Duration =>
  minutes % 60 === 0 && minutes >= 60
    ? { value: String(minutes / 60), unit: 'h' }
    : { value: String(minutes), unit: 'min' };

const toMinutes = (d: Duration): number | null => {
  const n = Number(d.value);
  if (!d.value.trim() || !Number.isFinite(n) || n < 0) return null;
  return Math.round(d.unit === 'h' ? n * 60 : n);
};

function formFrom(rule: TimingRule | undefined): RuleForm {
  return {
    enabled: Boolean(rule),
    fromBooking: rule ? rule.opensMinutesBefore === null : false,
    opens: toDuration(rule?.opensMinutesBefore ?? 2880),
    closes: toDuration(rule?.closesMinutesBefore ?? 60),
    confirmed: rule?.confirmed ?? false,
    note: rule?.note ?? '',
  };
}

/** The rule as the API takes it, or an error message for the person filling it in. */
function ruleBody(f: RuleForm): { rule: TimingRule | null } | { error: string } {
  if (!f.enabled) return { rule: null };
  const closes = toMinutes(f.closes);
  if (closes === null) return { error: 'Enter when check-in closes.' };
  let opens: number | null = null;
  if (!f.fromBooking) {
    opens = toMinutes(f.opens);
    if (opens === null || opens < 1) return { error: 'Enter when check-in opens.' };
    if (closes >= opens) return { error: 'Check-in must close after it opens.' };
  }
  return {
    rule: {
      opensMinutesBefore: opens,
      closesMinutesBefore: closes,
      confirmed: f.confirmed,
      ...(f.note.trim() ? { note: f.note.trim() } : {}),
    },
  };
}

function DurationInput({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: Duration;
  onChange: (d: Duration) => void;
  disabled?: boolean;
}) {
  return (
    <Field label={label}>
      {({ id }) => (
        <div className="flex gap-2">
          <Input
            id={id}
            inputMode="decimal"
            value={value.value}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, value: e.target.value.replace(/[^\d.]/g, '') })}
            className="w-24"
          />
          <Select
            value={value.unit}
            onValueChange={(u) => onChange({ ...value, unit: u as Unit })}
            disabled={disabled}
          >
            <SelectTrigger aria-label={`${label} unit`} className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="h">hours</SelectItem>
              <SelectItem value="min">minutes</SelectItem>
            </SelectContent>
          </Select>
          <span className="self-center text-sm text-muted-foreground">before departure</span>
        </div>
      )}
    </Field>
  );
}

function RuleSection({
  title,
  form,
  onChange,
}: {
  title: string;
  form: RuleForm;
  onChange: (f: RuleForm) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-3 rounded-xl border border-border p-3">
      <legend className="px-1 text-sm font-bold">{title}</legend>
      <label className="flex items-center justify-between gap-3 text-sm">
        <span>This airline has a web check-in rule for these flights</span>
        <Switch
          checked={form.enabled}
          onCheckedChange={(enabled) => onChange({ ...form, enabled })}
          aria-label={`${title}: has a rule`}
        />
      </label>
      {form.enabled && (
        <>
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>Opens as soon as the ticket is booked</span>
            <Switch
              checked={form.fromBooking}
              onCheckedChange={(fromBooking) => onChange({ ...form, fromBooking })}
              aria-label={`${title}: opens at booking`}
            />
          </label>
          <DurationInput
            label="Opens"
            value={form.opens}
            disabled={form.fromBooking}
            onChange={(opens) => onChange({ ...form, opens })}
          />
          <DurationInput
            label="Closes"
            value={form.closes}
            onChange={(closes) => onChange({ ...form, closes })}
          />
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>Confirmed on the airline’s own website</span>
            <Switch
              checked={form.confirmed}
              onCheckedChange={(confirmed) => onChange({ ...form, confirmed })}
              aria-label={`${title}: confirmed`}
            />
          </label>
          <Field label="Note" hint="What differs by route or airport. Shown on the list.">
            {({ id }) => (
              <Textarea
                id={id}
                rows={2}
                maxLength={240}
                value={form.note}
                onChange={(e) => onChange({ ...form, note: e.target.value })}
              />
            )}
          </Field>
        </>
      )}
    </fieldset>
  );
}

/** Adds an airline, or edits the rules of one. `row` is null when adding. */
export function RuleDialog({
  row,
  onClose,
  onSaved,
}: {
  row: TimingRuleRowDto | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const adding = row === null;
  const t: AirlineTiming | undefined = row?.timing;
  const [code, setCode] = useState('');
  const [name, setName] = useState(row?.name ?? '');
  const [kind, setKind] = useState<'indian' | 'foreign'>(row?.kind ?? 'foreign');
  const [auto, setAuto] = useState(Boolean(t?.autoCheckin));
  const [domesticOnly, setDomesticOnly] = useState(Boolean(t?.domesticOnly));
  const [domestic, setDomestic] = useState(formFrom(t?.domestic));
  const [international, setInternational] = useState(formFrom(t?.international));
  const [url, setUrl] = useState(row?.checkinUrl ?? '');
  const [note, setNote] = useState(t?.note ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const editable = adding || row.source === 'added';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(null);
    const d = ruleBody(domestic);
    if ('error' in d) return setFormError(`Domestic flights: ${d.error}`);
    const i = ruleBody(international);
    if ('error' in i) return setFormError(`International flights: ${i.error}`);
    const body = {
      ...(editable ? { name: name.trim(), kind } : {}),
      domestic: d.rule,
      international: i.rule,
      domesticOnly: kind === 'indian' && domesticOnly,
      autoCheckin: auto,
      ...(note.trim() ? { note: note.trim() } : {}),
      checkinUrl: url.trim() || null,
    };
    setBusy(true);
    try {
      if (adding) {
        await apiFetch('/api/v1/admin/checkin-timing/rules', {
          method: 'POST',
          body: JSON.stringify({ code: code.trim().toUpperCase(), ...body }),
        });
        onSaved('Airline added');
      } else {
        await apiFetch(`/api/v1/admin/checkin-timing/rules/${row.code}`, {
          method: 'PUT',
          body: JSON.stringify(body),
        });
        onSaved('Check-in times saved');
      }
    } catch (err) {
      if (err instanceof ClientApiError) {
        setErrors(err.fieldErrors);
        setFormError(
          err.code === 'DUPLICATE' ? 'That airline code is already in the list.' : err.message,
        );
      } else setFormError('Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogTitle>{adding ? 'Add an airline' : `Edit ${row.name}`}</DialogTitle>
        <DialogDescription>
          {adding
            ? 'Add an airline that is not in the list, with when its web check-in opens and closes.'
            : 'Change when this airline’s web check-in opens and closes. Your change replaces the built-in rule until you reset it.'}
        </DialogDescription>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          {formError && (
            <Alert variant="destructive">
              <span>{formError}</span>
            </Alert>
          )}
          {editable && (
            <div className="grid gap-3 sm:grid-cols-[7rem_1fr_9rem]">
              <Field label="Code" hint="2 or 3 characters" error={errors.code}>
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    value={adding ? code : row.code}
                    disabled={!adding}
                    maxLength={3}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                  />
                )}
              </Field>
              <Field label="Airline name" error={errors.name}>
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    value={name}
                    maxLength={60}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    onChange={(e) => setName(e.target.value)}
                  />
                )}
              </Field>
              <Field label="Type">
                {({ id }) => (
                  <Select value={kind} onValueChange={(v) => setKind(v as 'indian' | 'foreign')}>
                    <SelectTrigger id={id}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="indian">Indian</SelectItem>
                      <SelectItem value="foreign">Foreign</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              </Field>
            </div>
          )}
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>The airline checks every traveller in itself (no web check-in to do)</span>
            <Switch checked={auto} onCheckedChange={setAuto} aria-label="Automatic check-in" />
          </label>
          {kind === 'indian' && (
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>Flies inside India only</span>
              <Switch
                checked={domesticOnly}
                onCheckedChange={setDomesticOnly}
                aria-label="Domestic only"
              />
            </label>
          )}
          <RuleSection title="Domestic flights" form={domestic} onChange={setDomestic} />
          {!(kind === 'indian' && domesticOnly) && (
            <RuleSection
              title="International flights"
              form={international}
              onChange={setInternational}
            />
          )}
          <Field
            label="Airline web check-in page"
            hint="An https link. Leave empty to use the built-in one."
            error={errors.checkinUrl}
          >
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                type="url"
                value={url}
                maxLength={300}
                placeholder="https://"
                aria-describedby={describedBy}
                aria-invalid={invalid}
                onChange={(e) => setUrl(e.target.value)}
              />
            )}
          </Field>
          <Field label="Note for this airline" error={errors.note}>
            {({ id }) => (
              <Textarea
                id={id}
                rows={2}
                maxLength={240}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="gradient" disabled={busy}>
              {busy && <LoaderCircle className="animate-spin" />}
              {adding ? 'Add airline' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
