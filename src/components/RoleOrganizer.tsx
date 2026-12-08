import { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  cleanRoleViewName, isRoleSort, readRoleViews, ROLE_SORTS, ROLE_VIEW_LIMIT, sameRoleViewName, writeRoleViews,
  type RoleSort, type RoleViewSettings, type SavedRoleView,
} from '@/lib/role-organizer';

export function RoleOrganizer({ settings, historyOnly, storageKey, onSort, onApply }: {
  settings: RoleViewSettings;
  historyOnly: boolean;
  storageKey: string | null;
  onSort: (sort: RoleSort) => void;
  onApply: (settings: RoleViewSettings) => void;
}) {
  const id = useId();
  return <div className="flex min-w-0 flex-wrap items-center gap-2">
    <Label htmlFor={id} className="shrink-0">Sort roles</Label>
    <Select value={settings.sort} onValueChange={value => { if (isRoleSort(value)) onSort(value); }}>
      <SelectTrigger id={id} className="max-w-full min-w-0"><SelectValue /></SelectTrigger>
      <SelectContent>{Object.entries(ROLE_SORTS).map(([value, label]) =>
        <SelectItem key={value} value={value}>{value === 'manageable' && historyOnly ? 'Previously manageable first' : label}</SelectItem>)}
      </SelectContent>
    </Select>
    {storageKey && <SavedRoleViews key={storageKey} storageKey={storageKey} current={settings} onApply={onApply} />}
  </div>;
}

function SavedRoleViews({ storageKey, current, onApply }: {
  storageKey: string; current: RoleViewSettings; onApply: (settings: RoleViewSettings) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const nameInput = useRef<HTMLInputElement>(null);
  const [views, setViews] = useState<SavedRoleView[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  function changeOpen(next: boolean) {
    setOpen(next);
    if (!next) return;
    setName(''); setError(''); setNotice('');
    try { setViews(readRoleViews(window.localStorage, storageKey)); }
    catch { setViews([]); setError('This browser could not open saved role views.'); }
  }
  function save() {
    const normalized = cleanRoleViewName(name);
    if (!normalized) return;
    try {
      const latest = readRoleViews(window.localStorage, storageKey);
      if (latest.some(view => sameRoleViewName(view.name, normalized))) {
        setError('A view already uses that name. Choose another name.');
        return;
      }
      if (latest.length >= ROLE_VIEW_LIMIT) {
        setError('Remove a view before saving another.');
        return;
      }
      const next = [...latest, { ...current, searchQuery: current.searchQuery.slice(0, 64), name: normalized }];
      writeRoleViews(window.localStorage, storageKey, next);
      setViews(next); setName(''); setError(''); setNotice('View saved.');
    } catch { setError('This browser could not save the role view.'); }
  }
  function remove(view: SavedRoleView) {
    try {
      const latest = readRoleViews(window.localStorage, storageKey);
      const next = latest.filter(row => !sameRoleViewName(row.name, view.name));
      writeRoleViews(window.localStorage, storageKey, next);
      setViews(next); setError(''); setNotice('View removed.');
      nameInput.current?.focus();
    } catch { setError('This browser could not remove the role view.'); }
  }
  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild><Button type="button" variant="outline" size="sm">Saved role views</Button></DialogTrigger>
    <DialogContent className="max-h-[85dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Saved role views</DialogTitle>
        <DialogDescription>Save search, filter, and sort for this server in this browser. Discord roles stay unchanged.</DialogDescription>
      </DialogHeader>
      <form className="space-y-1.5" onSubmit={event => { event.preventDefault(); save(); }}>
        <Label htmlFor={id}>Name this view</Label>
        <div className="flex flex-wrap gap-2">
          <Input ref={nameInput} id={id} value={name} onChange={event => { setName(event.target.value); setError(''); }}
            maxLength={48} placeholder="e.g. Staff roles" className="min-w-0 flex-1" />
          <Button type="submit" disabled={!name.trim()}>Save current view</Button>
        </div>
      </form>
      {!!views.length && <ul aria-label="Saved views" className="divide-y rounded-md border">
        {views.map(view => <li key={view.name} className="flex flex-wrap items-center justify-between gap-1 px-2 py-2">
          <Button type="button" variant="ghost" size="sm" className="max-w-full justify-start whitespace-normal text-left"
            onClick={() => { onApply(view); setOpen(false); }}>{view.name}</Button>
          <Button type="button" variant="ghost" size="sm" aria-label={'Remove view ' + view.name} onClick={() => remove(view)}>Remove</Button>
        </li>)}
      </ul>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {notice && !error && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
    </DialogContent>
  </Dialog>;
}
