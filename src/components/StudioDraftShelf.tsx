import { useId, useRef, useState } from 'react';
import type { EmbedMessageDraft, EmbedMessageMode, TemplateSampleVariables } from '../../shared/types';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { makeStudioShelfDraft, maxStudioShelfDrafts, maxStudioShelfName, readStudioShelf, sameStudioShelfName, studioShelfHasContent, studioShelfName, writeStudioShelf, type StudioShelfDraft } from '@/lib/studio-draft-shelf';

type Review = { kind: 'open' | 'update' | 'delete'; row: StudioShelfDraft };

export function StudioDraftShelf({ storageKey, payload, mode, sampleVars, replacingEdits, blocked, mediaIds, onOpen, onSave, onDelete }: {
  storageKey: string;
  payload: EmbedMessageDraft;
  mode: EmbedMessageMode;
  sampleVars: TemplateSampleVariables;
  replacingEdits: boolean;
  blocked: boolean;
  mediaIds: ReadonlySet<string>;
  onOpen: (value: StudioShelfDraft) => void;
  onSave: (value: StudioShelfDraft) => void;
  onDelete: (id: string) => void;
}) {
  const id = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const reviewTrigger = useRef<HTMLElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [rows, setRows] = useState<StudioShelfDraft[]>([]);
  const [name, setName] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [review, setReview] = useState<Review | null>(null);
  const hasContent = studioShelfHasContent(payload);
  const storage = {
    getItem: (key: string) => window.localStorage.getItem(key),
    setItem: (key: string, value: string) => window.localStorage.setItem(key, value),
  };

  function fresh() { return readStudioShelf(storage, storageKey); }
  function write(next: StudioShelfDraft[]) {
    writeStudioShelf(storage, storageKey, next);
    setRows(next);
  }

  function reportError(problem: unknown) {
    const detail = problem instanceof Error && !(problem instanceof DOMException) ? problem.message : '';
    setError(detail || 'Could not save drafts in this browser.');
  }

  function save(title: string, replacement?: StudioShelfDraft) {
    const row = makeStudioShelfDraft({
      id: replacement?.id ?? crypto.randomUUID(), name: title, savedAt: new Date().toISOString(), mode, payload, sampleVars,
    });
    const current = fresh();
    if (replacement && !current.some(item => item.id === replacement.id && JSON.stringify(item) === JSON.stringify(replacement))) {
      setRows(current);
      throw new Error('This draft changed in another tab. Review the latest version.');
    }
    if (!replacement && current.some(item => sameStudioShelfName(item.name, title))) {
      setRows(current);
      throw new Error('That name is already in use. Choose another name or update the saved draft.');
    }
    write([row, ...current.filter(item => item.id !== row.id)]);
    setName('');
    onSave(row);
    setNotice(replacement ? 'Draft updated.' : 'Draft saved.');
  }

  function run(action: Review) {
    setError('');
    setNotice('');
    if (blocked) return;
    try {
      if (action.kind === 'update') { save(action.row.name, action.row); return; }
      const current = fresh();
      if (!current.some(item => item.id === action.row.id && JSON.stringify(item) === JSON.stringify(action.row))) {
        setRows(current);
        throw new Error('This draft changed in another tab. Review the latest version.');
      }
      if (action.kind === 'delete') {
        write(current.filter(item => item.id !== action.row.id));
        onDelete(action.row.id);
        setNotice('Saved draft deleted.');
      } else {
        onOpen(action.row);
        setNotice('Draft opened. Choose a channel when ready to send.');
      }
    } catch (problem) { reportError(problem); }
  }

  return <div className="space-y-3">
    <Button type="button" variant="outline" size="sm" ref={toggle} aria-expanded={expanded} aria-controls={id}
      onClick={() => {
        if (!expanded) {
          setNotice('');
          setError('');
          try { setRows(fresh()); }
          catch { setRows([]); setError('Saved drafts are unavailable in this browser.'); }
        }
        setExpanded(!expanded);
      }}>Draft shelf</Button>
    <div hidden={!expanded} id={id} className="space-y-3 rounded-md border border-border p-3">
      <p className="text-sm text-muted-foreground">Saved in this browser for this server. Channels and send settings aren’t saved.</p>
      <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
        event.preventDefault();
        const title = studioShelfName(name);
        setError('');
        setNotice('');
        if (!title || !hasContent || blocked) return;
        try { save(title); } catch (problem) { reportError(problem); }
      }}>
        <div className="min-w-0 flex-1 space-y-1.5">
          <Label htmlFor={id + '-name'}>Draft name</Label>
          <Input id={id + '-name'} value={name} onChange={event => setName(event.target.value)} maxLength={maxStudioShelfName} />
        </div>
        <Button type="submit" size="sm" disabled={blocked || !hasContent || !studioShelfName(name) || rows.length >= maxStudioShelfDrafts}>Save new draft</Button>
      </form>
      {!hasContent && <p className="text-xs text-muted-foreground">Add message content to save a draft.</p>}
      {rows.length >= maxStudioShelfDrafts && <p className="text-xs text-muted-foreground">Draft shelf full. Update or delete a saved draft.</p>}
      {notice && <p role="status" className="text-sm">{notice}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {rows.length > 0 && <ul aria-label="Saved Compose drafts" className="divide-y divide-border border-t border-border">
        {rows.map(row => {
          const missing = row.payload.attachments.filter(attachment => !mediaIds.has(attachment.mediaAssetId)).length;
          return <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <p className="break-words text-sm font-medium">{row.name}</p>
              <p className="text-xs text-muted-foreground">{row.mode === 'classic' ? 'Classic' : 'Components V2'}{missing > 0 && ' · Missing attachments'}</p>
            </div>
            <div className="flex flex-wrap gap-1">
              <Button type="button" size="sm" variant="outline" aria-label={'Open ' + row.name} disabled={blocked}
                onClick={event => {
                  const action = { kind: 'open', row } as const;
                  if (replacingEdits) {
                    reviewTrigger.current = event.currentTarget;
                    setReview(action);
                  } else run(action);
                }}>Open</Button>
              <Button type="button" size="sm" variant="ghost" aria-label={'Update ' + row.name} disabled={blocked || !hasContent}
                onClick={event => { reviewTrigger.current = event.currentTarget; setReview({ kind: 'update', row }); }}>Update</Button>
              <Button type="button" size="sm" variant="ghost" aria-label={'Delete ' + row.name} disabled={blocked}
                onClick={event => { reviewTrigger.current = event.currentTarget; setReview({ kind: 'delete', row }); }}>Delete</Button>
            </div>
          </li>;
        })}
      </ul>}
      {rows.length === 0 && <p className="text-sm text-muted-foreground">No saved drafts.</p>}
    </div>
    <AlertDialog open={review !== null} onOpenChange={value => { if (!value) setReview(null); }}>
      <AlertDialogContent onCloseAutoFocus={event => {
        event.preventDefault();
        (reviewTrigger.current?.isConnected ? reviewTrigger.current : toggle.current)?.focus();
      }}>
        <AlertDialogHeader>
          <AlertDialogTitle>{review?.kind === 'open' ? 'Replace the current Compose draft?' : review?.kind === 'update' ? 'Update saved draft?' : 'Delete saved draft?'}</AlertDialogTitle>
          <AlertDialogDescription>{review?.kind === 'open' ? 'Open “' + review.row.name + '” and discard any unsaved edits in Compose.'
            : review?.kind === 'update' ? 'Replace “' + review.row.name + '” with the current Compose content.'
            : 'Remove “' + (review?.row.name ?? '') + '” from the shelf. Compose will not change.'}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant={review?.kind === 'delete' ? 'destructive' : 'default'} disabled={blocked}
            onClick={() => { if (review) run(review); }}>
            {review?.kind === 'open' ? 'Replace and open' : review?.kind === 'update' ? 'Update draft' : 'Delete draft'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}

