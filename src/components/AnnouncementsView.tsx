import { AnnouncementLayerEditor, AnnouncementLayerPreview } from './AnnouncementLayerEditor';
import { PaletteLibrary } from '@/components/PaletteLibrary';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { EmbedsWorkspaceResponse } from '../../shared/types';
import { announcementBackgroundPreview, announcementMessageIssue, announcementTextAlignment, defaultAnnouncementArtwork, parseAnnouncementArtwork, resolveAnnouncementArtworkText, type AnnouncementArtworkSettings } from '../../shared/announcement-artwork';
import { validateAndRenderEmbedDraft } from '../../shared/embed-validation';
import type { IntendantAdapter } from '@/lib/data-adapter';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

type Rule = { id: string; name: string; kind: string; enabled: number; channel_id: string; revision_id: string; wait_for_screening: number; template_id?: string; artwork_json?: string | null };
type Delivery = { rule_id: string; event_key: string; channel_id: string; revision_id: string; status: string; error_code: string | null; discord_message_id: string | null; queued_at: number };
type Workspace = { rules: Rule[]; recentDeliveries: Delivery[]; intakeEnabled: boolean; dispatchEnabled: boolean; moreRules?: boolean; moreDeliveries?: boolean };
type Props = { guildId: string; adapter: IntendantAdapter; owner: boolean };
const empty: Workspace = { rules: [], recentDeliveries: [], intakeEnabled: false, dispatchEnabled: false };
const fields = 'w-full rounded-md border border-input bg-background px-3 py-2 text-sm';

