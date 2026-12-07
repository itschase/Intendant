import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { StudioSelect } from '@/components/ui/studio-select';
import { isStudioCollectionTemplateId, matchesStudioCollectionName, maxStudioCollectionName, maxStudioCollections, maxStudioCollectionTemplates, studioCollectionName, type StudioTemplateCollection } from '@/lib/studio-template-collections';
import type { EmbedTemplateRecord } from '../../shared/types';

type Props = {
  templates: readonly EmbedTemplateRecord[];
  collections: readonly StudioTemplateCollection[];
  selectedId: string;
  onSelect: (id: string) => void;
  onSave: (update: (fresh: StudioTemplateCollection[]) => StudioTemplateCollection[] | null) => boolean;
};

export function StudioTemplateCollections({ templates, collections, selectedId, onSelect, onSave }: Props) {
  const id = useId();
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const collection = collections.find(row => row.id === editId);
  const selectable = templates.filter(template => isStudioCollectionTemplateId(template.id));
  const filtered = selectable.filter(row => row.name.toLowerCase().includes(query.trim().toLowerCase()));
  const options = collections.map(row => ({ value: row.id, label: row.name }));
  const promptError = 'Could not save that collection. It may have changed in another tab, or browser storage may be blocked.';

  function edit(nextId: string | null) {
    setEditId(nextId);
    setName(collections.find(row => row.id === nextId)?.name ?? '');
    setQuery('');
    setError('');
  }

  function saveName() {
    const title = studioCollectionName(name);
    if (!title || title.length > maxStudioCollectionName) { setError('Enter a collection name (1 to 40 characters).'); return; }
    const targetId = collection?.id ?? crypto.randomUUID();
    const creating = !collection;
    if (collections.some(row => row.id !== targetId && matchesStudioCollectionName(row.name, title))) {
      setError('A collection already uses that name.'); return;
    }
    if (!onSave(fresh => {
      if (fresh.some(row => row.id !== targetId && matchesStudioCollectionName(row.name, title))) return null;
      if (creating) return fresh.length < maxStudioCollections ? [...fresh, { id: targetId, name: title, templateIds: [] }] : null;
      return fresh.some(row => row.id === targetId) ? fresh.map(row => row.id === targetId ? { ...row, name: title } : row) : null;
    })) { setError(promptError); return; }
    setError('');
    setName(title);
    setEditId(targetId);
    if (creating) onSelect(targetId);
  }

  function setMember(templateId: string, checked: boolean) {
    if (!collection || !selectable.some(template => template.id === templateId)) return;
    if (!onSave(fresh => {
      const current = fresh.find(row => row.id === collection.id);
      if (!current) return null;
      const templateIds = new Set(current.templateIds);
      if (checked && !templateIds.has(templateId) && templateIds.size >= maxStudioCollectionTemplates) return null;
      if (checked) templateIds.add(templateId);
      else templateIds.delete(templateId);
      return fresh.map(row => row.id === collection.id ? { ...row, templateIds: [...templateIds] } : row);
    })) setError(promptError);
    else setError('');
  }

  return <div className="flex flex-wrap items-end gap-2">
    {options.length > 0 && <StudioSelect label="Filter by template collection" className="w-full sm:w-48"
      value={selectedId} options={[{ value: 'all', label: 'All collections' }, ...options]} onChange={onSelect} />}
    <Dialog onOpenChange={open => { if (open) edit(selectedId === 'all' ? null : selectedId); }}>
      <DialogTrigger asChild><Button type="button" size="sm" variant="outline">Template collections</Button></DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Template collections</DialogTitle>
          <DialogDescription>Group templates for this server in this browser. Collections don’t change templates or permissions.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {options.length > 0 && <StudioSelect label="Collection to edit"
            value={collection?.id ?? 'new'}
            options={[{ value: 'new', label: 'New collection' }, ...options]} onChange={value => edit(value === 'new' ? null : value)} />}
          <form className="grid gap-2" onSubmit={event => { event.preventDefault(); saveName(); }}>
            <Label htmlFor={id + '-name'}>Collection name</Label>
            <div className="flex min-w-0 flex-wrap gap-2">
              <Input className="min-w-0 flex-1" id={id + '-name'} value={name} maxLength={maxStudioCollectionName} autoComplete="off" onChange={event => setName(event.currentTarget.value)} />
              <Button size="sm" type="submit" disabled={!collection && collections.length >= maxStudioCollections}>
                {collection ? 'Save name' : 'Create collection'}
              </Button>
            </div>
            {!collection && collections.length >= maxStudioCollections && <p className="text-sm text-muted-foreground">You can keep up to {maxStudioCollections} collections per server.</p>}
          </form>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {collection && <fieldset className="min-w-0 space-y-2">
            <legend className="text-sm font-medium">Collection templates</legend>
            <p className="text-xs text-muted-foreground tabular-nums">
              {selectable.filter(row => collection.templateIds.includes(row.id)).length} available in this collection
            </p>
            <Input type="search" aria-label="Find templates to add" placeholder="Find templates to add" value={query}
              onChange={event => setQuery(event.currentTarget.value)} />
            <div className="max-h-48 overflow-y-auto px-2">
              {filtered.length ? <ul className="divide-y divide-border">
                {filtered.map(template => {
                  const checked = collection.templateIds.includes(template.id);
                  const checkboxId = id + '-template-' + template.id;
                  return <li className="flex min-w-0 items-center gap-3 py-2" key={template.id}>
                    <Checkbox id={checkboxId} checked={checked} disabled={!checked && collection.templateIds.length >= maxStudioCollectionTemplates}
                      onCheckedChange={value => setMember(template.id, value === true)} />
                    <Label htmlFor={checkboxId} className="min-w-0 cursor-pointer break-words">{template.name}{template.archivedAt ? ' (archived)' : ''}</Label>
                  </li>;
                })}
              </ul> : <p className="py-2 text-sm text-muted-foreground">No available templates match.</p>}
            </div>
            {collection.templateIds.length >= maxStudioCollectionTemplates &&
              <p className="text-xs text-muted-foreground">This collection can hold up to {maxStudioCollectionTemplates} templates. Remove one to add another.</p>}
          </fieldset>}
          {collection && <div>
            <AlertDialog>
              <AlertDialogTrigger asChild><Button variant="ghost" size="sm" type="button">Remove collection</Button></AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Remove this collection?</AlertDialogTitle>
                  <AlertDialogDescription>The saved templates stay in the library.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep collection</AlertDialogCancel>
                  <AlertDialogAction variant="destructive" onClick={() => {
                    if (!onSave(fresh => fresh.filter(row => row.id !== collection.id))) { setError(promptError); return; }
                    if (selectedId === collection.id) onSelect('all');
                    edit(null);
                  }}>Remove collection</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>}
        </div>
      </DialogContent>
    </Dialog>
  </div>;
}
