'use client';

import {
  Accessibility,
  Baby,
  CircleAlert,
  Globe,
  Luggage,
  LoaderCircle,
  Pencil,
  Plus,
  User,
  Users,
  type LucideIcon,
} from 'lucide-react';
import {
  PACKING_PROFILES,
  PACKING_ROUTES,
  type Page,
  type PackingItemDto,
  type PackingProfile,
  type PackingRoute,
} from '@izhinga/contracts';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/empty-state';
import { Field } from '@/components/field';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { apiFetch, ClientApiError } from '@/lib/client';
import { PROFILE_LABEL, ROUTE_LABEL } from '@/lib/labels';

type Editing = { item: PackingItemDto | null; profile: PackingProfile };

const PROFILE_ICON: Record<PackingProfile, LucideIcon> = {
  shared: Users,
  adult: User,
  child: Baby,
  senior: Accessibility,
  international: Globe,
};

export function PackingView() {
  const [items, setItems] = useState<PackingItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const page = await apiFetch<Page<PackingItemDto>>('/api/v1/admin/packing-items?limit=200');
      setItems(page.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load packing items.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const closeDrawer = useCallback(() => setEditing(null), []);

  async function toggleActive(item: PackingItemDto, active: boolean) {
    setToggling(item.id);
    try {
      await apiFetch(`/api/v1/admin/packing-items/${item.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          label: item.label,
          profile: item.profile,
          route: item.route,
          note: item.note ?? '',
          active,
          expectedVersion: item.version,
        }),
      });
      toast.success(active ? `${item.label} is active again` : `${item.label} archived`);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not update the item.');
    } finally {
      setToggling(null);
    }
  }

  const activeCount = items.filter((i) => i.active).length;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Packing lists"
        description="The items suggested to travellers, grouped by who is travelling. Archive an item to stop suggesting it."
        action={
          <Button variant="gradient" onClick={() => setEditing({ item: null, profile: 'shared' })}>
            <Plus /> Add an item
          </Button>
        }
      />

      {error && (
        <Alert variant="destructive">
          <CircleAlert />
          <span className="flex-1">{error}</span>
          <Button size="sm" variant="outline" onClick={load}>
            Try again
          </Button>
        </Alert>
      )}

      {loading && items.length === 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-56 rounded-2xl" />
          <Skeleton className="h-56 rounded-2xl" />
        </div>
      )}

      {!loading && !error && items.length === 0 && (
        <Card>
          <EmptyState
            icon={Luggage}
            title="No packing items yet"
            action={
              <Button
                variant="gradient"
                onClick={() => setEditing({ item: null, profile: 'shared' })}
              >
                <Plus /> Add the first item
              </Button>
            }
          >
            Start with what everyone needs, like tickets and chargers, then add items for children,
            seniors and international trips.
          </EmptyState>
        </Card>
      )}

      {items.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {activeCount} active of {items.length} items
        </p>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {PACKING_PROFILES.map((profile) => {
          const group = items.filter((i) => i.profile === profile);
          if (group.length === 0) return null;
          const Icon = PROFILE_ICON[profile];
          return (
            <Card key={profile} aria-labelledby={`g-${profile}`}>
              <CardHeader className="flex-row items-center gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                  <Icon className="size-5" strokeWidth={1.75} />
                </span>
                <div className="min-w-0">
                  <CardTitle id={`g-${profile}`}>{PROFILE_LABEL[profile]}</CardTitle>
                  <CardDescription>
                    {group.length} {group.length === 1 ? 'item' : 'items'}
                  </CardDescription>
                </div>
                <CardAction>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditing({ item: null, profile })}
                  >
                    <Plus /> Add
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent className="pt-3">
                <ul className="divide-y divide-border">
                  {group.map((i) => (
                    <li key={i.id} className="flex items-center gap-3 py-3">
                      <Switch
                        checked={i.active}
                        disabled={toggling === i.id}
                        onCheckedChange={(v) => toggleActive(i, v)}
                        aria-label={`${i.label} is ${i.active ? 'active' : 'archived'}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span
                          className={`block truncate text-sm font-semibold ${i.active ? '' : 'text-muted-foreground line-through'}`}
                        >
                          {i.label}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {ROUTE_LABEL[i.route]}
                          {i.note ? ` · ${i.note}` : ''}
                        </span>
                      </span>
                      {!i.active && <Badge variant="muted">Archived</Badge>}
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setEditing({ item: i, profile: i.profile })}
                        aria-label={`Edit ${i.label}`}
                      >
                        <Pencil />
                      </Button>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {editing && (
        <ItemDrawer
          item={editing.item}
          defaultProfile={editing.profile}
          onClose={closeDrawer}
          onSaved={(label, isNew) => {
            setEditing(null);
            toast.success(isNew ? `Added ${label}` : `Saved changes to ${label}`);
            void load();
          }}
        />
      )}
    </div>
  );
}

function ItemDrawer({
  item,
  defaultProfile,
  onClose,
  onSaved,
}: {
  item: PackingItemDto | null;
  defaultProfile: PackingProfile;
  onClose: () => void;
  onSaved: (label: string, isNew: boolean) => void;
}) {
  const [label, setLabel] = useState(item?.label ?? '');
  const [profile, setProfile] = useState<PackingProfile>(item?.profile ?? defaultProfile);
  const [route, setRoute] = useState<PackingRoute>(item?.route ?? 'any');
  const [note, setNote] = useState(item?.note ?? '');
  const [active, setActive] = useState(item?.active ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    const payload = { label: label.trim(), profile, route, note: note.trim(), active };
    try {
      if (item) {
        await apiFetch(`/api/v1/admin/packing-items/${item.id}`, {
          method: 'PUT',
          body: JSON.stringify({ ...payload, expectedVersion: item.version }),
        });
      } else {
        await apiFetch('/api/v1/admin/packing-items', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      onSaved(payload.label, !item);
    } catch (err) {
      if (err instanceof ClientApiError) {
        setErrors(err.fieldErrors);
        setFormError(err.message);
      } else setFormError('Could not save. Try again.');
      setBusy(false);
    }
  }

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{item ? `Edit ${item.label}` : 'Add a packing item'}</SheetTitle>
          <SheetDescription>Travellers see active items that match their trip.</SheetDescription>
        </SheetHeader>
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
            {formError && (
              <Alert variant="destructive">
                <CircleAlert />
                <span>{formError}</span>
              </Alert>
            )}
            <Field label="Item" error={errors.label}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                  required
                  maxLength={120}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
              )}
            </Field>
            <Field label="Suggested for" error={errors.profile}>
              {({ id }) => (
                <Select value={profile} onValueChange={(v) => setProfile(v as PackingProfile)}>
                  <SelectTrigger id={id}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PACKING_PROFILES.map((p) => (
                      <SelectItem key={p} value={p}>
                        {PROFILE_LABEL[p]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label="Applies to" error={errors.route}>
              {({ id }) => (
                <Select value={route} onValueChange={(v) => setRoute(v as PackingRoute)}>
                  <SelectTrigger id={id}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PACKING_ROUTES.map((r) => (
                      <SelectItem key={r} value={r}>
                        {ROUTE_LABEL[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label="Note" hint="Optional, shown with the item" error={errors.note}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                  maxLength={200}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              )}
            </Field>
            <Field label="Status">
              {({ id }) => (
                <Select
                  value={active ? 'active' : 'archived'}
                  onValueChange={(v) => setActive(v === 'active')}
                >
                  <SelectTrigger id={id}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="archived">Archived</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </Field>
          </div>
          <SheetFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="gradient" disabled={busy}>
              {busy && <LoaderCircle className="animate-spin" />}
              {busy ? 'Saving…' : item ? 'Save changes' : 'Add item'}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
