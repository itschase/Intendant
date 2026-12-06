import { useId, useState } from 'react';
import { paletteFields, parsePalette, type GuildPalette, type PaletteColors, type PaletteDraft, type PalettePage } from '../../shared/color-palettes';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Props = { guildId: string; fixture: boolean; onApply: (colors: PaletteColors) => void;
  manage?: { colors: PaletteColors; csrfToken: () => Promise<string> } };
const labels = { background: 'Background', foreground: 'Text', accent: 'Accent', gradientEnd: 'Gradient end' };
const inputClass = 'min-w-0 w-full rounded-md border border-input bg-background px-3 py-2 text-sm';

export function PaletteLibrary({ guildId, fixture, onApply, manage }: Props) {
  const selectId = useId();
  const [page, setPage] = useState<PalettePage>();
  const [selected, setSelected] = useState('');
  const [editing, setEditing] = useState<{ original?: GuildPalette; draft: PaletteDraft }>();
  const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const palette = page?.palettes.find(item => item.id === selected);
  const path = '/api/guilds/' + encodeURIComponent(guildId) + '/color-palettes';
  const storageKey = 'intendant:fixture:palettes:' + guildId;
  const readFixture = () => JSON.parse(localStorage.getItem(storageKey) ?? '[]') as GuildPalette[];
  async function readResponse(response: Response) {
    const value = await response.json().catch(() => null);
    if (!response.ok) throw new Error(value?.error ?? value?.message ?? 'Could not update the palette library.');
    return value;
  }
  async function load(after = '') {
    const result: PalettePage = fixture ? { palettes: readFixture(), next: null }
      : await readResponse(await fetch(path + '?' + new URLSearchParams({ after }), { credentials: 'same-origin' }));
    setPage(current => ({ ...result, palettes: after ? [...(current?.palettes ?? []), ...result.palettes] : result.palettes }));
    if (!after) setSelected('');
  }
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try { await action(); } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the palette library.');
    } finally { setBusy(false); }
  }
  async function mutate(method: 'POST' | 'PATCH' | 'DELETE', current?: GuildPalette, draft?: PaletteDraft) {
    if (!manage) return;
    if (fixture) {
      const items = readFixture().filter(item => item.id !== current?.id);
      if (draft) items.push({ ...draft, id: current?.id ?? crypto.randomUUID(), version: (current?.version ?? 0) + 1 });
      localStorage.setItem(storageKey, JSON.stringify(items));
    } else {
      const body = { ...draft, id: current?.id, version: current?.version };
      await readResponse(await fetch(path, { method, credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': await manage.csrfToken() },
        body: JSON.stringify(body) }));
    }
    setEditing(undefined); setRemove(false);
    setNotice(method === 'DELETE' ? 'Palette removed. Existing designs are unchanged.' : 'Palette saved.');
    await load();
  }
  const valid = parsePalette(editing?.draft);
  return <details className="min-w-0 rounded-md border p-3" onToggle={event => {
    if (event.currentTarget.open && !page && !busy) void run(() => load());
  }}>
    <summary className="cursor-pointer text-sm font-medium">Saved color palettes</summary>
    <div className="mt-3 space-y-3">
      <p className="text-xs text-muted-foreground">Applying copies colors into this draft. Library changes never update existing designs.</p>
      {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="text-sm">{notice}</p>}
      {busy && <p role="status" className="text-sm">Updating palette library…</p>}
      {page && !page.palettes.length && <p className="text-sm text-muted-foreground">No saved palettes yet.</p>}
      {page && page.palettes.length > 0 && <div className="space-y-2">
        <label htmlFor={selectId} className="text-sm">Choose a palette</label>
        <select id={selectId} className={inputClass} disabled={busy} value={selected} onChange={e => {
          setSelected(e.target.value); setEditing(undefined); setRemove(false);
        }}>
          <option value="">Select palette</option>
          {page.palettes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        {palette && <div className="flex flex-wrap gap-2">{paletteFields.map(key => palette.colors[key] &&
          <span key={key} className="inline-flex items-center gap-1 text-xs">
            <span aria-hidden="true" className="size-3 rounded-sm border" style={{ backgroundColor: palette.colors[key] }} />
            {labels[key]} {palette.colors[key]}
          </span>)}</div>}
      </div>}
      <div className="flex flex-wrap gap-2">
        {palette && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onApply(palette.colors)}>Apply colors</Button>}
        {page?.next && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => load(page.next!))}>Load more</Button>}
        {error && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void run(async () => {
          await load(); setEditing(undefined); setRemove(false);
        })}>Reload library</Button>}
        {manage && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => {
          setRemove(false); setEditing({ draft: { name: '', colors: manage.colors } });
        }}>Save current colors</Button>}
        {manage && palette && <>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => {
            setRemove(false); setEditing({ original: palette, draft: { name: palette.name, colors: palette.colors } });
          }}>Edit palette</Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { setEditing(undefined); setRemove(true); }}>Remove palette</Button>
        </>}
      </div>
      {remove && palette && <div className="space-y-2 rounded-md border p-3">
        <p className="break-words text-sm">Remove “{palette.name}” from the library?</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => void run(() => mutate('DELETE', palette))}>Confirm removal</Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setRemove(false)}>Cancel</Button>
        </div>
      </div>}
      {editing && <div className="grid gap-2 rounded-md border p-3">
        <label className="text-sm">Palette name<Input maxLength={64} value={editing.draft.name} onChange={e => {
          setEditing({ ...editing, draft: { ...editing.draft, name: e.target.value } });
        }} /></label>
        {paletteFields.map(key => <label key={key} className="text-sm">{labels[key]} hex
          <Input placeholder={key === 'gradientEnd' ? 'Optional' : '#RRGGBB'} maxLength={7} value={editing.draft.colors[key] ?? ''}
            onChange={e => setEditing({ ...editing, draft: { ...editing.draft, colors: {
              ...editing.draft.colors, [key]: key === 'gradientEnd' && !e.target.value ? undefined : e.target.value,
            } } })} />
        </label>)}
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={!valid || busy} onClick={() => {
            if (valid) void run(() => mutate(editing.original ? 'PATCH' : 'POST', editing.original, valid));
          }}>Save palette</Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(undefined)}>Cancel</Button>
        </div>
      </div>}
    </div>
  </details>;
}