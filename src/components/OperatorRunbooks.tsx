import { useEffect, useId, useState, type FormEvent } from 'react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { changeRunbook, maxRunbooks, parseRunbookDraft, readRunbooks, runbookTemplates, type Runbook } from '@/lib/operator-runbooks';

type Edit = { previous?: Runbook; title: string; lines: string };

export function OperatorRunbooks({ storageKey }: { storageKey: string | null }) {
  const prefix = useId();
  const [rows, setRows] = useState(() => readRunbooks(storageKey));
  const [openId, setOpenId] = useState('');
  const [edit, setEdit] = useState<Edit>();
  const [remove, setRemove] = useState<Runbook>();
  const [error, setError] = useState('');
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) setRows(readRunbooks(storageKey));
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [storageKey]);

  function apply(change: Parameters<typeof changeRunbook>[1], message?: string) {
    const result = changeRunbook(storageKey, change);
    if (typeof result === 'string') { setError(result); setRows(readRunbooks(storageKey)); return null; }
    setRows(result.rows);
    setError('');
    if (message) setAnnouncement(message);
    return result;
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (!edit) return;
    const draft = parseRunbookDraft(edit.title, edit.lines);
    if (typeof draft === 'string') { setError(draft); return; }
    const result = apply(edit.previous ? { action: 'edit', previous: edit.previous, draft } : { action: 'add', draft }, 'Runbook saved.');
    if (result) {
      setOpenId(result.id);
      setEdit(undefined);
    }
  }

  function startEdit(next: Edit) {
    setError('');
    setEdit(next);
  }

  const canAdd = !!rows && rows.length < maxRunbooks;
  return <section aria-labelledby={prefix + '-title'} className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 id={prefix + '-title'} className="font-semibold">Runbooks</h2>
        <p className="text-pretty text-sm text-muted-foreground">Reusable checklists saved in this browser.</p>
      </div>
      {canAdd && !edit && <Button size="sm" onClick={() => startEdit({ title: '', lines: '' })}>New runbook</Button>}
    </header>
    {!rows && <p className="text-sm text-muted-foreground">Runbooks are unavailable in this browser.</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <p role="status" className="sr-only">{announcement}</p>
    {edit && <form onSubmit={save} className="space-y-3 rounded-lg border bg-card p-4">
      <div className="space-y-1.5">
        <Label htmlFor={prefix + '-name'}>Runbook name</Label>
        <Input id={prefix + '-name'} value={edit.title} maxLength={64} onChange={event => setEdit({ ...edit, title: event.target.value })} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={prefix + '-steps'}>Steps (one per line)</Label>
        <Textarea id={prefix + '-steps'} rows={5} value={edit.lines} maxLength={2500} onChange={event => setEdit({ ...edit, lines: event.target.value })} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="submit">Save runbook</Button>
        <Button size="sm" type="button" variant="ghost" onClick={() => { setEdit(undefined); setError(''); }}>Cancel</Button>
      </div>
    </form>}
    {rows?.length ? <ul className="divide-y rounded-lg border bg-card">
      {rows.map((row, index) => {
        const open = row.id === openId;
        const complete = row.done.length === row.steps.length;
        const region = prefix + '-runbook-' + index;
        return <li key={row.id} className="space-y-3 p-3 sm:p-4">
          <button type="button" className="flex w-full items-center justify-between gap-3 rounded-sm text-left text-sm font-medium focus-visible:outline focus-visible:outline-ring"
            aria-label={row.title + ' ' + row.done.length + '/' + row.steps.length + ' done'} aria-expanded={open} aria-controls={region} onClick={() => setOpenId(open ? '' : row.id)}>
            <span className="min-w-0 break-words">{row.title}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">{row.done.length}/{row.steps.length} done</span>
          </button>
          <div id={region} hidden={!open} className="space-y-3">
            <fieldset disabled={!!edit} className="space-y-2">
              <legend className="sr-only">{row.title} steps</legend>
              {row.steps.map((step, i) => <label key={step} className="flex min-w-0 items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={row.done.includes(step)}
                  onChange={event => apply({ action: 'check', previous: row, step, checked: event.target.checked }, 'Step ' + (i + 1) + (event.target.checked ? ' finished.' : ' reopened.'))} />
                <span className="min-w-0 break-words">{step}</span>
              </label>)}
            </fieldset>
            <div className="flex flex-wrap gap-2">
              {complete && <Button size="sm" variant="outline" disabled={!!edit} onClick={() => apply({ action: 'restart', previous: row }, 'Runbook restarted.')}>Run again</Button>}
              <Button size="sm" variant="ghost" disabled={!!edit} onClick={() => startEdit({ previous: row, title: row.title, lines: row.steps.join('\n') })}>Edit</Button>
              <Button size="sm" variant="ghost" disabled={!!edit} onClick={() => setRemove(row)}>Remove</Button>
            </div>
          </div>
        </li>;
      })}
    </ul> : rows && !edit && <p className="text-sm text-muted-foreground">Start with a template or make your own.</p>}
    {canAdd && !edit && <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted-foreground">Templates</span>
      {runbookTemplates.map(template => <Button key={template.title} size="sm" variant="outline"
        onClick={() => startEdit({ title: template.title, lines: template.steps.join('\n') })}>{template.title}</Button>)}
    </div>}
    <AlertDialog open={!!remove} onOpenChange={open => { if (!open) setRemove(undefined); }}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>Remove runbook?</AlertDialogTitle>
          <AlertDialogDescription>This removes {remove?.title} and its progress from this browser.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Keep runbook</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => { if (remove) apply({ action: 'remove', previous: remove }, 'Runbook removed.'); }}>Remove runbook</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>;
}
