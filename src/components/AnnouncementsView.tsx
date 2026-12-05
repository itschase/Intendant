import { useCallback, useEffect, useState } from 'react';
import type { EmbedsWorkspaceResponse } from '../../shared/types';
import { defaultAnnouncementArtwork, parseAnnouncementArtwork, type AnnouncementArtworkSettings } from '../../shared/announcement-artwork';
import { validateAndRenderEmbedDraft } from '../../shared/embed-validation';
import type { IntendantAdapter } from '@/lib/data-adapter';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

type Rule = { id: string; name: string; kind: string; enabled: number; channel_id: string; revision_id: string; wait_for_screening: number; template_id?: string; artwork_json?: string | null };
type Delivery = { rule_id: string; event_key: string; channel_id: string; revision_id: string; status: string; error_code: string | null; discord_message_id: string | null; queued_at: number };
type Workspace = { rules: Rule[]; recentDeliveries: Delivery[]; intakeEnabled: boolean; dispatchEnabled: boolean };
type Props = { guildId: string; adapter: IntendantAdapter; owner: boolean };
const empty: Workspace = { rules: [], recentDeliveries: [], intakeEnabled: false, dispatchEnabled: false };
const fields = 'w-full rounded-md border border-input bg-background px-3 py-2 text-sm';

