import { useId, useState } from 'react';
import type { NavTab } from '../../shared/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { WORKSPACES, workspaceLabels } from '@/lib/workspace-categories';
import { canHideWorkspace, hiddenForPreset, saveWorkspaceLayout, workspaceLayouts, type LayoutPreset, type WorkspaceLayout } from '@/lib/workspace-layout';
import { workspaceShortcutLimit } from '@/lib/workspace-shortcuts';

export function WorkspaceOrganizer({ storageKey, preferences }: { storageKey: string; preferences: WorkspaceLayout }) {
  const inputId = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState(preferences);
  const [baseline, setBaseline] = useState('');
  const signature = JSON.stringify([preferences.pinned, preferences.hidden]);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  function togglePin(tab: NavTab) {
    const pinned = draft.pinned.includes(tab) ? draft.pinned.filter(item => item !== tab) : [...draft.pinned, tab];
    if (pinned.length > workspaceShortcutLimit) { setError('Unpin a workspace before adding another.'); return; }
    setError('');
    setDraft({ pinned, hidden: draft.hidden.filter(item => !pinned.includes(item)) });
  }
  function move(index: number, offset: number) {
    const next = index + offset;
    if (next < 0 || next >= draft.pinned.length) return;
    const pinned = [...draft.pinned];
    [pinned[index], pinned[next]] = [pinned[next], pinned[index]];
    setDraft({ ...draft, pinned });
  }
  const query = search.trim().toLowerCase();
  const matching = WORKSPACES.map(group => ({ ...group, items: group.items.filter(item =>
    (group.label + ' ' + item.label).toLowerCase().includes(query)) })).filter(group => group.items.length > 0);
  const hideCount = draft.hidden.filter(tab => !draft.pinned.includes(tab)).length;
  return <Dialog open={open} onOpenChange={next => {
    setOpen(next);
    if (next) { setDraft(preferences); setBaseline(signature); setError(''); setFeedback(''); setSearch(''); }
  }}>
    <DialogTrigger asChild><Button type="button" variant="ghost" size="sm" className="justify-start">Customize sidebar</Button></DialogTrigger>
    <DialogContent className="max-h-[85dvh] min-w-0 overflow-y-auto sm:max-w-xl">
      <DialogTitle>Customize sidebar</DialogTitle>
      <DialogDescription>Personal to this server and browser. Find still searches every workspace.</DialogDescription>
      <div className="space-y-2">
        <p className="text-sm font-medium">Start with a layout</p>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Sidebar layouts">
          {(Object.entries(workspaceLayouts) as [LayoutPreset, {label: string}][]).map(([id, layout]) =>
            <Button key={id} type="button" variant="outline" size="sm" onClick={() => {
              setDraft({ ...draft, hidden: hiddenForPreset(id).filter(item => !draft.pinned.includes(item)) });
              setFeedback(layout.label + ' layout previewed.'); setError('');
            }}>{layout.label}</Button>)}
        </div>
        <p className="text-xs text-muted-foreground" role="status">{feedback} {hideCount} hidden in this draft.</p>
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-medium">Pinned workspaces ({draft.pinned.length}/{workspaceShortcutLimit})</h3>
        {draft.pinned.length ? <ol className="divide-y rounded-md border">
          {draft.pinned.map((tab, index) => <li key={tab} className="flex flex-wrap items-center justify-between gap-2 p-2">
            <span className="min-w-0 text-sm">{workspaceLabels[tab]}</span>
            <div className="flex gap-1">
              <Button type="button" variant="ghost" size="sm" disabled={index === 0} aria-label={'Move ' + workspaceLabels[tab] + ' up'} onClick={() => move(index, -1)}>Up</Button>
              <Button type="button" variant="ghost" size="sm" disabled={index === draft.pinned.length - 1} aria-label={'Move ' + workspaceLabels[tab] + ' down'} onClick={() => move(index, 1)}>Down</Button>
              <Button type="button" variant="ghost" size="sm" aria-label={'Unpin ' + workspaceLabels[tab]} onClick={() => togglePin(tab)}>Unpin</Button>
            </div>
          </li>)}
        </ol> : <p className="text-xs text-muted-foreground">Pin frequently used workspaces below.</p>}
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor={inputId}>Find a sidebar item</label>
        <Input id={inputId} type="search" value={search} maxLength={80} onChange={event => setSearch(event.target.value)} />
      </div>
      {!matching.length && <p className="text-sm text-muted-foreground">No matching workspaces.</p>}
      {matching.map(group => <fieldset key={group.label} className="space-y-1 rounded-md border p-2">
        <legend className="px-1 text-sm font-medium">{group.label}</legend>
        {group.items.map(item => {
          const pinned = draft.pinned.includes(item.id);
          const fixed = !canHideWorkspace(item.id);
          const shown = fixed || pinned || !draft.hidden.includes(item.id);
          return <div key={item.id} className="flex min-w-0 flex-wrap items-center justify-between gap-1 rounded px-1">
            <label className="flex min-w-0 items-center gap-2 py-1 text-sm">
              <Checkbox checked={shown} disabled={fixed || pinned} aria-label={'Show ' + item.label} onCheckedChange={value => {
                setDraft({ ...draft, hidden: value === true ? draft.hidden.filter(tab => tab !== item.id) : [...draft.hidden, item.id] });
              }} />
              <span>{item.label}</span>
            </label>
            {!pinned && <Button type="button" size="sm" variant="ghost" aria-label={'Pin ' + item.label} onClick={() => togglePin(item.id)}>Pin</Button>}
          </div>;
        })}
      </fieldset>)}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
        <Button type="button" onClick={() => {
          if (baseline !== signature) { setError('Sidebar changed in another tab. Reopen to edit the latest layout.'); return; }
          try { if (saveWorkspaceLayout(storageKey, draft)) { setOpen(false); return; } } catch { /* storage unavailable */ }
          setError('Could not save the sidebar in this browser.');
        }}>Save sidebar</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
