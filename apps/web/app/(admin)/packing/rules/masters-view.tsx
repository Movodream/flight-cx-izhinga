'use client';

import { STARTER_BUNDLE } from '@izhinga/packing-engine';
import {
  CircleAlert,
  CircleCheck,
  FileDown,
  LoaderCircle,
  Rocket,
  Save,
  Sparkles,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/page-header';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { apiFetch, ClientApiError } from '@/lib/client';
import type { Draft } from './common';
import { RulesTab } from './rules-tab';
import { FieldsTab, ItemsTab, SettingsTab } from './simple-tabs';
import { VersionsTab } from './versions-tab';

interface DraftResponse {
  content: Draft;
  revision: number;
}

export function MastersView() {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState('');
  const [revision, setRevision] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<'save' | 'check' | 'publish' | 'import' | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [note, setNote] = useState('');
  const [versionsKey, setVersionsKey] = useState(0);

  const apply = useCallback((res: DraftResponse) => {
    setDraft(res.content);
    setSaved(JSON.stringify(res.content));
    setRevision(res.revision);
  }, []);

  const load = useCallback(async () => {
    try {
      apply(await apiFetch<DraftResponse>('/api/v1/admin/packing-masters/draft'));
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof ClientApiError ? e.message : 'Could not load the rules.');
    }
  }, [apply]);
  useEffect(() => void load(), [load]);

  const dirty = useMemo(() => draft !== null && JSON.stringify(draft) !== saved, [draft, saved]);

  async function save(): Promise<boolean> {
    if (!draft) return false;
    setBusy('save');
    try {
      apply(
        await apiFetch<DraftResponse>('/api/v1/admin/packing-masters/draft', {
          method: 'PUT',
          body: JSON.stringify({ content: draft, expectedRevision: revision }),
        }),
      );
      setProblems(null);
      return true;
    } catch (e) {
      toast.error(
        e instanceof ClientApiError
          ? e.code === 'VERSION_CONFLICT'
            ? 'Someone else saved the rules. Reload the page to see their changes.'
            : (Object.values(e.fieldErrors)[0] ?? e.message)
          : 'Could not save.',
      );
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function check() {
    if (dirty && !(await save())) return;
    setBusy('check');
    try {
      const res = await apiFetch<{ valid: boolean; problems: string[] }>(
        '/api/v1/admin/packing-masters/validate',
        { method: 'POST' },
      );
      setProblems(res.problems);
      if (res.valid) toast.success('No problems found. The rules can be published.');
    } catch (e) {
      toast.error(e instanceof ClientApiError ? e.message : 'Could not check the rules.');
    } finally {
      setBusy(null);
    }
  }

  async function publish() {
    if (dirty && !(await save())) return;
    setBusy('publish');
    try {
      const res = await apiFetch<{ version: number }>('/api/v1/admin/packing-masters/publish', {
        method: 'POST',
        body: JSON.stringify({ note }),
      });
      toast.success(`Published version ${res.version}. Customers now get it.`);
      setPublishing(false);
      setNote('');
      setProblems(null);
      setVersionsKey((k) => k + 1);
    } catch (e) {
      if (e instanceof ClientApiError && e.code === 'BUNDLE_INVALID') {
        setProblems(e.problems);
        setPublishing(false);
      } else toast.error(e instanceof ClientApiError ? e.message : 'Could not publish.');
    } finally {
      setBusy(null);
    }
  }

  async function importLegacy() {
    setBusy('import');
    try {
      const res = await apiFetch<{ added: number; skipped: number }>(
        '/api/v1/admin/packing-masters/import-legacy',
        { method: 'POST' },
      );
      toast.success(
        res.added
          ? `Brought in ${res.added} items from the existing packing list.`
          : 'Nothing new to bring in.',
      );
      await load();
    } catch (e) {
      toast.error(e instanceof ClientApiError ? e.message : 'Could not import.');
    } finally {
      setBusy(null);
    }
  }

  if (loadError) {
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <p>{loadError}</p>
      </Alert>
    );
  }
  if (!draft) return <Skeleton className="h-96 w-full" />;
  const set = (next: Draft) => setDraft(next);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Packing rules"
        description="The rules and data behind every packing list. Edit the working copy, check it, then publish a new version. Customers only ever see published versions."
        action={
          <div className="flex flex-wrap items-center gap-2">
            {dirty && (
              <Badge variant="warning" dot>
                Unsaved changes
              </Badge>
            )}
            {draft.rules.length === 0 && (
              <Button
                variant="outline"
                disabled={busy !== null}
                onClick={() => {
                  const content: Draft = { ...STARTER_BUNDLE };
                  delete (content as { version?: number }).version;
                  setDraft(content);
                  toast.success('Starter rules loaded. Review them, then Save.');
                }}
              >
                <Sparkles /> Start from starter rules
              </Button>
            )}
            <Button
              variant="outline"
              onClick={importLegacy}
              disabled={busy !== null || dirty}
              title={dirty ? 'Save first' : undefined}
            >
              {busy === 'import' ? <LoaderCircle className="animate-spin" /> : <FileDown />} Bring
              in existing list
            </Button>
            <Button variant="outline" onClick={save} disabled={busy !== null || !dirty}>
              {busy === 'save' ? <LoaderCircle className="animate-spin" /> : <Save />} Save
            </Button>
            <Button variant="outline" onClick={check} disabled={busy !== null}>
              {busy === 'check' ? <LoaderCircle className="animate-spin" /> : <CircleCheck />} Check
            </Button>
            <Button variant="gradient" onClick={() => setPublishing(true)} disabled={busy !== null}>
              <Rocket /> Publish
            </Button>
          </div>
        }
      />

      {problems && problems.length > 0 && (
        <Alert variant="destructive">
          <CircleAlert />
          <div className="flex flex-col gap-1">
            <p className="font-semibold">Fix these before publishing</p>
            <ul className="list-disc pl-5">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
        </Alert>
      )}
      {problems && problems.length === 0 && (
        <Alert variant="success">
          <CircleCheck />
          <p>No problems found. An empty trip still produces a full universal list.</p>
        </Alert>
      )}

      <Tabs defaultValue="rules">
        <TabsList>
          <TabsTrigger value="rules">Rules ({draft.rules.length})</TabsTrigger>
          <TabsTrigger value="items">Items ({draft.items.length})</TabsTrigger>
          <TabsTrigger value="fields">Details ({draft.fields.length})</TabsTrigger>
          <TabsTrigger value="settings">Questions and sources</TabsTrigger>
          <TabsTrigger value="versions">Versions</TabsTrigger>
        </TabsList>
        <TabsContent value="rules">
          <RulesTab draft={draft} onChange={set} />
        </TabsContent>
        <TabsContent value="items">
          <ItemsTab draft={draft} onChange={set} />
        </TabsContent>
        <TabsContent value="fields">
          <FieldsTab draft={draft} onChange={set} />
        </TabsContent>
        <TabsContent value="settings">
          <SettingsTab draft={draft} onChange={set} />
        </TabsContent>
        <TabsContent value="versions">
          <VersionsTab refreshKey={versionsKey} onChanged={() => setVersionsKey((k) => k + 1)} />
        </TabsContent>
      </Tabs>

      <Dialog open={publishing} onOpenChange={setPublishing}>
        <DialogContent>
          <DialogTitle>Publish these rules?</DialogTitle>
          <DialogDescription>
            This creates a new version that customers get straight away. Older versions are kept,
            and you can publish one again to roll back.
            {dirty && ' Your unsaved changes will be saved first.'}
          </DialogDescription>
          <Input
            aria-label="What changed"
            placeholder="What changed? (optional)"
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setPublishing(false)}>
              Cancel
            </Button>
            <Button variant="gradient" onClick={publish} disabled={busy === 'publish'}>
              {busy === 'publish' && <LoaderCircle className="animate-spin" />} Publish
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
