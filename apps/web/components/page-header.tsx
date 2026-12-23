import type { ReactNode } from 'react';

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex max-w-2xl flex-col gap-0.5">
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-2xl">
          {title}
        </h1>
        <p className="text-sm leading-snug text-muted-foreground">{description}</p>
      </div>
      {action}
    </header>
  );
}
