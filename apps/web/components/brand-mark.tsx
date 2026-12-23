import { Plane } from 'lucide-react';
import { cn } from '@/lib/utils';

export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'relative flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-accent shadow-lg shadow-black/20 ring-1 ring-white/20',
        className,
      )}
    >
      <Plane className="size-5 -rotate-45 text-white" strokeWidth={2.25} />
    </span>
  );
}
