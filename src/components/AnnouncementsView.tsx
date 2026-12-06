import { BannerDesignControls, BannerVariablePicker } from './BannerDesignControls';
import { bannerEvents, bannerPlainDraft, bannerTextDefaults, defaultBannerRuleId, photoDefaults, renderBannerMessage } from '../../shared/announcement-design';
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

type Rule = { id: string; name: string; kind: string; enabled: number; channel_id: string; revision_id: string; wait_for_screening: number; template_id?: string; inline_message?:string|null; artwork_json?: string | null };
type Delivery = { rule_id: string; event_key: string; channel_id: string; revision_id: string; status: string; error_code: string | null; discord_message_id: string | null; queued_at: number };
type Workspace = { rules: Rule[]; eventRules?:Rule[]; recentDeliveries: Delivery[]; intakeEnabled: boolean; dispatchEnabled: boolean; moreRules?: boolean; moreDeliveries?: boolean };
type Props = { guildId: string; adapter: IntendantAdapter; owner: boolean };
const empty: Workspace = { rules: [], recentDeliveries: [], intakeEnabled: false, dispatchEnabled: false };
const fields = 'min-h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm';
const newDesign={...defaultAnnouncementArtwork,placement:'auto' as const,avatar:{...photoDefaults,radius:100},titleStyle:bannerTextDefaults,subtitleStyle:{...bannerTextDefaults,fontSize:21,fontWeight:400}};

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
  const [advanced,setAdvanced]=useState(adapter.mode==='fixture');
  const [direct,setDirect]=useState(adapter.mode!=='fixture');
  const [message,setMessage]=useState<string>(bannerEvents.join.defaultMessage);
  const [setupDefault,setSetupDefault]=useState(adapter.mode!=='fixture');
  const [eventEnabled,setEventEnabled]=useState(false);
  const [avatarUrl,setAvatarUrl]=useState<string>();
  const [assetUrls,setAssetUrls]=useState<Record<string,string>>({});
  const eventDrafts=useRef(new Map<keyof typeof bannerEvents,{
    name:string;channelId:string;revisionId:string;artwork:boolean;design:AnnouncementArtworkSettings;
    direct:boolean;message:string;screening:boolean;enabled:boolean;id:string|null;
  }>());
  const [undo,setUndo]=useState<AnnouncementArtworkSettings[]>([]),[redo,setRedo]=useState<AnnouncementArtworkSettings[]>([]);
  useEffect(()=>{
    let current=true;
    void adapter.getSession().then(x=>{
      if(!current||!x.user)return;
      const u=x.user;
      if(/^\d{17,20}$/.test(u.id)) setAvatarUrl(u.avatarHash&&/^(?:a_)?[a-f0-9]{32}$/i.test(u.avatarHash)
        ? 'https://cdn.discordapp.com/avatars/'+u.id+'/'+u.avatarHash+'.png?size=128'
        : 'https://cdn.discordapp.com/embed/avatars/'+Number((BigInt(u.id)>>22n)%6n)+'.png');
    }).catch(()=>{});
    return ()=>{current=false;};
  },[adapter]);
  const [artwork, setArtwork] = useState(true);
  const [artworkDraft, setArtworkDraft] = useState<AnnouncementArtworkSettings>(adapter.mode==='fixture'?defaultAnnouncementArtwork:newDesign);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [imagePreview, setImagePreview] = useState<{ url: string; key: string; mime: string }>();
  const [previewing, setPreviewing] = useState(false);
  const [zoom,setZoom]=useState(100);
  const [artPreviewError, setArtPreviewError] = useState('');
  const artworkPreviewKey = JSON.stringify([kind, name, artworkDraft]);
  useEffect(() => () => { if (imagePreview) URL.revokeObjectURL(imagePreview.url); }, [imagePreview]);
  const artworkSettings = parseAnnouncementArtwork(artworkDraft);
  const artworkFormat = artworkDraft.format ?? 'webp';
  const sampleVariables = { rule: name.trim() || bannerEvents[kind].title, member: 'Aster Lin', server: embeds?.guild.name ?? 'Example server',
    values:{'member.name':'Aster Lin','member.username':'aster','member.id':'100000000000000001','member.mention':'@Aster Lin',
      'server.name':embeds?.guild.name??'Example server','server.id':guildId,'server.members':'125','server.members.ordinal':'125th','server.boosts':'8',
      'event.title':name.trim()||bannerEvents[kind].title,'event.type':kind,'event.date':'2026-12-06'} };
  const sample = resolveAnnouncementArtworkText(artworkDraft, sampleVariables);
  const edge = artworkDraft.edge ?? 'bottom';
  function updateArtwork(patch: Partial<AnnouncementArtworkSettings>) {
    setUndo(prev=>[...prev.slice(-39),artworkDraft]);setRedo([]);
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
  const plain=renderBannerMessage(message,sampleVariables.values);
  const preview = direct ? validateAndRenderEmbedDraft({messageMode:'classic',draft:bannerPlainDraft(plain||(artwork?'\u200b':'')),senderMode:'bot' }) :
    selected && validateAndRenderEmbedDraft({ messageMode: selected.revision.messageMode,
    draft: selected.revision.payload, variables: { 'server.id': guildId, 'server.name': embeds?.guild.name ?? '',
      'event.type': kind, 'event.title': name, 'member.name': 'Aster Lin' }, senderMode: 'bot' });
  const messageIssue = preview && announcementMessageIssue(preview, artwork);
  const path = `/api/guilds/${encodeURIComponent(guildId)}/announcements`;
  async function uploadBackground(blob:Blob,filename:string) {
    if(adapter.mode==='fixture'){
      const id=crypto.randomUUID();const local=URL.createObjectURL(blob);setAssetUrls(prev=>({...prev,[id]:local}));return id;
    }
    const session=await adapter.getSession();
    const response=await fetch(path+'?'+new URLSearchParams({background:filename}),{method:'POST',credentials:'same-origin',
      headers:{'Content-Type':'image/png','X-CSRF-Token':session.csrfToken??''},body:blob});
    const answer=await response.json().catch(()=>null) as {id?:string;error?:string}|null;
    if(!response.ok||!answer?.id)throw new Error(answer?.error??'Background upload failed.');
    const local=URL.createObjectURL(blob);setAssetUrls(prev=>({...prev,[answer.id!]:local}));
    void adapter.getEmbedsWorkspace(guildId).then(setEmbeds).catch(()=>{});
    return answer.id;
  }
  async function previewCard() {
    if (!artworkSettings || adapter.mode === 'fixture' || previewing) return;
    setPreviewing(true); setArtPreviewError('');
    try {
      const session = await adapter.getSession();
      const reply = await fetch(path, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json',
          'X-CSRF-Token': session.csrfToken ?? '' }, body: JSON.stringify({ preview: true, name, kind, artwork: artworkSettings }),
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
    if ((!selected&&!direct) || !channel || !(name.trim()||setupDefault) || !preview || messageIssue || (artwork && !artworkSettings)) return;
    setWorking(true); setError('');
    try {
      const input = { name: name.trim()||bannerEvents[kind].title, kind, channelId, templateId: selected?.template.id, revisionId,
        inlineMessage:direct?message:undefined, defaultEvent:setupDefault, enabled:setupDefault?eventEnabled:true, keepDisabled:setupDefault&&!eventEnabled,
        waitForScreening: screening, artwork: artwork ? artworkSettings : null };
      if (adapter.mode === 'fixture') {
        const row = { id: editingId ?? (setupDefault?defaultBannerRuleId(kind):crypto.randomUUID()), name: input.name, kind, enabled: Number(input.enabled), channel_id: channelId,
          template_id: selected?.template.id, inline_message:direct?message:null, revision_id: revisionId, wait_for_screening: Number(screening),
          artwork_json: input.artwork ? JSON.stringify(input.artwork) : null };
        const next = setupDefault ? {...workspace??empty,eventRules:[row,...(workspace?.eventRules??[]).filter(r=>r.id!==row.id)]} :
          { ...workspace ?? empty, rules: [row, ...(workspace?.rules ?? []).filter(rule => rule.id !== row.id)] };
        localStorage.setItem(storageKey, JSON.stringify(next)); setWorkspace(next); setRulesPage(0);
      } else {
        const session = await adapter.getSession();
        const response = await fetch(path, { method: editingId ? 'PATCH' : 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json',
          'X-CSRF-Token': session.csrfToken ?? '' }, body: JSON.stringify(editingId ? { ...input, id: editingId } : input) });
        if (!response.ok) { const data = await response.json().catch(() => ({})) as { error?: string; message?: string }; throw new Error(data.message ?? data.error ?? `Could not publish (${response.status}).`); }
        if (rulesPage) setRulesPage(0);
        else await load(0, historyPage);
      }
      if(setupDefault)eventDrafts.current.delete(kind);
      setDirty(false); setReviewing(false); if(!setupDefault){setName('');setEditingId(null);}else setEditingId(editingId??defaultBannerRuleId(kind));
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
    const standard=rule.id===defaultBannerRuleId(kind)&&!duplicate;
    setSetupDefault(standard);setEventEnabled(Boolean(rule.enabled));setDirect(rule.inline_message!=null);setMessage(rule.inline_message??bannerEvents[kind].defaultMessage);
    setUndo([]);setRedo([]);
    setRevisionId(rule.revision_id); setScreening(rule.wait_for_screening === 1); setReviewing(false);
    let saved: AnnouncementArtworkSettings | null = null;
    try { saved = rule.artwork_json ? parseAnnouncementArtwork(JSON.parse(rule.artwork_json)) : null; } catch { /* Missing legacy artwork. */ }
    setArtwork(Boolean(saved)); setArtworkDraft(saved ?? defaultAnnouncementArtwork); setDirty(duplicate);
    nameField.current?.focus();
  }
    function selectEvent(event:typeof kind) {
    if(!advanced&&setupDefault&&kind===event)return;
    if(!advanced&&setupDefault&&dirty)eventDrafts.current.set(kind,{name,channelId,revisionId,artwork,design:artworkDraft,direct,message,screening,enabled:eventEnabled,id:editingId});
    setAdvanced(false);
    const draft=eventDrafts.current.get(event);
    if(draft){
      setKind(event);setSetupDefault(true);setName(draft.name);setChannelId(draft.channelId);setRevisionId(draft.revisionId);
      setArtwork(draft.artwork);setArtworkDraft(draft.design);setDirect(draft.direct);setMessage(draft.message);
      setScreening(draft.screening);setEventEnabled(draft.enabled);setEditingId(draft.id);setDirty(true);setReviewing(false);setUndo([]);setRedo([]);return;
    }
    const saved=workspace?.eventRules?.find(rule=>rule.kind===event);
    if(saved){editRule(saved);return;}
    setKind(event);setSetupDefault(true);setEventEnabled(false);setEditingId(null);setDirect(true);
    setMessage(bannerEvents[event].defaultMessage);setName(bannerEvents[event].title);setChannelId('');setRevisionId('');
    setArtwork(true);setArtworkDraft(newDesign);setDirty(false);setReviewing(false);setUndo([]);setRedo([]);
  }
  async function flipEvent(event:typeof kind) {
    const saved=workspace?.eventRules?.find(rule=>rule.kind===event);
    if(!saved){selectEvent(event);setEventEnabled(true);return;}
    setWorking(true);setError('');
    try{
      if(adapter.mode==='fixture'){
        const next={...workspace??empty,eventRules:(workspace?.eventRules??[]).map(row=>row.id===saved.id?{...row,enabled:saved.enabled?0:1}:row)};
        setWorkspace(next);localStorage.setItem(storageKey,JSON.stringify(next));
      }else{
        const session=await adapter.getSession();
        const result=await fetch(path,{method:'PATCH',credentials:'same-origin',headers:{'Content-Type':'application/json','X-CSRF-Token':session.csrfToken??''},
          body:JSON.stringify({id:saved.id,enabled:!saved.enabled,toggleOnly:true})});
        if(!result.ok){const detail=await result.json().catch(()=>null) as {error?:string}|null;throw new Error(detail?.error??'Could not change the announcement setting.');}
        await load(rulesPage,historyPage);
      }
      if(saved.kind===kind)setEventEnabled(!saved.enabled);
    }catch(e){setError(e instanceof Error?e.message:'Could not change announcement.');}finally{setWorking(false);}
  }
  function changeHistory(back:boolean){
    const value=(back?undo:redo).at(-1);
    if(!value)return;
    if(back){setUndo(prev=>prev.slice(0,-1));setRedo(prev=>[...prev,artworkDraft]);}
    else{setRedo(prev=>prev.slice(0,-1));setUndo(prev=>[...prev,artworkDraft]);}
    setArtworkDraft(value);setDirty(true);setReviewing(false);
  }
  const bgAsset=artworkDraft.backgroundImage;
  const bgImageUrl=bgAsset?(assetUrls[bgAsset.assetId]??embeds?.mediaAssets.find(a=>a.id===bgAsset.assetId)?.previewUrl??
    '/api/guilds/'+encodeURIComponent(guildId)+'/media/'+encodeURIComponent(bgAsset.assetId)+'/content'):undefined;
  if (!owner) return <section className="p-6"><h1 className="text-2xl font-semibold">Announcements</h1><p className="mt-3">Only the server owner can manage announcement rules.</p></section>;
  if (!workspace && !error) return <section className="flex flex-col gap-4 p-6" aria-label="Loading announcements"><Skeleton className="h-9 w-48" /><Skeleton className="h-48 w-full" /></section>;
  return <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 md:p-6">
    <header><h1 className="text-2xl font-semibold">Announcements</h1><p className="text-muted-foreground">Set up Welcome, Goodbye, Boost, and Ban messages. Saving does not post to Discord.</p></header>
    {adapter.mode === 'fixture' && <Alert><AlertDescription>Fixture preview: rules are saved in this browser only. No Discord messages are sent.</AlertDescription></Alert>}
    {error && <Alert role="alert"><AlertDescription>{error} <Button variant="outline" size="sm" onClick={() => refresh(n => n + 1)}>Retry</Button></AlertDescription></Alert>}
    {workspace && (!workspace.intakeEnabled || !workspace.dispatchEnabled) && <Alert><AlertDescription>Delivery is paused: {!workspace.intakeEnabled ? 'event intake is disabled. ' : ''}{!workspace.dispatchEnabled ? 'announcement dispatch is disabled.' : ''} Rules will not deliver until both are enabled.</AlertDescription></Alert>}
    <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4" aria-label="Announcement types">
      {(Object.keys(bannerEvents) as (keyof typeof bannerEvents)[]).map(event=>{
        const saved=workspace?.eventRules?.find(x=>x.kind===event);
        const checked=Boolean(saved?.enabled)||(setupDefault&&kind===event&&!saved&&eventEnabled);
        return <Card key={event} className={'py-1 '+(!advanced&&kind===event?'ring-foreground/40':'ring-border')}>
          <CardContent className="flex min-w-0 items-center justify-between gap-1 p-2.5 sm:gap-2 sm:p-3">
            <Button type="button" variant="ghost" size="sm" className="min-w-0 px-1 text-xs sm:text-sm" aria-pressed={!advanced&&kind===event} onClick={()=>selectEvent(event)}>{bannerEvents[event].title}</Button>
            <button type="button" aria-label={bannerEvents[event].title+' announcement'} role="switch" aria-checked={checked} disabled={working}
              className="relative h-5 w-9 shrink-0 rounded-full border border-border bg-muted aria-checked:bg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={()=>void flipEvent(event)}><span className={'absolute top-0.5 size-3.5 rounded-full '+(checked?'right-0.5 bg-primary-foreground':'left-0.5 bg-muted-foreground')}/></button>
          </CardContent>
        </Card>;
      })}
    </div>
    <Button className="self-start" type="button" variant="ghost" aria-expanded={advanced} onClick={()=>{
      if(advanced)selectEvent(kind);
      else {setAdvanced(true);setSetupDefault(false);setDirect(false);setEditingId(null);setName('');}
    }}>{advanced?'Back to announcement types':'Advanced rules'}</Button>
    <Card className="overflow-visible"><CardHeader><CardTitle>{advanced?(editingId?'Edit announcement rule':'New announcement rule'):bannerEvents[kind].title+' announcement'}</CardTitle>
      <CardDescription>{advanced?'Create additional conditions using a separate rule.':'Configure this event’s destination, message and banner. Saving does not post to Discord.'}</CardDescription></CardHeader><CardContent className="flex min-w-0 flex-col gap-4">
      {advanced&&<div className="grid gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1 text-sm">Rule name<Input ref={nameField} value={name} maxLength={100} onChange={e => { setName(e.target.value); setDirty(true); setReviewing(false); }} /></label>
      <label className="flex flex-col gap-1 text-sm">Event<select className={fields} value={kind} onChange={e => { setKind(e.target.value as typeof kind); setDirty(true); setReviewing(false); }}><option value="join">Join</option><option value="leave">Leave</option><option value="ban">Ban</option><option value="boost">Boost</option></select></label>
      </div>}
      <label className="flex flex-col gap-1 text-sm">Destination<select className={fields} value={channelId} onChange={e => { setChannelId(e.target.value); setDirty(true); setReviewing(false); }}><option value="">Choose a channel</option>{embeds?.availableChannels.filter(c => !c.isThread && c.botCanSend).map(c => <option key={c.id} value={c.id}>#{c.name}</option>)}</select></label>
      {kind === 'ban' && <p className="text-sm text-muted-foreground">Ban announcements require a channel that explicitly denies View Channel to @everyone. The server verifies this when publishing.</p>}
      <label className="flex flex-col gap-1 text-sm">Message style<select className={fields} value={direct?'direct':'template'}
        onChange={e=>{setDirect(e.target.value==='direct');setDirty(true);setReviewing(false);}}><option value="direct">Write a message</option><option value="template">Use an Embed Studio template</option></select></label>
      {direct?<div className="grid gap-2"><label className="grid gap-1 text-sm">Message text
        <textarea className={fields+' min-h-24 resize-y'} maxLength={2000} value={message} onChange={e=>{setMessage(e.target.value);setDirty(true);setReviewing(false);}}/></label>
        <BannerVariablePicker message onInsert={token=>{setMessage(x=>(x+token).slice(0,2000));setDirty(true);setReviewing(false);}}/>
      </div>:<><label className="flex flex-col gap-1 text-sm">Published message revision<select className={fields} value={revisionId} onChange={e => { setRevisionId(e.target.value); setDirty(true); setReviewing(false); }}><option value="">Choose a revision</option>{choices.map(c => <option key={c.revision.id} value={c.revision.id}>{c.template.name} · v{c.revision.version} · {c.revision.messageMode}</option>)}</select></label>
      <p className="text-sm text-muted-foreground">{choices.length===0?'Publish a message revision first. ':''}<a className="underline" href={'/app/servers/'+encodeURIComponent(guildId)+'/embeds'}>Open Embed Studio</a> to edit embeds, buttons, and Components V2.</p></>}
      {kind === 'join' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={screening} onChange={e => { setScreening(e.target.checked); setDirty(true); setReviewing(false); }} /> Wait until membership screening is complete</label>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={artwork} onChange={e => { setArtwork(e.target.checked); setDirty(true); setReviewing(false); }} /> Attach a generated card</label>
      {artwork && <fieldset className="grid min-w-0 gap-5 rounded-md border p-3 lg:grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)]">
        <legend className="px-1 text-sm font-medium">Banner Studio</legend>
        <div className="grid min-w-0 content-start gap-3 sm:grid-cols-2">
        <BannerDesignControls value={artworkDraft} patch={updateArtwork} assets={embeds?.mediaAssets??[]} upload={uploadBackground}/>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="button" variant="outline" size="sm" disabled={!undo.length} onClick={()=>changeHistory(true)}>Undo</Button>
          <Button type="button" variant="outline" size="sm" disabled={!redo.length} onClick={()=>changeHistory(false)}>Redo</Button>
        </div>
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
            {<label className="flex flex-col gap-1 text-sm">Card position
              <select className={fields} value={artworkDraft.placement ?? 'below'}
                onChange={e => updateArtwork({ placement: e.target.value as AnnouncementArtworkSettings['placement'] })}>
                <option value="above">Above message</option><option value="below">Attachment below message</option><option value="auto">Automatic</option>{selected?.revision.messageMode!=='components_v2'&&<option value="embed">Inside an embed</option>}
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
              <div className="sm:col-span-2"><BannerVariablePicker onInsert={token=>updateArtwork({title:((artworkDraft.title??'')+token).slice(0,120)})}/></div>
              <p className="break-words text-xs text-muted-foreground sm:col-span-2">
                Use {['{member.name}', '{server.name}', '{event.title}'].map((token, i) => <span key={token}>{i > 0 && ', '}<code>{token}</code></span>)}. Leave a line empty to hide it.
              </p>
            </>}
            </>}
          </div>
        </details>
        <AnnouncementLayerEditor layers={artworkDraft.layers} foreground={artworkDraft.foreground} accent={artworkDraft.accent}
          onChange={layers => updateArtwork({ layers })} media={embeds?.mediaAssets??[]} />
        {!artworkSettings && <p role="alert" className="text-sm text-destructive sm:col-span-2">
          Check card layers, text variables, and dimensions (320x180 to 1200x600, up to 600,000 pixels).</p>}
        </div>
        <div className="min-w-0 lg:sticky lg:top-4 lg:self-start">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <p className="text-xs text-muted-foreground">Card preview · sample member</p>
            {adapter.mode !== 'fixture' && <Button type="button" size="sm" variant="outline" disabled={!artworkSettings || previewing}
              onClick={() => void previewCard()}>{previewing ? 'Generating…' : 'Render preview'}</Button>}
          </div>
          <div className="mb-2 flex flex-wrap items-center gap-1" aria-label="Preview zoom">
            <Button type="button" variant="ghost" size="sm" disabled={zoom<=50} onClick={()=>setZoom(v=>v-25)} aria-label="Zoom out">−</Button>
            <Button type="button" variant="outline" size="sm" onClick={()=>setZoom(100)}>{zoom===100?'Fit':zoom+'% · Fit'}</Button>
            <Button type="button" variant="ghost" size="sm" disabled={zoom>=225} onClick={()=>setZoom(v=>v+25)} aria-label="Zoom in">+</Button>
          </div>
          {artPreviewError && <p className="mb-2 text-xs text-destructive" role="alert">{artPreviewError}</p>}
          <div className="min-w-0 overflow-x-auto rounded-md"><div style={{width:zoom+'%'}}>
          {imagePreview?.key === artworkPreviewKey ? <div>
            <img src={imagePreview.url} alt="Sample announcement card" className="max-w-full rounded-md" />
            <p className="mt-1 text-xs text-muted-foreground">Rendered as {imagePreview.mime === 'image/webp' ? 'WebP' : 'PNG'}.</p>
          </div> : <div className="relative [container-type:inline-size] flex min-h-28 w-full max-w-xl flex-wrap items-center justify-center gap-3 overflow-hidden rounded-md border-solid p-4"
            style={{ ...announcementBackgroundPreview(artworkSettings ?? defaultAnnouncementArtwork),
              borderRadius:artworkDraft.canvasRadius?(artworkDraft.canvasRadius/artworkDraft.width*100)+'cqw':undefined,
              color: artworkDraft.foreground, borderColor: artworkDraft.accent,
              borderWidth: edge === 'frame' ? '3px' : edge === 'top' ? '3px 0 0' : edge === 'bottom' ? '0 0 3px' : 0,
              aspectRatio: artworkSettings ? artworkSettings.width + ' / ' + artworkSettings.height : undefined,
              flexDirection: artworkDraft.layout === 'centered' ? 'column' : artworkDraft.layout === 'right' ? 'row-reverse' : 'row' }}>
            {bgImageUrl&&bgAsset&&<><img src={bgImageUrl} alt="" className="pointer-events-none absolute inset-0 size-full" style={{
              objectFit:bgAsset.fit==='stretch'?'fill':bgAsset.fit,objectPosition:bgAsset.focalX+'% '+bgAsset.focalY+'%',opacity:bgAsset.opacity/100,
              transform:'scale('+(bgAsset.zoom/100)+') rotate('+bgAsset.rotation+'deg)',borderRadius:bgAsset.radius?bgAsset.radius/artworkDraft.width*100+'cqw':undefined}}/>
              <span className="pointer-events-none absolute inset-0" style={{background:bgAsset.overlayColor,opacity:bgAsset.overlayOpacity/100}}/></>}
            {artworkDraft.layers ? <AnnouncementLayerPreview layers={artworkDraft.layers} variables={sampleVariables} avatarUrl={avatarUrl} canvasWidth={artworkDraft.width}
              imageFor={id=>assetUrls[id]?? '/api/guilds/'+encodeURIComponent(guildId)+'/media/'+encodeURIComponent(id)+'/content'}
              onMove={(index,x,y)=>updateArtwork({layers:artworkDraft.layers!.map((item,i)=>i===index?{...item,x,y}:item)})}/> : <>
            {artworkDraft.layout !== 'text-only' && artworkDraft.badge !== 'hidden' && <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-full font-semibold" style={{ background: artworkDraft.accent, borderRadius: artworkDraft.badge === 'square' ? 0 : undefined }}>{avatarUrl&&artworkDraft.avatar?<img className="size-full object-cover" style={{borderRadius:artworkDraft.avatar.radius+'px'}} src={avatarUrl} alt=""/>:'AL'}</span>}
            <div className="relative min-w-0 flex-1 break-words" style={{ textAlign: announcementTextAlignment(artworkDraft), fontSize: artworkDraft.textSize === 'small' ? '0.875rem' : artworkDraft.textSize === 'large' ? '1.25rem' : undefined }}>
              {sample.title && <p className="font-semibold">{sample.title}</p>}
              {sample.subtitle && <p className="text-[0.875em]">{sample.subtitle}</p>}</div>
            </>}
          </div>}
          </div></div>
        </div>
      </fieldset>}
      {dirty && <p className="text-sm">Unsaved changes</p>}
      {preview && <div className="rounded-md border p-3"><p className="font-medium">Message preview · sample event</p><p className="whitespace-pre-wrap text-sm">{preview.rendered.content || '(No message text)'}</p><p className="text-sm text-muted-foreground">{preview.rendered.embeds.length} embeds · {preview.valid ? 'Valid for preview' : 'Message has validation errors'} · mentions disabled</p></div>}
      {messageIssue && <p role="alert" className="text-sm">{messageIssue}</p>}
      {reviewing && advanced ? <div className="flex flex-col items-start gap-3 rounded-md border p-3"><p>Save {bannerEvents[kind].title} to #{channel?.name}? {selected&&!direct ? 'Uses '+selected.template.name+' v'+selected.revision.version+'. ' : ''} {artwork ? 'A generated ' + (artworkFormat === 'png' ? 'PNG' : 'WebP') + ' will be attached. ' : ''}Mentions are disabled. Publishing does not send a message.</p><div className="flex flex-wrap gap-2"><Button onClick={() => void publish()} disabled={working}>Confirm publish</Button><Button variant="outline" onClick={() => setReviewing(false)}>Back</Button></div></div> : <Button className="self-start" disabled={(!name.trim()&&!setupDefault) || !channel || (!selected&&!direct) || !preview || Boolean(messageIssue) || (artwork && !artworkSettings)} onClick={() => advanced?setReviewing(true):void publish()}>{advanced?'Review rule':'Save announcement'}</Button>}
      {editingId && <Button variant="ghost" className="self-start" disabled={working}
        onClick={() => { setEditingId(null); setReviewing(false); setDirty(false); setName(''); setChannelId(''); setRevisionId(''); setArtworkDraft(defaultAnnouncementArtwork); setArtwork(true); }}>Cancel editing</Button>}
    </CardContent></Card>
    {advanced&&<Card><CardHeader><CardTitle>Published rules</CardTitle></CardHeader><CardContent className="flex flex-col gap-3">{workspace?.rules.length ? (adapter.mode === 'fixture' ? workspace.rules.slice(rulesPage * 20, rulesPage * 20 + 20) : workspace.rules).map(rule => <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3" key={rule.id}><div><p className="font-medium">{rule.name} · {rule.kind}</p><p className="text-sm text-muted-foreground">{rule.enabled ? 'Enabled' : 'Disabled'} · Channel {rule.channel_id} · Revision {rule.revision_id}</p></div><div className="flex flex-wrap gap-1.5"><Button variant="outline" size="sm" disabled={working} onClick={() => editRule(rule)}>
      {rule.enabled === 1 ? 'Edit' : 'Edit & enable'}</Button><Button variant="outline" size="sm" disabled={working} onClick={() => editRule(rule, true)}>Duplicate</Button>{rule.enabled === 1 && <Button variant="outline" size="sm" disabled={working}
        onClick={() => void disable(rule.id)}>Disable</Button>}</div></div>) : <p className="text-muted-foreground">{rulesPage === 0 ? 'No published rules yet.' : 'No published rules on this page.'}</p>}
      <Pages label="Rules" busy={working || paging} page={rulesPage} setPage={setRulesPage} more={adapter.mode === 'fixture' ?
        (workspace?.rules.length ?? 0) > (rulesPage + 1) * 20 : Boolean(workspace?.moreRules)} />
    </CardContent></Card>}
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

