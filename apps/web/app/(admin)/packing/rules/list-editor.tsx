'use client';

import { Inbox, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { EmptyState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export interface Column<T> {
  head: string;
  cell: (row: T) => ReactNode;
}

/** A table with an add/edit sheet. Changes go to the parent; nothing is saved here. */
export function ListEditor<T>({
  title,
  hint,
  rows,
  columns,
  keyOf,
  blank,
  form,
  isValid,
  onChange,
  addLabel,
  emptyText,
}: {
  title: string;
  hint: string;
  rows: T[];
  columns: Column<T>[];
  keyOf: (row: T) => string;
  blank: () => T;
  form: (value: T, set: (patch: Partial<T>) => void, isNew: boolean) => ReactNode;
  isValid: (value: T, all: T[], isNew: boolean) => string | null;
  onChange: (rows: T[]) => void;
  addLabel: string;
  emptyText: string;
}) {
  const [editing, setEditing] = useState<{ row: T; isNew: boolean } | null>(null);
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  const open = (row: T, isNew: boolean) => {
    setEditing({ row, isNew });
    setValue(structuredClone(row));
    setError(null);
    setConfirm(false);
  };
  const close = () => setEditing(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!editing || !value) return;
    const problem = isValid(value, rows, editing.isNew);
    if (problem) return setError(problem);
    onChange(
      editing.isNew
        ? [...rows, value]
        : rows.map((r) => (keyOf(r) === keyOf(editing.row) ? value : r)),
    );
    close();
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{hint}</p>
        <Button variant="gradient" onClick={() => open(blank(), true)}>
          <Plus /> {addLabel}
        </Button>
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={Inbox} title={emptyText}>
          Add the first one to get started.
        </EmptyState>
      ) : (
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                {columns.map((c) => (
                  <TableHead key={c.head}>{c.head}</TableHead>
                ))}
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={keyOf(row)}>
                  {columns.map((c) => (
                    <TableCell key={c.head} className="whitespace-normal">
                      {c.cell(row)}
                    </TableCell>
                  ))}
                  <TableCell>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Edit ${keyOf(row)}`}
                      onClick={() => open(row, false)}
                    >
                      <Pencil />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      {editing && value && (
        <Sheet open onOpenChange={(o) => !o && close()}>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>{editing.isNew ? addLabel : `Edit ${title.toLowerCase()}`}</SheetTitle>
              <SheetDescription>
                Changes stay in the working copy until you save and publish.
              </SheetDescription>
            </SheetHeader>
            <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
              <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
                {error && (
                  <p role="alert" className="text-sm font-semibold text-destructive">
                    {error}
                  </p>
                )}
                {form(value, (patch) => setValue({ ...value, ...patch }), editing.isNew)}
              </div>
              <SheetFooter>
                {!editing.isNew && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="mr-auto text-destructive"
                    onClick={() => {
                      if (!confirm) return setConfirm(true);
                      onChange(rows.filter((r) => keyOf(r) !== keyOf(editing.row)));
                      close();
                    }}
                  >
                    <Trash2 /> {confirm ? 'Click again to delete' : 'Delete'}
                  </Button>
                )}
                <Button type="button" variant="outline" onClick={close}>
                  Cancel
                </Button>
                <Button type="submit" variant="gradient">
                  {editing.isNew ? addLabel : 'Apply changes'}
                </Button>
              </SheetFooter>
            </form>
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}
