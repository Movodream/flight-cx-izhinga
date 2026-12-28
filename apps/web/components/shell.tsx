'use client';

import {
  ChevronDown,
  Compass,
  History,
  LayoutDashboard,
  Globe2,
  Luggage,
  LogOut,
  MapPinned,
  Menu,
  PlaneTakeoff,
  Ticket,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { BrandMark } from '@/components/brand-mark';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

const ITEMS: Array<{ href: string; label: string; icon: LucideIcon; title: string }> = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, title: 'Dashboard' },
  { href: '/checkins', label: 'Web check-in', icon: PlaneTakeoff, title: 'Web check-in' },
  { href: '/boarding-passes', label: 'Boarding passes', icon: Ticket, title: 'Boarding passes' },
  { href: '/places', label: 'Cafés, shops and places', icon: MapPinned, title: 'Places' },
  {
    href: '/destinations',
    label: 'Popular destinations',
    icon: Compass,
    title: 'Popular destinations',
  },
  { href: '/packing', label: 'Packing', icon: Luggage, title: 'Packing' },
  {
    href: '/geography',
    label: 'Places and climate data',
    icon: Globe2,
    title: 'Places and climate data',
  },
  { href: '/logs', label: 'Activity log', icon: History, title: 'Activity log' },
];

/** The most specific nav item for a path, so a nested address does not also light up its parent. */
function activeItem(pathname: string) {
  return ITEMS.filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`)).sort(
    (a, b) => b.href.length - a.href.length,
  )[0];
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <div className="flex h-full flex-col bg-brand-premium text-white">
      <div className="flex items-center gap-3 px-4 py-4">
        <BrandMark />
        <div className="leading-tight">
          <p className="text-base font-extrabold tracking-tight">iZhinga Flight CX</p>
          <p className="text-xs text-white/60">Operations console</p>
        </div>
      </div>
      <nav aria-label="Main" className="flex flex-1 flex-col gap-1 px-3 py-2">
        {ITEMS.map(({ href, label, icon: Icon }) => {
          const current = activeItem(pathname)?.href === href;
          return (
            <Link
              key={href}
              href={href}
              onClick={onNavigate}
              aria-current={current ? 'page' : undefined}
              className={cn(
                'group relative flex items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-white/70',
                current
                  ? 'bg-white/15 text-white shadow-inner shadow-white/5'
                  : 'text-white/70 hover:bg-white/10 hover:text-white',
              )}
            >
              {current && (
                <span
                  aria-hidden
                  className="absolute -left-3 top-1/2 h-6 w-1.5 -translate-y-1/2 rounded-r-full bg-accent"
                />
              )}
              <Icon className="size-[18px] shrink-0" strokeWidth={current ? 2.25 : 1.75} />
              {label}
            </Link>
          );
        })}
      </nav>
      <p className="px-4 py-3 text-xs text-white/45">Authorised staff only</p>
    </div>
  );
}

export function Shell({
  email,
  fixtureMode,
  children,
}: {
  email: string;
  fixtureMode: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const title = activeItem(pathname)?.title;
  const initials = email.slice(0, 2).toUpperCase();

  async function logout() {
    await fetch('/api/v1/admin/auth/logout', { method: 'POST' });
    router.replace('/login');
    router.refresh();
  }

  return (
    <div className="min-h-screen lg:pl-60">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 lg:block">
        <SidebarContent />
      </aside>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="max-w-60 border-0 p-0 [&>button]:text-white">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <SheetDescription className="sr-only">Main navigation</SheetDescription>
          <SidebarContent onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>

      <header className="sticky top-0 z-20 flex h-12 items-center gap-3 border-b border-border bg-background/80 px-3 backdrop-blur-md sm:px-5">
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
        >
          <Menu />
        </Button>
        <p className="text-sm font-semibold text-muted-foreground lg:hidden">{title}</p>
        <div className="ml-auto flex min-w-0 items-center gap-2 sm:gap-3">
          {fixtureMode && (
            <Badge variant="warning" dot>
              <span className="sm:hidden">Sample</span>
              <span className="hidden sm:inline">Sample data mode</span>
            </Badge>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex cursor-pointer items-center gap-2.5 rounded-full border border-border bg-card py-1 pl-1 pr-3 outline-none transition hover:border-primary-light/50 focus-visible:ring-[3px] focus-visible:ring-ring/40"
              >
                <Avatar className="size-8">
                  <AvatarFallback>{initials}</AvatarFallback>
                </Avatar>
                <span className="hidden max-w-44 truncate text-sm font-semibold sm:block">
                  {email}
                </span>
                <ChevronDown className="size-4 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>
                <span className="block text-xs font-normal text-muted-foreground">
                  Signed in as
                </span>
                <span className="block truncate font-semibold">{email}</span>
                <span className="mt-1 block text-xs font-normal text-muted-foreground">Admin</span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={logout}>
                <LogOut /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <main className="animate-page-in mx-auto w-full max-w-7xl px-3 py-4 sm:px-5">{children}</main>
    </div>
  );
}
