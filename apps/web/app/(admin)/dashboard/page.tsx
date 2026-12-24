import {
  ArrowRight,
  CircleCheck,
  CircleDashed,
  Armchair,
  Coffee,
  Database,
  HardDrive,
  Landmark,
  Store,
  Luggage,
  Plus,
  Server,
  type LucideIcon,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { PlaceKind } from '@izhinga/contracts';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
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
import { actionLabel, formatDateTime, KIND_LABEL_PLURAL } from '@/lib/labels';
import { getOverview } from '@/lib/overview';

export const metadata: Metadata = { title: 'Dashboard' };
export const dynamic = 'force-dynamic';

const KINDS: PlaceKind[] = ['cafe', 'shop', 'poi', 'lounge'];
const KIND_ICON: Record<PlaceKind, LucideIcon> = {
  hotel: Store,
  cafe: Coffee,
  shop: Store,
  poi: Landmark,
  lounge: Armchair,
};

function ServiceRow({
  icon: Icon,
  name,
  detail,
  ok,
}: {
  icon: LucideIcon;
  name: string;
  detail: string;
  ok: boolean;
}) {
  return (
    <li className="flex items-center gap-3 py-3.5">
      <span
        className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${ok ? 'bg-success/10 text-success-foreground' : 'bg-muted text-muted-foreground'}`}
      >
        <Icon className="size-5" strokeWidth={1.75} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{name}</span>
        <span className="block text-xs leading-snug text-muted-foreground">{detail}</span>
      </span>
      <Badge variant={ok ? 'success' : 'muted'} dot>
        {ok ? 'Connected' : 'Not set up'}
      </Badge>
    </li>
  );
}

export default async function DashboardPage() {
  const overview = await getOverview();
  const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
  const placeTotal = KINDS.reduce((n, k) => n + sum(overview.places[k]), 0);
  const total = placeTotal + overview.packing.active + overview.packing.archived;
  const drafts = KINDS.reduce((n, k) => n + overview.places[k].draft, 0);
  const published = KINDS.reduce((n, k) => n + overview.places[k].published, 0);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Dashboard"
        description="What your team has added, how the console is set up, and what changed recently."
        action={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/packing">
                <Luggage /> Packing lists
              </Link>
            </Button>
            <Button asChild variant="gradient">
              <Link href="/places">
                <Plus /> Add a place
              </Link>
            </Button>
          </div>
        }
      />

      {total === 0 ? (
        <Card>
          <EmptyState
            icon={Store}
            title="Nothing has been added yet"
            action={
              <Button asChild variant="gradient">
                <Link href="/places">Add the first place</Link>
              </Button>
            }
          >
            Start with the cafés, shops, places and lounges your team has checked. Travellers only
            see entries marked as published.
          </EmptyState>
        </Card>
      ) : (
        <>
          <section
            aria-label="Summary"
            className="bg-brand-premium relative overflow-hidden rounded-2xl p-4 text-white shadow-xl shadow-primary/20 sm:p-5"
          >
            <div
              aria-hidden
              className="absolute -right-16 -top-20 size-72 rounded-full bg-accent/25 blur-3xl"
            />
            <div className="relative grid gap-4 sm:grid-cols-3">
              <div className="sm:col-span-1">
                <p className="text-sm font-semibold text-white/70">Live for travellers</p>
                <p className="mt-1 text-5xl font-extrabold tracking-tight">{published}</p>
                <p className="mt-1 text-sm text-white/70">published places</p>
              </div>
              <div className="grid grid-cols-2 gap-4 sm:col-span-2 sm:grid-cols-3">
                {[
                  { label: 'Waiting for review', value: drafts },
                  { label: 'Packing items', value: overview.packing.active },
                  { label: 'Total entries', value: total },
                ].map((s) => (
                  <div key={s.label} className="rounded-xl bg-white/10 p-4 ring-1 ring-white/15">
                    <p className="text-2xl font-extrabold">{s.value}</p>
                    <p className="text-xs text-white/70">{s.label}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section
            aria-label="Content by type"
            className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            {KINDS.map((k) => {
              const Icon = KIND_ICON[k];
              const counts = overview.places[k];
              return (
                <Link
                  key={k}
                  href={`/places?kind=${k}`}
                  className="group rounded-2xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
                >
                  <Card className="h-full transition-all group-hover:-translate-y-0.5 group-hover:border-primary-light/40 group-hover:shadow-lg group-hover:shadow-primary/10">
                    <CardContent className="flex flex-col gap-4">
                      <div className="flex items-center justify-between">
                        <span className="flex size-11 items-center justify-center rounded-xl bg-secondary text-primary">
                          <Icon className="size-5" strokeWidth={1.75} />
                        </span>
                        <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                      </div>
                      <div>
                        <p className="text-3xl font-extrabold tracking-tight">{counts.published}</p>
                        <p className="text-sm font-semibold">{KIND_LABEL_PLURAL[k]} published</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {counts.draft} draft · {counts.archived} archived
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              );
            })}
            <Link
              href="/packing"
              className="group rounded-2xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
            >
              <Card className="h-full transition-all group-hover:-translate-y-0.5 group-hover:border-primary-light/40 group-hover:shadow-lg group-hover:shadow-primary/10 sm:col-span-2 xl:col-span-1">
                <CardContent className="flex flex-col gap-4">
                  <div className="flex items-center justify-between">
                    <span className="flex size-11 items-center justify-center rounded-xl bg-secondary text-primary">
                      <Luggage className="size-5" strokeWidth={1.75} />
                    </span>
                    <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                  </div>
                  <div>
                    <p className="text-3xl font-extrabold tracking-tight">
                      {overview.packing.active}
                    </p>
                    <p className="text-sm font-semibold">Packing items active</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {overview.packing.archived} archived
                    </p>
                  </div>
                </CardContent>
              </Card>
            </Link>
          </section>
        </>
      )}

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Recent activity</CardTitle>
            <CardDescription>The latest sign-ins and content changes.</CardDescription>
            <CardAction className="-mt-10">
              <Button asChild variant="ghost" size="sm">
                <Link href="/logs">
                  See all <ArrowRight />
                </Link>
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            {overview.recent.length === 0 ? (
              <p className="py-6 text-sm text-muted-foreground">No activity yet.</p>
            ) : (
              <ol className="relative ml-2 flex flex-col gap-5 border-l border-border pl-6">
                {overview.recent.map((e) => (
                  <li key={e.id} className="relative">
                    <span
                      aria-hidden
                      className={`absolute -left-[31px] top-1.5 size-2.5 rounded-full ring-4 ring-card ${e.outcome === 'failure' ? 'bg-destructive' : 'bg-primary-light'}`}
                    />
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                      <p className="text-sm">
                        <span className="font-semibold">{actionLabel(e.action)}</span>
                        <span className="text-muted-foreground">
                          {' '}
                          by {e.actor ?? 'unknown user'}
                        </span>
                        {e.outcome === 'failure' && (
                          <Badge variant="destructive" className="ml-2">
                            Failed
                          </Badge>
                        )}
                      </p>
                      <time dateTime={e.at} className="text-xs text-muted-foreground">
                        {formatDateTime(e.at)}
                      </time>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Setup</CardTitle>
            <CardDescription>What the console is connected to.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border">
              <ServiceRow
                icon={Database}
                name="Database"
                detail="Where all content and sign-ins are stored."
                ok
              />
              <ServiceRow
                icon={Server}
                name="Redis"
                detail={
                  overview.services.redis === 'configured'
                    ? 'Sign-in limits are shared across servers.'
                    : 'Sign-in limits only apply per server until it is connected.'
                }
                ok={overview.services.redis === 'configured'}
              />
              <ServiceRow
                icon={HardDrive}
                name="File storage (S3)"
                detail={
                  overview.services.storage === 'configured'
                    ? 'Private bucket ready for boarding passes.'
                    : 'Boarding passes cannot be saved until it is connected.'
                }
                ok={overview.services.storage === 'configured'}
              />
            </ul>
            <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
              {overview.services.redis === 'configured' &&
              overview.services.storage === 'configured' ? (
                <>
                  <CircleCheck className="size-4 text-success" /> Everything is connected.
                </>
              ) : (
                <>
                  <CircleDashed className="size-4" /> Unconnected services are skipped, not failed.
                </>
              )}
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