export function AnnouncementsView({ guildId, adapter, owner }: Props) {
  const [workspace, setWorkspace] = useState<Workspace>();
  const [embeds, setEmbeds] = useState<EmbedsWorkspaceResponse>();
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'join' | 'leave' | 'ban' | 'boost'>('join');
  const [channelId, setChannelId] = useState('');
  const [revisionId, setRevisionId] = useState('');
  const [artwork, setArtwork] = useState(true);
  const [artworkDraft, setArtworkDraft] = useState(defaultAnnouncementArtwork);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [imagePreview, setImagePreview] = useState<{ url: string; key: string; mime: string }>();
  const [previewing, setPreviewing] = useState(false);
  const [artPreviewError, setArtPreviewError] = useState('');
  const artworkPreviewKey = JSON.stringify([name, artworkDraft]);
  useEffect(() => () => { if (imagePreview) URL.revokeObjectURL(imagePreview.url); }, [imagePreview]);
  const artworkSettings = parseAnnouncementArtwork(artworkDraft);
  const artworkFormat = artworkDraft.format ?? 'webp';
  function updateArtwork(patch: Partial<AnnouncementArtworkSettings>) {
    setArtworkDraft(current => ({ ...current, ...patch }));
    setDirty(true); setReviewing(false);
  }
  const [screening, setScreening] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [revision, refresh] = useState(0);
  const storageKey = `intendant:fixture:announcements:${guildId}`;
  const load = useCallback(async () => {
    if (!owner) return;
    setError('');
    try {
      const templates = await adapter.getEmbedsWorkspace(guildId);
      let result: Workspace;
      if (adapter.mode === 'fixture') {
        try { result = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Workspace ?? empty; } catch { result = empty; }
      } else {
        const response = await fetch(`/api/guilds/${encodeURIComponent(guildId)}/announcements`, { credentials: 'same-origin' });
        if (!response.ok) { const data = await response.json().catch(() => ({})) as { error?: string; message?: string }; throw new Error(data.message ?? data.error ?? `Could not load announcements (${response.status}).`); }
        result = await response.json() as Workspace;
      }
      setEmbeds(templates); setWorkspace(result);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not load announcements.'); }
  }, [adapter, guildId, owner, storageKey]);
  useEffect(() => { let current = true; void Promise.resolve().then(() => { if (current) void load(); }); return () => { current = false; }; }, [load, revision]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const choices = (embeds?.templates ?? []).filter(t => !t.archivedAt).flatMap(t => t.revisions.map(r => ({ template: t, revision: r })));
  const selected = choices.find(c => c.revision.id === revisionId);
  const channel = embeds?.availableChannels.find(c => c.id === channelId);
  const preview = selected && validateAndRenderEmbedDraft({ messageMode: selected.revision.messageMode,
    draft: selected.revision.payload, variables: { 'server.id': guildId, 'server.name': embeds?.guild.name ?? '',
      'event.type': kind, 'event.title': name, 'member.name': 'Aster Lin' }, senderMode: 'bot' });
  const path = `/api/guilds/${encodeURIComponent(guildId)}/announcements`;
  async function previewCard() {
    if (!artworkSettings || adapter.mode === 'fixture' || previewing) return;
    setPreviewing(true); setArtPreviewError('');
    try {
      const session = await adapter.getSession();
      const reply = await fetch(path, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json',
          'X-CSRF-Token': session.csrfToken ?? '' }, body: JSON.stringify({ preview: true, name, artwork: artworkSettings }),
      });
      if (!reply.ok) {
        const data = await reply.json().catch(() => ({})) as { error?: string };
        throw new Error(data.error || 'Could not generate this preview.');
      }
      const blob = await reply.blob();
      if (!['image/webp', 'image/png'].includes(blob.type)) throw new Error('The preview did not return an image.');
      setImagePreview({ url: URL.createObjectURL(blob), key: artworkPreviewKey, mime: blob.type });
    } catch (err) {
      setArtPreviewError(err instanceof Error ? err.message : 'Could not generate this preview.');
    } finally { setPreviewing(false); }
  }
  async function publish() {
    if (!selected || !channel || !name.trim() || !preview?.valid || (artwork && (!artworkSettings || selected.revision.messageMode !== 'classic'))) return;
    setWorking(true); setError('');
    try {
      const input = { name: name.trim(), kind, channelId, templateId: selected.template.id, revisionId, enabled: true,
        waitForScreening: screening, artwork: artwork ? artworkSettings : null };
      if (adapter.mode === 'fixture') {
        const row = { id: editingId ?? crypto.randomUUID(), name: input.name, kind, enabled: 1, channel_id: channelId,
          template_id: selected.template.id, revision_id: revisionId, wait_for_screening: Number(screening),
          artwork_json: input.artwork ? JSON.stringify(input.artwork) : null };
        const next = { ...workspace ?? empty, rules: [row, ...(workspace?.rules ?? []).filter(rule => rule.id !== row.id)] };
        localStorage.setItem(storageKey, JSON.stringify(next)); setWorkspace(next);
      } else {
        const session = await adapter.getSession();
        const response = await fetch(path, { method: editingId ? 'PATCH' : 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json',
          'X-CSRF-Token': session.csrfToken ?? '' }, body: JSON.stringify(editingId ? { ...input, id: editingId } : input) });
        if (!response.ok) { const data = await response.json().catch(() => ({})) as { error?: string; message?: string }; throw new Error(data.message ?? data.error ?? `Could not publish (${response.status}).`); }
        await load();
      }
      setDirty(false); setReviewing(false); setName(''); setEditingId(null);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not publish.'); } finally { setWorking(false); }
  }
  async function disable(id: string) {
    setWorking(true); setError('');
    try {
      if (adapter.mode === 'fixture') {
        const next = { ...workspace ?? empty, rules: (workspace?.rules ?? []).map(r => r.id === id ? { ...r, enabled: 0 } : r) };
        localStorage.setItem(storageKey, JSON.stringify(next)); setWorkspace(next);
      } else {
        const session = await adapter.getSession();
        const response = await fetch(path, { method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json',
          'X-CSRF-Token': session.csrfToken ?? '' }, body: JSON.stringify({ id, enabled: false }) });
        if (!response.ok) throw new Error(`Could not disable rule (${response.status}).`);
        await load();
      }
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not disable.'); } finally { setWorking(false); }
  }
  function editRule(rule: Rule) {
    const kind = rule.kind;
    if (kind !== 'join' && kind !== 'leave' && kind !== 'ban' && kind !== 'boost') return;
    setEditingId(rule.id); setName(rule.name); setKind(kind); setChannelId(rule.channel_id);
    setRevisionId(rule.revision_id); setScreening(rule.wait_for_screening === 1); setReviewing(false);
    let saved: AnnouncementArtworkSettings | null = null;
    try { saved = rule.artwork_json ? parseAnnouncementArtwork(JSON.parse(rule.artwork_json)) : null; } catch { /* Missing legacy artwork. */ }
    setArtwork(Boolean(saved)); setArtworkDraft(saved ?? defaultAnnouncementArtwork); setDirty(false);
  }
  if (!owner) return <section className="p-6"><h1 className="text-2xl font-semibold">Announcements</h1><p className="mt-3">Only the server owner can manage announcement rules.</p></section>;
  if (!workspace && !error) return <section className="flex flex-col gap-4 p-6" aria-label="Loading announcements"><Skeleton className="h-9 w-48" /><Skeleton className="h-48 w-full" /></section>;
  return <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 md:p-6">
    <header><h1 className="text-2xl font-semibold">Announcements</h1><p className="text-muted-foreground">Configure event messages for this server. Publishing a rule does not send a message.</p></header>
    {adapter.mode === 'fixture' && <Alert><AlertDescription>Fixture preview: rules are saved in this browser only. No Discord messages are sent.</AlertDescription></Alert>}
    {error && <Alert role="alert"><AlertDescription>{error} <Button variant="outline" size="sm" onClick={() => refresh(n => n + 1)}>Retry</Button></AlertDescription></Alert>}
    {workspace && (!workspace.intakeEnabled || !workspace.dispatchEnabled) && <Alert><AlertDescription>Delivery is paused: {!workspace.intakeEnabled ? 'event intake is disabled. ' : ''}{!workspace.dispatchEnabled ? 'announcement dispatch is disabled.' : ''} Rules will not deliver until both are enabled.</AlertDescription></Alert>}
    <Card><CardHeader><CardTitle>{editingId ? 'Edit announcement rule' : 'New announcement rule'}</CardTitle><CardDescription>Choose an existing published Embed Studio revision. Changes below are an unsaved browser draft.</CardDescription></CardHeader><CardContent className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm">Rule name<Input value={name} maxLength={100} onChange={e => { setName(e.target.value); setDirty(true); setReviewing(false); }} /></label>
      <label className="flex flex-col gap-1 text-sm">Event<select className={fields} value={kind} onChange={e => { setKind(e.target.value as typeof kind); setDirty(true); setReviewing(false); }}><option value="join">Join</option><option value="leave">Leave</option><option value="ban">Ban</option><option value="boost">Boost</option></select></label>
      <label className="flex flex-col gap-1 text-sm">Destination<select className={fields} value={channelId} onChange={e => { setChannelId(e.target.value); setDirty(true); setReviewing(false); }}><option value="">Choose a channel</option>{embeds?.availableChannels.filter(c => !c.isThread && c.botCanSend).map(c => <option key={c.id} value={c.id}>#{c.name}</option>)}</select></label>
      {kind === 'ban' && <p className="text-sm text-muted-foreground">Ban announcements require a channel that explicitly denies View Channel to @everyone. The server verifies this when publishing.</p>}
      <label className="flex flex-col gap-1 text-sm">Published message revision<select className={fields} value={revisionId} onChange={e => { setRevisionId(e.target.value); setDirty(true); setReviewing(false); }}><option value="">Choose a revision</option>{choices.map(c => <option key={c.revision.id} value={c.revision.id}>{c.template.name} · v{c.revision.version} · {c.revision.messageMode}</option>)}</select></label>
      {choices.length === 0 && <p className="text-sm text-muted-foreground">Publish a message revision in Embed Studio first.</p>}
      {kind === 'join' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={screening} onChange={e => { setScreening(e.target.checked); setDirty(true); setReviewing(false); }} /> Wait until membership screening is complete</label>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={artwork} onChange={e => { setArtwork(e.target.checked); setDirty(true); setReviewing(false); }} /> Attach a generated card (Classic messages only)</label>
      {artwork && <fieldset className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
        <legend className="px-1 text-sm font-medium">Card appearance</legend>
        <label className="flex flex-col gap-1 text-sm">Image format<select className={fields} value={artworkFormat}
          onChange={e => updateArtwork({ format: e.target.value === 'png' ? 'png' : 'webp' })}>
          <option value="webp">WebP (default, PNG fallback)</option><option value="png">PNG</option></select></label>
        <label className="flex flex-col gap-1 text-sm">Layout<select className={fields} value={artworkDraft.layout}
          onChange={e => updateArtwork({ layout: e.target.value as AnnouncementArtworkSettings['layout'] })}>
          <option value="left">Initials left</option><option value="right">Initials right</option>
          <option value="centered">Centered</option><option value="text-only">Text only</option></select></label>
        {(['width', 'height'] as const).map((key) => <label key={key} className="flex flex-col gap-1 text-sm">
          {key === 'width' ? 'Width (px)' : 'Height (px)'}<Input type="number" value={artworkDraft[key] || ''}
            min={key === 'width' ? 320 : 180} max={key === 'width' ? 1200 : 600}
            onChange={(e) => updateArtwork({ [key]: Number(e.target.value) })} /></label>)}
        <div className="flex flex-wrap gap-3 sm:col-span-2">
          {(['background', 'foreground', 'accent'] as const).map((key) => <label key={key} className="flex items-center gap-1.5 text-sm capitalize">
            {key}<input className="h-7 w-10 rounded border bg-background" type="color" value={artworkDraft[key]} onChange={e => updateArtwork({ [key]: e.target.value })} />
          </label>)}
        </div>
        {!artworkSettings && <p role="alert" className="text-sm text-destructive sm:col-span-2">Choose dimensions between 320×180 and 1200×600, up to 480,000 pixels.</p>}
        <div className="sm:col-span-2">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <p className="text-xs text-muted-foreground">Card preview · sample member</p>
            {adapter.mode !== 'fixture' && <Button type="button" size="sm" variant="outline" disabled={!artworkSettings || previewing}
              onClick={() => void previewCard()}>{previewing ? 'Generating…' : 'Render preview'}</Button>}
          </div>
          {artPreviewError && <p className="mb-2 text-xs text-destructive" role="alert">{artPreviewError}</p>}
          {imagePreview?.key === artworkPreviewKey ? <div>
            <img src={imagePreview.url} alt="Sample announcement card" className="max-w-full rounded-md" />
            <p className="mt-1 text-xs text-muted-foreground">Rendered as {imagePreview.mime === 'image/webp' ? 'WebP' : 'PNG'}.</p>
          </div> : <div className="flex min-h-28 w-full max-w-xl flex-wrap items-center justify-center gap-3 overflow-hidden rounded-md border-b-4 p-4"
            style={{ background: artworkDraft.background, color: artworkDraft.foreground, borderColor: artworkDraft.accent,
              aspectRatio: artworkSettings ? artworkSettings.width + ' / ' + artworkSettings.height : undefined,
              flexDirection: artworkDraft.layout === 'centered' ? 'column' : artworkDraft.layout === 'right' ? 'row-reverse' : 'row' }}>
            {artworkDraft.layout !== 'text-only' && <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full font-semibold" style={{ background: artworkDraft.accent }}>AL</span>}
            <div className="min-w-0 break-words text-center"><p className="font-semibold">{name.trim() || 'Welcome'}</p>
              <p className="text-sm">Aster Lin / {embeds?.guild.name ?? 'Example server'}</p></div>
          </div>}
        </div>
      </fieldset>}
      {dirty && <p className="text-sm">Unsaved changes</p>}
      {preview && <div className="rounded-md border p-3"><p className="font-medium">Message preview · sample event</p><p className="whitespace-pre-wrap text-sm">{preview.rendered.content || '(No message text)'}</p><p className="text-sm text-muted-foreground">{preview.rendered.embeds.length} embeds · {preview.valid ? 'Valid for preview' : 'Message has validation errors'} · mentions disabled</p></div>}
      {artwork && selected?.revision.messageMode === 'components_v2' && <p role="alert" className="text-sm">Artwork requires a classic message revision.</p>}
      {reviewing ? <div className="flex flex-col items-start gap-3 rounded-md border p-3"><p>Publish {kind} rule “{name}” to #{channel?.name}, pinned to {selected?.template.name} v{selected?.revision.version}? {artwork ? 'A generated ' + (artworkFormat === 'png' ? 'PNG' : 'WebP') + ' will be attached. ' : ''}Mentions are disabled. Publishing does not send a message.</p><div className="flex flex-wrap gap-2"><Button onClick={() => void publish()} disabled={working}>Confirm publish</Button><Button variant="outline" onClick={() => setReviewing(false)}>Back</Button></div></div> : <Button className="self-start" disabled={!name.trim() || !channel || !selected || !preview?.valid || (artwork && (!artworkSettings || selected.revision.messageMode !== 'classic'))} onClick={() => setReviewing(true)}>Review rule</Button>}
      {editingId && <Button variant="ghost" className="self-start" disabled={working}
        onClick={() => { setEditingId(null); setReviewing(false); setDirty(false); setName(''); setChannelId(''); setRevisionId(''); setArtworkDraft(defaultAnnouncementArtwork); setArtwork(true); }}>Cancel editing</Button>}
    </CardContent></Card>
    <Card><CardHeader><CardTitle>Published rules</CardTitle></CardHeader><CardContent className="flex flex-col gap-3">{workspace?.rules.length ? workspace.rules.map(rule => <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3" key={rule.id}><div><p className="font-medium">{rule.name} · {rule.kind}</p><p className="text-sm text-muted-foreground">{rule.enabled ? 'Enabled' : 'Disabled'} · Channel {rule.channel_id} · Revision {rule.revision_id}</p></div><div className="flex flex-wrap gap-1.5"><Button variant="outline" size="sm" disabled={working} onClick={() => editRule(rule)}>
      {rule.enabled === 1 ? 'Edit' : 'Edit & enable'}</Button>{rule.enabled === 1 && <Button variant="outline" size="sm" disabled={working}
        onClick={() => void disable(rule.id)}>Disable</Button>}</div></div>) : <p className="text-muted-foreground">No published rules yet.</p>}</CardContent></Card>
    <Card><CardHeader><CardTitle>Delivery history</CardTitle><CardDescription>Most recent 50 deliveries. An interrupted send may need investigation before retrying.</CardDescription></CardHeader><CardContent className="flex flex-col gap-3">{workspace?.recentDeliveries.length ? workspace.recentDeliveries.map(d => <div key={`${d.rule_id}:${d.event_key}`} className="border-b pb-3 text-sm"><p className="font-medium">{d.status} · {new Date(d.queued_at).toLocaleString()}</p><p>Channel {d.channel_id} · Revision {d.revision_id}</p>{d.discord_message_id && <p>Message ID {d.discord_message_id}</p>}{d.error_code && <p>Error: {d.error_code}</p>}</div>) : <p className="text-muted-foreground">No delivery receipts yet.</p>}</CardContent></Card>
  </main>;
}