export function AnnouncementsView({ guildId, adapter, owner }: Props) {
  const nameField = useRef<HTMLInputElement>(null);
  const [rulesPage, setRulesPage] = useState(0);
  const [historyPage, setHistoryPage] = useState(0);
  const [workspace, setWorkspace] = useState<Workspace>();
  const [embeds, setEmbeds] = useState<EmbedsWorkspaceResponse>();
  const [paging, setPaging] = useState(false);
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
  const sampleVariables = { rule: name.trim() || 'Welcome', member: 'Aster Lin', server: embeds?.guild.name ?? 'Example server' };
  const sample = resolveAnnouncementArtworkText(artworkDraft, sampleVariables);
  const edge = artworkDraft.edge ?? 'bottom';
  function updateArtwork(patch: Partial<AnnouncementArtworkSettings>) {
    setArtworkDraft(current => ({ ...current, ...patch }));
    setDirty(true); setReviewing(false);
  }
  const [screening, setScreening] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [revision, refresh] = useState(0);
  const storageKey = `intendant:fixture:announcements:${guildId}`;
  const load = useCallback(async (requestedRules: number, requestedHistory: number, current: () => boolean = () => true) => {
    if (!owner) return;
    setError('');
    setPaging(true);
    try {
      let result: Workspace;
      if (adapter.mode === 'fixture') {
        try { result = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Workspace ?? empty; } catch { result = empty; }
      } else {
        const response = await fetch('/api/guilds/' + encodeURIComponent(guildId) + '/announcements?' +
          new URLSearchParams({ rulesOffset: String(requestedRules * 20), historyOffset: String(requestedHistory * 20) }),
        { credentials: 'same-origin' });
        if (!response.ok) {
          const data = await response.json().catch(() => ({})) as { error?: string; message?: string };
          throw new Error(data.message ?? data.error ?? 'Could not load announcements (' + response.status + ').');
        }
        result = await response.json() as Workspace;
      }
      if (current()) setWorkspace(result);
    } catch (err) {
      if (current()) setError(err instanceof Error ? err.message : 'Could not load announcements.');
    } finally {
      if (current()) setPaging(false);
    }
  }, [adapter.mode, guildId, owner, storageKey]);
  useEffect(() => {
    let current = true;
    void Promise.resolve().then(() => { if (current) void load(rulesPage, historyPage, () => current); });
    return () => { current = false; };
  }, [load, revision, rulesPage, historyPage]);
  useEffect(() => {
    if (!owner) return;
    let current = true;
    void adapter.getEmbedsWorkspace(guildId).then(value => { if (current) setEmbeds(value); },
      () => { if (current) setError('Could not load channels and message revisions.'); });
    return () => { current = false; };
  }, [adapter, guildId, owner, revision]);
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
  const messageIssue = preview && announcementMessageIssue(preview, artwork);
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
    if (!selected || !channel || !name.trim() || !preview || messageIssue || (artwork && !artworkSettings)) return;
    setWorking(true); setError('');
    try {
      const input = { name: name.trim(), kind, channelId, templateId: selected.template.id, revisionId, enabled: true,
        waitForScreening: screening, artwork: artwork ? artworkSettings : null };
      if (adapter.mode === 'fixture') {
        const row = { id: editingId ?? crypto.randomUUID(), name: input.name, kind, enabled: 1, channel_id: channelId,
          template_id: selected.template.id, revision_id: revisionId, wait_for_screening: Number(screening),
          artwork_json: input.artwork ? JSON.stringify(input.artwork) : null };
        const next = { ...workspace ?? empty, rules: [row, ...(workspace?.rules ?? []).filter(rule => rule.id !== row.id)] };
        localStorage.setItem(storageKey, JSON.stringify(next)); setWorkspace(next); setRulesPage(0);
      } else {
        const session = await adapter.getSession();
        const response = await fetch(path, { method: editingId ? 'PATCH' : 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json',
          'X-CSRF-Token': session.csrfToken ?? '' }, body: JSON.stringify(editingId ? { ...input, id: editingId } : input) });
        if (!response.ok) { const data = await response.json().catch(() => ({})) as { error?: string; message?: string }; throw new Error(data.message ?? data.error ?? `Could not publish (${response.status}).`); }
        if (rulesPage) setRulesPage(0);
        else await load(0, historyPage);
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
        await load(rulesPage, historyPage);
      }
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not disable.'); } finally { setWorking(false); }
  }
  function editRule(rule: Rule, duplicate = false) {
    const kind = rule.kind;
    if (kind !== 'join' && kind !== 'leave' && kind !== 'ban' && kind !== 'boost') return;
    setEditingId(duplicate ? null : rule.id); setName(duplicate ? rule.name.slice(0, 93) + ' (copy)' : rule.name); setKind(kind); setChannelId(rule.channel_id);
    setRevisionId(rule.revision_id); setScreening(rule.wait_for_screening === 1); setReviewing(false);
    let saved: AnnouncementArtworkSettings | null = null;
    try { saved = rule.artwork_json ? parseAnnouncementArtwork(JSON.parse(rule.artwork_json)) : null; } catch { /* Missing legacy artwork. */ }
    setArtwork(Boolean(saved)); setArtworkDraft(saved ?? defaultAnnouncementArtwork); setDirty(duplicate);
    nameField.current?.focus();
  }
  if (!owner) return <section className="p-6"><h1 className="text-2xl font-semibold">Announcements</h1><p className="mt-3">Only the server owner can manage announcement rules.</p></section>;
  if (!workspace && !error) return <section className="flex flex-col gap-4 p-6" aria-label="Loading announcements"><Skeleton className="h-9 w-48" /><Skeleton className="h-48 w-full" /></section>;
  return <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 md:p-6">
    <header><h1 className="text-2xl font-semibold">Announcements</h1><p className="text-muted-foreground">Configure event messages for this server. Publishing a rule does not send a message.</p></header>
    {adapter.mode === 'fixture' && <Alert><AlertDescription>Fixture preview: rules are saved in this browser only. No Discord messages are sent.</AlertDescription></Alert>}
    {error && <Alert role="alert"><AlertDescription>{error} <Button variant="outline" size="sm" onClick={() => refresh(n => n + 1)}>Retry</Button></AlertDescription></Alert>}
    {workspace && (!workspace.intakeEnabled || !workspace.dispatchEnabled) && <Alert><AlertDescription>Delivery is paused: {!workspace.intakeEnabled ? 'event intake is disabled. ' : ''}{!workspace.dispatchEnabled ? 'announcement dispatch is disabled.' : ''} Rules will not deliver until both are enabled.</AlertDescription></Alert>}
    <Card><CardHeader><CardTitle>{editingId ? 'Edit announcement rule' : 'New announcement rule'}</CardTitle><CardDescription>Choose an existing published Embed Studio revision. Changes below are an unsaved browser draft.</CardDescription></CardHeader><CardContent className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm">Rule name<Input ref={nameField} value={name} maxLength={100} onChange={e => { setName(e.target.value); setDirty(true); setReviewing(false); }} /></label>
      <label className="flex flex-col gap-1 text-sm">Event<select className={fields} value={kind} onChange={e => { setKind(e.target.value as typeof kind); setDirty(true); setReviewing(false); }}><option value="join">Join</option><option value="leave">Leave</option><option value="ban">Ban</option><option value="boost">Boost</option></select></label>
      <label className="flex flex-col gap-1 text-sm">Destination<select className={fields} value={channelId} onChange={e => { setChannelId(e.target.value); setDirty(true); setReviewing(false); }}><option value="">Choose a channel</option>{embeds?.availableChannels.filter(c => !c.isThread && c.botCanSend).map(c => <option key={c.id} value={c.id}>#{c.name}</option>)}</select></label>
      {kind === 'ban' && <p className="text-sm text-muted-foreground">Ban announcements require a channel that explicitly denies View Channel to @everyone. The server verifies this when publishing.</p>}
      <label className="flex flex-col gap-1 text-sm">Published message revision<select className={fields} value={revisionId} onChange={e => { setRevisionId(e.target.value); setDirty(true); setReviewing(false); }}><option value="">Choose a revision</option>{choices.map(c => <option key={c.revision.id} value={c.revision.id}>{c.template.name} · v{c.revision.version} · {c.revision.messageMode}</option>)}</select></label>
      {choices.length === 0 && <p className="text-sm text-muted-foreground">Publish a message revision in Embed Studio first.</p>}
      {kind === 'join' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={screening} onChange={e => { setScreening(e.target.checked); setDirty(true); setReviewing(false); }} /> Wait until membership screening is complete</label>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={artwork} onChange={e => { setArtwork(e.target.checked); setDirty(true); setReviewing(false); }} /> Attach a generated card</label>
      {artwork && <fieldset className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
        <legend className="px-1 text-sm font-medium">Card appearance</legend>
        <label className="flex flex-col gap-1 text-sm">Image format<select className={fields} value={artworkFormat}
          onChange={e => updateArtwork({ format: e.target.value === 'png' ? 'png' : 'webp' })}>
          <option value="webp">WebP (default, PNG fallback)</option><option value="png">PNG</option></select></label>
        <label className="flex flex-col gap-1 text-sm">Layout<select className={fields} disabled={Boolean(artworkDraft.layers)} value={artworkDraft.layout}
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
        <div className="sm:col-span-2">
          <PaletteLibrary guildId={guildId} fixture={adapter.mode === 'fixture'}
            onApply={colors => updateArtwork({ ...colors, gradientEnd: colors.gradientEnd })}
            manage={{ colors: artworkDraft, csrfToken: async () => (await adapter.getSession()).csrfToken ?? '' }} />
        </div>
        <details className="rounded-md border p-3 sm:col-span-2">
          <summary className="cursor-pointer select-none text-sm font-medium">More card options</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {selected?.revision.messageMode === 'components_v2' && <label className="flex flex-col gap-1 text-sm">Card position
              <select className={fields} value={artworkDraft.placement ?? 'below'}
                onChange={e => updateArtwork({ placement: e.target.value === 'above' ? 'above' : 'below' })}>
                <option value="above">Above message</option><option value="below">Below message</option>
              </select>
            </label>}
            <label className="flex flex-col gap-1 text-sm">Accent placement<select className={fields} value={edge}
              onChange={e => updateArtwork({ edge: e.target.value as AnnouncementArtworkSettings['edge'] })}>
              <option value="bottom">Bottom</option><option value="top">Top</option><option value="frame">Frame</option><option value="none">None</option>
            </select></label>
            <label className="flex flex-col gap-1 text-sm">Initials badge<select className={fields} value={artworkDraft.badge ?? 'circle'}
              disabled={Boolean(artworkDraft.layers) || artworkDraft.layout === 'text-only'} onChange={e => updateArtwork({ badge: e.target.value as AnnouncementArtworkSettings['badge'] })}>
              <option value="circle">Circle</option><option value="square">Square</option><option value="hidden">Hidden</option>
            </select></label>
            <label className="flex flex-col gap-1 text-sm">Text size<select className={fields} disabled={Boolean(artworkDraft.layers)} value={artworkDraft.textSize ?? 'standard'}
              onChange={e => updateArtwork({ textSize: e.target.value as AnnouncementArtworkSettings['textSize'] })}>
              <option value="small">Small</option><option value="standard">Standard</option><option value="large">Large</option>
            </select></label>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={artworkDraft.gradientEnd !== undefined}
                onChange={e => updateArtwork({ gradientEnd: e.target.checked ? artworkDraft.accent : undefined })} /> Gradient background</label>
              {artworkDraft.gradientEnd && <input aria-label="Gradient end color" className="h-7 w-10 rounded border" type="color"
                value={artworkDraft.gradientEnd} onChange={e => updateArtwork({ gradientEnd: e.target.value })} />}
            </div>
            {artworkDraft.gradientEnd && <label className="flex flex-col gap-1 text-sm">Gradient direction
              <select className={fields} value={artworkDraft.gradientDirection ?? 'down'}
                onChange={e => updateArtwork({ gradientDirection: e.target.value as AnnouncementArtworkSettings['gradientDirection'] })}>
                <option value="down">Top to bottom</option><option value="right">Left to right</option><option value="diagonal">Top left to bottom right</option>
              </select>
            </label>}
            <label className="flex flex-col gap-1 text-sm">Text alignment
              <select className={fields} disabled={Boolean(artworkDraft.layers)} value={artworkDraft.textAlign ?? ''}
                onChange={e => updateArtwork({ textAlign: (e.target.value || undefined) as AnnouncementArtworkSettings['textAlign'] })}>
                <option value="">Match layout</option><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">Background pattern
              <select className={fields} value={artworkDraft.pattern ?? ''}
                onChange={e => updateArtwork({ pattern: (e.target.value || undefined) as AnnouncementArtworkSettings['pattern'] })}>
                <option value="">None</option><option value="dots">Dots</option><option value="grid">Grid</option><option value="diagonal">Diagonal lines</option>
              </select>
            </label>
            {artworkDraft.pattern && <>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" checked={!artworkDraft.patternColor}
                  onChange={e => updateArtwork({ patternColor: e.target.checked ? undefined : artworkDraft.accent })} /> Use accent for pattern</label>
                {artworkDraft.patternColor && <input aria-label="Pattern color" className="h-7 w-10 rounded border" type="color"
                  value={artworkDraft.patternColor} onChange={e => updateArtwork({ patternColor: e.target.value })} />}
              </div>
              <label className="flex flex-col gap-1 text-sm">Pattern spacing ({artworkDraft.patternSpacing ?? 24}px)
                <input aria-label="Pattern spacing" className="w-full" type="range" min={12} max={80}
                  value={artworkDraft.patternSpacing ?? 24} onChange={e => updateArtwork({ patternSpacing: Number(e.target.value) })} />
              </label>
              <label className="flex flex-col gap-1 text-sm">Pattern opacity ({artworkDraft.patternOpacity ?? 20}%)
                <input aria-label="Pattern opacity" className="w-full" type="range" min={5} max={60}
                  value={artworkDraft.patternOpacity ?? 20} onChange={e => updateArtwork({ patternOpacity: Number(e.target.value) })} />
              </label>
            </>}
            {!artworkDraft.layers && <><label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox"
              checked={artworkDraft.title !== undefined || artworkDraft.subtitle !== undefined}
              onChange={e => updateArtwork(e.target.checked ? { title: '{event.title}', subtitle: '{member.name} / {server.name}' } :
                { title: undefined, subtitle: undefined })} /> Customize card text</label>
            {(artworkDraft.title !== undefined || artworkDraft.subtitle !== undefined) && <>
              {(['title', 'subtitle'] as const).map(field => <label className="flex flex-col gap-1 text-sm capitalize" key={field}>
                Card {field}<Input maxLength={120} value={artworkDraft[field] ?? ''} onChange={e => updateArtwork({ [field]: e.target.value })} />
              </label>)}
              <p className="break-words text-xs text-muted-foreground sm:col-span-2">
                Use {['{member.name}', '{server.name}', '{event.title}'].map((token, i) => <span key={token}>{i > 0 && ', '}<code>{token}</code></span>)}. Leave a line empty to hide it.
              </p>
            </>}
            </>}
          </div>
        </details>
        <AnnouncementLayerEditor layers={artworkDraft.layers} foreground={artworkDraft.foreground} accent={artworkDraft.accent}
          onChange={layers => updateArtwork({ layers })} />
        {!artworkSettings && <p role="alert" className="text-sm text-destructive sm:col-span-2">
          Check card layers, text variables, and dimensions (320x180 to 1200x600, up to 480,000 pixels).</p>}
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
          </div> : <div className="relative flex min-h-28 w-full max-w-xl flex-wrap items-center justify-center gap-3 overflow-hidden rounded-md border-solid p-4"
            style={{ ...announcementBackgroundPreview(artworkSettings ?? defaultAnnouncementArtwork),
              color: artworkDraft.foreground, borderColor: artworkDraft.accent,
              borderWidth: edge === 'frame' ? '3px' : edge === 'top' ? '3px 0 0' : edge === 'bottom' ? '0 0 3px' : 0,
              aspectRatio: artworkSettings ? artworkSettings.width + ' / ' + artworkSettings.height : undefined,
              flexDirection: artworkDraft.layout === 'centered' ? 'column' : artworkDraft.layout === 'right' ? 'row-reverse' : 'row' }}>
            {artworkDraft.layers ? <AnnouncementLayerPreview layers={artworkDraft.layers} variables={sampleVariables} /> : <>
            {artworkDraft.layout !== 'text-only' && artworkDraft.badge !== 'hidden' && <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full font-semibold" style={{ background: artworkDraft.accent, borderRadius: artworkDraft.badge === 'square' ? 0 : undefined }}>AL</span>}
            <div className="min-w-0 flex-1 break-words" style={{ textAlign: announcementTextAlignment(artworkDraft), fontSize: artworkDraft.textSize === 'small' ? '0.875rem' : artworkDraft.textSize === 'large' ? '1.25rem' : undefined }}>
              {sample.title && <p className="font-semibold">{sample.title}</p>}
              {sample.subtitle && <p className="text-[0.875em]">{sample.subtitle}</p>}</div>
            </>}
          </div>}
        </div>
      </fieldset>}
      {dirty && <p className="text-sm">Unsaved changes</p>}
      {preview && <div className="rounded-md border p-3"><p className="font-medium">Message preview · sample event</p><p className="whitespace-pre-wrap text-sm">{preview.rendered.content || '(No message text)'}</p><p className="text-sm text-muted-foreground">{preview.rendered.embeds.length} embeds · {preview.valid ? 'Valid for preview' : 'Message has validation errors'} · mentions disabled</p></div>}
      {messageIssue && <p role="alert" className="text-sm">{messageIssue}</p>}
      {reviewing ? <div className="flex flex-col items-start gap-3 rounded-md border p-3"><p>Publish {kind} rule “{name}” to #{channel?.name}, pinned to {selected?.template.name} v{selected?.revision.version}? {artwork ? 'A generated ' + (artworkFormat === 'png' ? 'PNG' : 'WebP') + ' will be attached. ' : ''}Mentions are disabled. Publishing does not send a message.</p><div className="flex flex-wrap gap-2"><Button onClick={() => void publish()} disabled={working}>Confirm publish</Button><Button variant="outline" onClick={() => setReviewing(false)}>Back</Button></div></div> : <Button className="self-start" disabled={!name.trim() || !channel || !selected || !preview || Boolean(messageIssue) || (artwork && !artworkSettings)} onClick={() => setReviewing(true)}>Review rule</Button>}
      {editingId && <Button variant="ghost" className="self-start" disabled={working}
        onClick={() => { setEditingId(null); setReviewing(false); setDirty(false); setName(''); setChannelId(''); setRevisionId(''); setArtworkDraft(defaultAnnouncementArtwork); setArtwork(true); }}>Cancel editing</Button>}
    </CardContent></Card>
    <Card><CardHeader><CardTitle>Published rules</CardTitle></CardHeader><CardContent className="flex flex-col gap-3">{workspace?.rules.length ? (adapter.mode === 'fixture' ? workspace.rules.slice(rulesPage * 20, rulesPage * 20 + 20) : workspace.rules).map(rule => <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3" key={rule.id}><div><p className="font-medium">{rule.name} · {rule.kind}</p><p className="text-sm text-muted-foreground">{rule.enabled ? 'Enabled' : 'Disabled'} · Channel {rule.channel_id} · Revision {rule.revision_id}</p></div><div className="flex flex-wrap gap-1.5"><Button variant="outline" size="sm" disabled={working} onClick={() => editRule(rule)}>
      {rule.enabled === 1 ? 'Edit' : 'Edit & enable'}</Button><Button variant="outline" size="sm" disabled={working} onClick={() => editRule(rule, true)}>Duplicate</Button>{rule.enabled === 1 && <Button variant="outline" size="sm" disabled={working}
        onClick={() => void disable(rule.id)}>Disable</Button>}</div></div>) : <p className="text-muted-foreground">{rulesPage === 0 ? 'No published rules yet.' : 'No published rules on this page.'}</p>}
      <Pages label="Rules" busy={working || paging} page={rulesPage} setPage={setRulesPage} more={adapter.mode === 'fixture' ?
        (workspace?.rules.length ?? 0) > (rulesPage + 1) * 20 : Boolean(workspace?.moreRules)} />
    </CardContent></Card>
    <Card><CardHeader><CardTitle>Delivery history</CardTitle><CardDescription>An interrupted send may need investigation before retrying.</CardDescription></CardHeader><CardContent className="flex flex-col gap-3">{workspace?.recentDeliveries.length ? workspace.recentDeliveries.map(d => <div key={`${d.rule_id}:${d.event_key}`} className="border-b pb-3 text-sm"><p className="font-medium">{d.status} · {new Date(d.queued_at).toLocaleString()}</p><p>Channel {d.channel_id} · Revision {d.revision_id}</p>{d.discord_message_id && <p>Message ID {d.discord_message_id}</p>}{d.error_code && <p>Error: {d.error_code}</p>}</div>) : <p className="text-muted-foreground">No delivery receipts yet.</p>}
      <Pages label="Delivery history" busy={working || paging} page={historyPage} setPage={setHistoryPage} more={Boolean(workspace?.moreDeliveries)} />
    </CardContent></Card>
  </main>;
}

function Pages({ label, busy, page, more, setPage }: { label: string; busy: boolean; page: number; more: boolean; setPage: (page: number) => void }) {
  if (page === 0 && !more) return null;
  return <nav aria-label={label + ' pagination'} className="flex flex-wrap items-center gap-2">
    <Button variant="outline" size="sm" disabled={busy || page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
    <span className="text-sm tabular-nums">Page {page + 1}</span>
    <Button variant="outline" size="sm" disabled={busy || !more} onClick={() => setPage(page + 1)}>Next</Button>
  </nav>;
}

