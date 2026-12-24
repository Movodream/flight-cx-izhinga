import Link from 'next/link';
import { cn } from '@/lib/utils';

const ITEMS = [
  { id: 'checkins', href: '/checkins', label: 'Check-ins' },
  { id: 'timing', href: '/checkins/timing', label: 'Check-in timing' },
] as const;

/**
 * Switches between the customers to check in and the airline check-in times. It sits in the same
 * place on both pages (the right of the search row), so it is always one click away.
 */
export function CheckinSwitch({ active }: { active: 'checkins' | 'timing' }) {
  return (
    <nav
      aria-label="Web check-in sections"
      className="inline-flex h-11 w-fit max-w-full items-center gap-1 rounded-xl bg-secondary p-1"
    >
      {ITEMS.map((i) => (
        <Link
          key={i.id}
          href={i.href}
          aria-current={i.id === active ? 'page' : undefined}
          className={cn(
            'inline-flex h-9 items-center justify-center whitespace-nowrap rounded-lg px-3.5 text-sm font-semibold outline-none transition-all focus-visible:ring-[3px] focus-visible:ring-ring/40',
            i.id === active
              ? 'bg-card text-primary shadow-sm'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
