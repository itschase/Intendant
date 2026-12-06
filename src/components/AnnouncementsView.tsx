import { BannerDesignControls, BannerVariablePicker } from './BannerDesignControls';
import { bannerPhotoPreviewStyle, bannerTypePreviewStyle } from '@/lib/banner-preview';
import { bannerEvents, defaultBannerRuleId, isBannerEvent, type BannerEvent, bannerTextDefaults, photoDefaults } from '../../shared/announcement-design';
import { AnnouncementMessageBuilder } from './AnnouncementMessageBuilder';
import { announcementComposerIssue, defaultAnnouncementMessage, validateAnnouncementMessage, type AnnouncementMessage } from '../../shared/announcement-message';
import { AnnouncementLayerEditor, AnnouncementLayerPreview } from './AnnouncementLayerEditor';
import { PaletteLibrary } from '@/components/PaletteLibrary';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EmbedsWorkspaceResponse, DestinationChannelOption } from '../../shared/types';
import { announcementBackgroundPreview, announcementTextAlignment, defaultAnnouncementArtwork, parseAnnouncementArtwork, resolveAnnouncementArtworkText, type AnnouncementArtworkSettings } from '../../shared/announcement-artwork';
import type { IntendantAdapter } from '@/lib/data-adapter';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { IconBan, IconBolt, IconDoorEnter, IconDoorExit } from '@tabler/icons-react';

type SavedEvent = { id: string; name: string; kind: BannerEvent; enabled: number; channel_id: string; wait_for_screening: number; message?: AnnouncementMessage; inline_message?: string | null; artwork_json?: string | null; disabled_artwork?: AnnouncementArtworkSettings | null };
type Delivery = { rule_id: string; event_key: string; channel_id: string; status: string; error_code: string | null; discord_message_id: string | null; queued_at: number };
type Workspace = { eventRules?: SavedEvent[]; recentDeliveries: Delivery[]; intakeEnabled: boolean; dispatchEnabled: boolean; moreDeliveries?: boolean };
type AnnouncementResources = Pick<EmbedsWorkspaceResponse,'mediaAssets'|'channelsStatus'|'channelsNote'> & {
  guild:{id:string;name:string}; availableChannels:(DestinationChannelOption & {privateForEveryone?:boolean})[];
};
type Props = { guildId: string; adapter: IntendantAdapter; owner: boolean };
type Draft = { enabled: boolean; channelId: string; message: AnnouncementMessage; artwork: boolean; design: AnnouncementArtworkSettings };
const empty: Workspace = { eventRules: [], recentDeliveries: [], intakeEnabled: false, dispatchEnabled: false };
const fields = 'min-h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm';
const eventInfo = {
  join: { icon: IconDoorEnter, label: 'Welcome', description: 'Greet a member when they join the server.' },
  leave: { icon: IconDoorExit, label: 'Goodbye', description: 'Post a message when a member leaves the server.' },
  boost: { icon: IconBolt, label: 'Boost', description: 'Thank a member when they start boosting the server.' },
  ban: { icon: IconBan, label: 'Ban', description: 'Notify moderators when a member is banned.' },
} as const;
const newDesign: AnnouncementArtworkSettings = {...defaultAnnouncementArtwork, placement:'auto', avatar:{...photoDefaults,radius:100},titleStyle:bannerTextDefaults,subtitleStyle:{...bannerTextDefaults,fontSize:21,fontWeight:400}};

function fromSaved(kind: BannerEvent, saved?: SavedEvent): Draft {
  let design: AnnouncementArtworkSettings | null = null;
  try { if (saved?.artwork_json) design = parseAnnouncementArtwork(JSON.parse(saved.artwork_json)); } catch { /* Invalid historical image. */ }
  const message = saved?.message ?? defaultAnnouncementMessage(kind);
  return { enabled: Boolean(saved?.enabled), channelId: saved?.channel_id ?? '', artwork: saved ? Boolean(design) : false,
    design: design ?? saved?.disabled_artwork ?? newDesign, message: saved?.inline_message != null && !saved.message ? {...message,draft:{...message.draft,content:saved.inline_message}} : message };
}

export function AnnouncementsView({ guildId, adapter, owner }: Props) {
  const tabKey = 'intendant:announcement-tab:' + guildId;
  const [kind, setKind] = useState<BannerEvent>(() => { try { const key = sessionStorage.getItem(tabKey); return isBannerEvent(key) ? key : 'join'; } catch { return 'join'; } });
  const [historyPage, setHistoryPage] = useState(0);
  const [workspace, setWorkspace] = useState<Workspace>();
  const [resources, setResources] = useState<AnnouncementResources>();
  const [drafts, setDrafts] = useState<Partial<Record<BannerEvent, Draft>>>({});
  const [artHistory, setArtHistory] = useState<Partial<Record<BannerEvent,{undo:AnnouncementArtworkSettings[];redo:AnnouncementArtworkSettings[]}>>>({});
  const [paging, setPaging] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [channelError, setChannelError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [notice, setNotice] = useState('');
  const [working, setWorking] = useState(false);
  const [revision, refresh] = useState(0);
  const [avatarUrl,setAvatarUrl]=useState<string>();
  const [assetUrls,setAssetUrls]=useState<Record<string,string>>({});
  const localUrls = useRef<string[]>([]);
  useEffect(() => () => { localUrls.current.forEach(url => URL.revokeObjectURL(url)); localUrls.current = []; }, []);
  const [imagePreview, setImagePreview] = useState<{ url: string; key: string; mime: string }>();
  const [previewing, setPreviewing] = useState(false);
  const [zoom,setZoom]=useState(100);
  const [artPreviewError, setArtPreviewError] = useState('');
  const storageKey = 'intendant:fixture:announcements:' + guildId;
  const path = '/api/guilds/' + encodeURIComponent(guildId) + '/announcements';
  const saved = workspace?.eventRules?.find(row => row.kind === kind);
  const baseline = useMemo(() => fromSaved(kind, saved), [kind, saved]);
  const draft = drafts[kind] ?? baseline;
  const { artwork, design: artworkDraft, channelId, message } = draft;
  const name = bannerEvents[kind].title;
  const dirty = Boolean(drafts[kind] && JSON.stringify(drafts[kind]) !== JSON.stringify(baseline));
  const anyDirty = (Object.keys(drafts) as BannerEvent[]).some(key => JSON.stringify(drafts[key]) !== JSON.stringify(fromSaved(key,workspace?.eventRules?.find(row=>row.kind===key))));
  const undo = artHistory[kind]?.undo ?? [], redo = artHistory[kind]?.redo ?? [];
  const artworkPreviewKey = JSON.stringify([kind, artworkDraft]);
  useEffect(() => () => { if (imagePreview) URL.revokeObjectURL(imagePreview.url); }, [imagePreview]);
  const artworkSettings = parseAnnouncementArtwork(artworkDraft);
  const artworkFormat = artworkDraft.format ?? 'webp';
  const sampleVariables = { rule: name, member: 'Aster Lin', server: resources?.guild.name ?? 'Example server',
    values:{'member.name':'Aster Lin','member.username':'aster','member.id':'100000000000000001','member.mention':'@Aster Lin',
      'server.name':resources?.guild.name??'Example server','server.id':guildId,'server.members':'125','server.members.ordinal':'125th','server.boosts':'8',
      'event.title':name,'event.type':kind,'event.date':'2026-12-06','event.timestamp':'2026-12-06T18:00:00.000Z'} };
  const sample = resolveAnnouncementArtworkText(artworkDraft, sampleVariables);
  const edge = artworkDraft.edge ?? 'bottom';
  const avatarDiameter=2*Math.floor(Math.min(artworkDraft.height*(artworkDraft.layout==='centered'?.15:.25),artworkDraft.width*.12));
  const avatarSize=(avatarDiameter/Math.max(1,artworkDraft.width)*100)+'cqw';
  function update(patch: Partial<Draft>) {
    setDrafts(current => ({ ...current, [kind]: { ...(current[kind] ?? baseline), ...patch } }));
    setNotice('');
    setSaveError('');
  }
  function updateArtwork(patch: Partial<AnnouncementArtworkSettings>) {
    setArtHistory(current => ({...current,[kind]:{undo:[...undo.slice(-39),artworkDraft],redo:[]}}));
    update({ design: {...artworkDraft,...patch} });
  }
  function changeHistory(back: boolean) {
    const value = (back ? undo : redo).at(-1);
    if (!value) return;
    setArtHistory(current => ({...current,[kind]:back ? { undo:undo.slice(0,-1), redo:[...redo,artworkDraft] } : { undo:[...undo,artworkDraft], redo:redo.slice(0,-1) }}));
    update({ design:value });
  }
  function reset() {
    setDrafts(current => { const next={...current}; delete next[kind]; return next; });
    setArtHistory(current => { const next={...current}; delete next[kind]; return next; });
    setSaveError('');
    setNotice('');
  }
  function selectEvent(event: string) {
    if (!isBannerEvent(event) || event === kind || working) return;
    setKind(event); setNotice(''); setSaveError(''); setArtPreviewError(''); setZoom(100);
    try { sessionStorage.setItem(tabKey,event); } catch { /* Selection still works. */ }
  }
  useEffect(() => {
    if (!owner) return;
    let current=true;
    void adapter.getSession().then(({user}) => {
      if(!current || !user || !/^\d{17,20}$/.test(user.id)) return;
      setAvatarUrl(user.avatarHash && /^(?:a_)?[a-f0-9]{32}$/i.test(user.avatarHash)
        ? 'https://cdn.discordapp.com/avatars/'+user.id+'/'+user.avatarHash+'.png?size=128'
        : 'https://cdn.discordapp.com/embed/avatars/'+Number((BigInt(user.id)>>22n)%6n)+'.png');
    }).catch(() => {});
    return () => { current=false; };
  }, [adapter, owner]);
  const load = useCallback(async (requestedHistory: number, current: () => boolean) => {
    if (!owner || !current()) return;
    setLoadError(''); setPaging(true);
    try {
      let result: Workspace;
      if (adapter.mode === 'fixture') {
        try { result = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Workspace ?? empty; } catch { result = empty; }
      } else {
        const response = await fetch(path+'?'+new URLSearchParams({ historyOffset:String(requestedHistory*20) }), { credentials:'same-origin' });
        if (!response.ok) {
          const data = await response.json().catch(() => ({})) as { error?: string; message?: string };
          throw new Error(data.message ?? data.error ?? 'Could not load announcements ('+response.status+').');
        }
        result = await response.json() as Workspace;
      }
      if (current()) setWorkspace(result);
    } catch (err) {
      if (current()) setLoadError(err instanceof Error ? err.message : 'Could not load announcements.');
    } finally { if (current()) setPaging(false); }
  }, [adapter.mode, owner, path, storageKey]);
  useEffect(() => {
    let current=true;
    void Promise.resolve().then(() => load(historyPage, () => current));
    return () => { current=false; };
  }, [load,revision,historyPage]);
  const loadResources=useCallback(async ():Promise<AnnouncementResources>=>{
    if(adapter.mode==='fixture') return adapter.getEmbedsWorkspace(guildId);
    const result=await fetch(path+'?resources=1',{credentials:'same-origin'});
    if(!result.ok)throw new Error('Could not load Discord channels or uploaded images.');
    return await result.json() as AnnouncementResources;
  },[adapter,guildId,path]);
  useEffect(() => {
    if (!owner) return;
    let current=true;
    void loadResources().then(value=>{if(current){setResources(value);setChannelError('');}},
      ()=>{if(current)setChannelError('Could not load Discord channels or uploaded images.');});
    return () => {current=false;};
  }, [loadResources,owner,revision]);
  useEffect(() => {
    if (!anyDirty) return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();};
    window.addEventListener('beforeunload',warn);
    return () => window.removeEventListener('beforeunload',warn);
  },[anyDirty]);
  const channels = (resources?.availableChannels ?? []).filter(c => !c.isThread && c.botCanSend);
  const destinations=kind==='ban'?channels.filter(c=>c.privateForEveryone!==false):channels;
  const channel = destinations.find(c => c.id === channelId);
  const preview = validateAnnouncementMessage(message,sampleVariables.values,artwork);
  const copySources=(Object.keys(eventInfo) as BannerEvent[]).filter(key=>key!==kind && workspace?.eventRules?.some(row=>row.kind===key && (row.artwork_json || row.disabled_artwork)));
  const messageIssue = announcementComposerIssue(preview,artwork);
  const channelIssue = !channel ? 'Choose a Discord channel.' : artwork && !channel.botCanAttach ? 'Intendant cannot attach images in this channel.' :
    preview.rendered.embeds.length && !channel.botCanEmbed ? 'Intendant cannot send embeds in this channel.' : '';
  const disableOnly = Boolean(saved?.enabled && !draft.enabled && channelId === baseline.channelId && artwork === baseline.artwork &&
    JSON.stringify(message) === JSON.stringify(baseline.message) && JSON.stringify(artworkDraft) === JSON.stringify(baseline.design));
  const canSave = Boolean(workspace && dirty && !working && (disableOnly || (!channelIssue && !messageIssue && (!artwork || artworkSettings))));
  async function uploadBackground(blob: Blob, filename:string) {
    if (adapter.mode === 'fixture') {
      const id=crypto.randomUUID(), local=URL.createObjectURL(blob);
      localUrls.current.push(local); setAssetUrls(prev=>({...prev,[id]:local})); return id;
    }
    const session=await adapter.getSession();
    const response=await fetch(path+'?'+new URLSearchParams({background:filename}),{method:'POST',credentials:'same-origin',
      headers:{'Content-Type':'image/png','X-CSRF-Token':session.csrfToken??''},body:blob});
    const answer=await response.json().catch(()=>null) as {id?:string;error?:string}|null;
    if(!response.ok||!answer?.id)throw new Error(answer?.error??'Background upload failed.');
    const id=answer.id, local=URL.createObjectURL(blob);
    localUrls.current.push(local); setAssetUrls(prev=>({...prev,[id]:local}));
    void loadResources().then(setResources).catch(()=>{});
    return id;
  }
  async function previewCard() {
    if (!artworkSettings || adapter.mode==='fixture' || previewing) return;
    setPreviewing(true); setArtPreviewError('');
    try {
      const session=await adapter.getSession();
      const reply=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-CSRF-Token':session.csrfToken??''},
        body:JSON.stringify({preview:true,name,kind,artwork:artworkSettings})});
      if(!reply.ok){const data=await reply.json().catch(()=>({})) as {error?:string};throw new Error(data.error||'Could not generate this preview.');}
      const blob=await reply.blob();
      if(!['image/webp','image/png'].includes(blob.type))throw new Error('The preview did not return an image.');
      setImagePreview({url:URL.createObjectURL(blob),key:artworkPreviewKey,mime:blob.type});
    }catch(err){setArtPreviewError(err instanceof Error?err.message:'Could not generate this preview.');}finally{setPreviewing(false);}
  }
  async function save() {
    if (!canSave) return;
    setWorking(true); setNotice(''); setSaveError('');
    try {
      const input={name,kind,channelId,message,defaultEvent:true,enabled:draft.enabled,waitForScreening:saved?.wait_for_screening===1,
        artwork:artwork?artworkSettings:null, disabledArtwork:!artwork?artworkSettings:null};
      const id=saved?.id??defaultBannerRuleId(kind);
      if(adapter.mode!=='fixture'){
        const session=await adapter.getSession();
        const body=disableOnly?{id,enabled:false,toggleOnly:true}:saved?{...input,id}:input;
        const response=await fetch(path,{method:saved?'PATCH':'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-CSRF-Token':session.csrfToken??''},
          body:JSON.stringify(body)});
        if(!response.ok){const data=await response.json().catch(()=>({})) as {error?:string;message?:string};throw new Error(data.message??data.error??'Could not save ('+response.status+').');}
      }
      const row:SavedEvent=disableOnly&&saved?{...saved,enabled:0}:{id,name,kind,enabled:Number(input.enabled),channel_id:channelId,
        wait_for_screening:Number(input.waitForScreening), message, artwork_json:input.artwork?JSON.stringify(input.artwork):null,disabled_artwork:input.disabledArtwork};
      const next={...workspace??empty,eventRules:[row,...(workspace?.eventRules??[]).filter(item=>item.kind!==kind)]};
      if(adapter.mode==='fixture')localStorage.setItem(storageKey,JSON.stringify(next));
      setWorkspace(next);
      reset();
      setNotice(name+' saved. No message was sent.');
    }catch(err){setSaveError(err instanceof Error?err.message:'Could not save the announcement.');}finally{setWorking(false);}
  }
  const bgAsset=artworkDraft.backgroundImage;
  const bgImageUrl=bgAsset?(assetUrls[bgAsset.assetId]??resources?.mediaAssets.find(a=>a.id===bgAsset.assetId)?.previewUrl??
    '/api/guilds/'+encodeURIComponent(guildId)+'/media/'+encodeURIComponent(bgAsset.assetId)+'/content'):undefined;
  if (!owner) return <section className="p-6"><h1 className="text-2xl font-semibold">Announcements</h1><p className="mt-3">Only the server owner can manage announcements.</p></section>;
  return <main className="mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-5 p-4 md:p-6">
    <header className="flex flex-col gap-1"><h1 className="text-2xl font-semibold tracking-tight">Announcements</h1><p className="text-sm text-muted-foreground">Automatic Discord messages for member events.</p></header>
    {(loadError || channelError) && <Alert role="alert"><AlertDescription className="flex flex-wrap items-center gap-2">{loadError || channelError}<Button variant="outline" size="sm" onClick={() => refresh(n => n + 1)}>Retry</Button></AlertDescription></Alert>}
    {workspace && (!workspace.intakeEnabled || !workspace.dispatchEnabled) && <p className="rounded-md border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground"><span className="font-medium text-foreground">Delivery paused.</span> You can save and preview announcements without posting to Discord.</p>}
    {!workspace ? !loadError && <section className="grid gap-4" aria-label="Loading announcements"><Skeleton className="h-10 w-full" /><Skeleton className="h-48 w-full" /></section> :
    <Tabs value={kind} onValueChange={selectEvent} className="w-full min-w-0 gap-4">
      <TabsList aria-label="Announcement types" variant="line" className="grid h-auto w-full max-w-full grid-cols-4 border-b px-0 pb-1">
        {(Object.keys(eventInfo) as BannerEvent[]).map(event=>{
          const info=eventInfo[event], Icon=info.icon, row=workspace.eventRules?.find(item=>item.kind===event);
          const changed=drafts[event] && JSON.stringify(drafts[event])!==JSON.stringify(fromSaved(event,row));
          return <TabsTrigger key={event} value={event} aria-label={info.label} aria-describedby={changed ? 'unsaved-'+event : undefined} disabled={working} className="min-w-0 gap-1 py-2 text-xs sm:gap-2 sm:text-sm">
            <Icon className="hidden sm:block"/><span>{info.label}</span>
            {changed && <><span aria-hidden="true" title="Unsaved changes" className="size-1.5 shrink-0 rounded-full bg-current"/><span id={'unsaved-'+event} className="sr-only">Unsaved changes</span></>}
          </TabsTrigger>;
        })}
      </TabsList>
      <TabsContent key={kind} value={kind} className="grid min-w-0 gap-4">
        <Card><CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5"><CardTitle>{eventInfo[kind].label} announcement</CardTitle><CardDescription>{eventInfo[kind].description}</CardDescription></div>
          <label className="flex select-none items-center gap-2 text-sm font-medium">
            <Switch className="rounded-full [&_[data-slot=switch-thumb]]:rounded-full [&_[data-slot=switch-thumb]]:data-[state=checked]:translate-x-3" aria-label={eventInfo[kind].label+' announcement'} checked={draft.enabled} disabled={working} onCheckedChange={checked=>update({enabled:checked})}/>
            {draft.enabled?'On':'Off'}
          </label>
        </CardHeader><CardContent className="grid gap-2">
          <label className="grid max-w-xl gap-1.5 text-sm font-medium">Destination
            <select aria-label="Destination" className={fields} disabled={!resources||resources.channelsStatus!=='available'||working} value={channelId} onChange={e=>update({channelId:e.target.value})}>
              <option value="">{resources?.channelsStatus==='available'?(destinations.length?'Choose a channel':kind==='ban'?'No eligible private channels':'No writable channels'):resources?'Channels unavailable':'Loading channels…'}</option>
              {channelId&&!channel&&<option value={channelId}>Previously selected channel (unavailable)</option>}
              {destinations.map(c=><option key={c.id} value={c.id}>#{c.name}</option>)}
            </select>
          </label>
          {resources && resources.channelsStatus!=='available' && <p className="text-xs text-muted-foreground">{resources.channelsNote || 'Discord channels are not available.'}</p>}
          {kind==='ban' && <p className="text-xs text-muted-foreground">Choose a private moderation channel that hides messages from @everyone.</p>}
          {channel && channelIssue && <p role="alert" className="text-xs text-destructive">{channelIssue}</p>}
        </CardContent></Card>
        <Card className="overflow-visible"><CardHeader><CardTitle>Message</CardTitle></CardHeader>
          <CardContent className="min-w-0"><fieldset disabled={working} className="min-w-0"><AnnouncementMessageBuilder value={message} onChange={next=>update({message:next})} variables={sampleVariables.values} hasArtwork={artwork} mediaAssets={resources?.mediaAssets} bannerPreviewUrl={artwork && imagePreview?.key===artworkPreviewKey ? imagePreview.url : undefined}/></fieldset></CardContent>
        </Card>
        <Card className="overflow-visible"><CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5"><CardTitle>Banner</CardTitle><CardDescription>Add a generated image with the member’s Discord profile photo.</CardDescription></div>
          <label className="flex items-center gap-2 text-sm"><Switch className="rounded-full [&_[data-slot=switch-thumb]]:rounded-full [&_[data-slot=switch-thumb]]:data-[state=checked]:translate-x-3" aria-label="Attach a generated banner" checked={artwork} disabled={working} onCheckedChange={checked=>update({artwork:checked})}/>{artwork?'On':'Off'}</label>
        </CardHeader>
        <CardContent className={artwork?'min-w-0':'hidden'}>

      {artwork && <fieldset disabled={working} className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <legend className="sr-only">Banner editor</legend>
        <div className="order-2 grid min-w-0 content-start gap-3 sm:grid-cols-2 xl:order-1">
        <div className="grid min-w-0 gap-3 rounded-md border border-border p-3 sm:col-span-2 sm:grid-cols-2">
          <label className="grid gap-1.5 text-xs font-medium">Canvas preset
            <select value={artworkDraft.width+'x'+artworkDraft.height} className={fields} onChange={e=>{const [width,height]=e.target.value.split('x').map(Number); if(width&&height)updateArtwork({width,height});}}>
              <option value={artworkDraft.width+'x'+artworkDraft.height}>Current · {artworkDraft.width} × {artworkDraft.height}</option>
              {[[960,320,'Wide'],[900,450,'Standard'],[800,450,'Landscape'],[560,560,'Square']].filter(([w,h])=>w!==artworkDraft.width||h!==artworkDraft.height).map(([w,h,label]) => <option key={w+'x'+h} value={w+'x'+h}>{label} · {w} × {h}</option>)}
            </select>
          </label>
          <label className="grid gap-1.5 text-xs font-medium">Reuse a saved design
            <select value="" className={fields} disabled={!copySources.length} onChange={e=>{const source=e.target.value; if(!isBannerEvent(source))return; const savedDesign=fromSaved(source,workspace.eventRules?.find(row=>row.kind===source)); setArtHistory(hist=>({...hist,[kind]:{undo:[...undo.slice(-39),artworkDraft],redo:[]}})); update({design:savedDesign.design});}}>
              <option value="">{copySources.length?'Copy banner style from…':'No other saved banners'}</option>
              {copySources.map(event=><option key={event} value={event}>{eventInfo[event].label}</option>)}
            </select>
          </label>
        </div>
        <BannerDesignControls value={artworkDraft} patch={updateArtwork} assets={resources?.mediaAssets??[]} upload={uploadBackground}/>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="button" variant="outline" size="sm" disabled={!undo.length} onClick={()=>changeHistory(true)}>Undo</Button>
          <Button type="button" variant="outline" size="sm" disabled={!redo.length} onClick={()=>changeHistory(false)}>Redo</Button>
        </div>
        <label className="flex flex-col gap-1 text-sm">Image format<select className={fields} value={artworkFormat}
          onChange={e => updateArtwork({ format: e.target.value === 'png' ? 'png' : 'webp' })}>
          <option value="webp">WebP (recommended)</option><option value="png">PNG</option></select></label>
        <label className="flex flex-col gap-1 text-sm">Layout<select className={fields} disabled={Boolean(artworkDraft.layers)} value={artworkDraft.layout}
          onChange={e => updateArtwork({ layout: e.target.value as AnnouncementArtworkSettings['layout'] })}>
          <option value="left">Avatar left</option><option value="right">Avatar right</option>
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
                <option value="above">Above message</option><option value="below">Attachment below message</option><option value="auto">Automatic</option>{message.mode!=='components_v2'&&<option value="embed">Inside an embed</option>}
              </select>
            </label>}
            <label className="flex flex-col gap-1 text-sm">Accent placement<select className={fields} value={edge}
              onChange={e => updateArtwork({ edge: e.target.value as AnnouncementArtworkSettings['edge'] })}>
              <option value="bottom">Bottom</option><option value="top">Top</option><option value="frame">Frame</option><option value="none">None</option>
            </select></label>
            <label className="flex flex-col gap-1 text-sm">Avatar shape<select className={fields} value={artworkDraft.badge ?? 'circle'}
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
          onChange={layers => updateArtwork({ layers })} media={resources?.mediaAssets??[]} />
        {!artworkSettings && <p role="alert" className="text-sm text-destructive sm:col-span-2">
          Check banner layers, text variables, and dimensions (320x180 to 1200x600, up to 600,000 pixels).</p>}
        </div>
        <div className="order-1 min-w-0 xl:sticky xl:top-4 xl:order-2 xl:self-start">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <p className="text-xs text-muted-foreground">Banner preview · sample member</p>
            {adapter.mode !== 'fixture' && <Button type="button" size="sm" variant="outline" disabled={!artworkSettings || previewing}
              onClick={() => void previewCard()}>{previewing ? 'Generating…' : 'Render preview'}</Button>}
          </div>
          <div className="mb-2 flex flex-wrap items-center gap-1" aria-label="Preview zoom">
            <Button type="button" variant="ghost" size="sm" disabled={zoom<=50} onClick={()=>setZoom(v=>v-25)} aria-label="Zoom out">−</Button>
            <Button type="button" variant="outline" size="sm" onClick={()=>setZoom(100)}>{zoom===100?'Fit':zoom+'% · Fit'}</Button>
            <Button type="button" variant="ghost" size="sm" disabled={zoom>=225} onClick={()=>setZoom(v=>v+25)} aria-label="Zoom in">+</Button>
          </div>
          {artPreviewError && <p className="mb-2 text-xs text-destructive" role="alert">{artPreviewError}</p>}
          <div className="min-w-0 overflow-x-auto rounded-md"><div className="[container-type:inline-size]" style={{width:zoom+'%'}}>
          {imagePreview?.key === artworkPreviewKey ? <div>
            <img src={imagePreview.url} alt="Sample announcement card" className="max-w-full rounded-md" />
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><span>Exact {imagePreview.mime === 'image/webp' ? 'WebP' : 'PNG'} output</span><a className="underline underline-offset-4" href={imagePreview.url} download={kind+'-banner.'+(imagePreview.mime==='image/webp'?'webp':'png')}>Download preview</a></div>
          </div> : <div className="relative flex w-full items-center justify-center gap-[3cqw] overflow-hidden rounded-md border-solid p-[4cqw]"
            style={{ ...announcementBackgroundPreview(artworkSettings ?? defaultAnnouncementArtwork),
              borderRadius:artworkDraft.canvasRadius?(artworkDraft.canvasRadius/artworkDraft.width*100)+'cqw':undefined,
              color: artworkDraft.foreground, borderColor: artworkDraft.accent,
              borderWidth: edge === 'frame' ? '3px' : edge === 'top' ? '3px 0 0' : edge === 'bottom' ? '0 0 3px' : 0,
              aspectRatio: artworkSettings ? artworkSettings.width + ' / ' + artworkSettings.height : undefined,
              flexDirection: artworkDraft.layout === 'centered' ? 'column' : artworkDraft.layout === 'right' ? 'row-reverse' : 'row' }}>
            {bgImageUrl&&bgAsset&&<><img src={bgImageUrl} alt="" className="pointer-events-none absolute inset-0 size-full" style={bannerPhotoPreviewStyle(bgAsset,artworkDraft.width)}/>
              <span className="pointer-events-none absolute inset-0" style={{background:bgAsset.overlayColor,opacity:bgAsset.overlayOpacity/100}}/></>}
            {artworkDraft.layers ? <AnnouncementLayerPreview layers={artworkDraft.layers} variables={sampleVariables} avatarUrl={avatarUrl} canvasWidth={artworkDraft.width}
              imageFor={id=>assetUrls[id]?? '/api/guilds/'+encodeURIComponent(guildId)+'/media/'+encodeURIComponent(id)+'/content'}
              onMove={(index,x,y)=>updateArtwork({layers:artworkDraft.layers!.map((item,i)=>i===index?{...item,x,y}:item)})}/> : <>
            {artworkDraft.layout !== 'text-only' && artworkDraft.badge !== 'hidden' && <span className="relative grid shrink-0 place-items-center overflow-hidden rounded-full text-[5cqw] font-semibold" style={{ background: artworkDraft.accent, width:avatarSize, height:avatarSize, borderRadius: artworkDraft.badge === 'square' ? 0 : undefined }}>{avatarUrl&&artworkDraft.avatar?<img className="size-full object-cover" style={bannerPhotoPreviewStyle(artworkDraft.avatar,artworkDraft.width)} src={avatarUrl} alt=""/>:'AL'}</span>}
            <div className="relative min-w-0 flex-1 break-words" style={{ textAlign: announcementTextAlignment(artworkDraft), fontSize: artworkDraft.textSize === 'small' ? '0.875rem' : artworkDraft.textSize === 'large' ? '1.25rem' : undefined }}>
              {sample.title && <p className="font-semibold" style={bannerTypePreviewStyle(artworkDraft.titleStyle,artworkDraft.width)}>{sample.title}</p>}
              {sample.subtitle && <p className="text-[0.875em]" style={bannerTypePreviewStyle(artworkDraft.subtitleStyle,artworkDraft.width)}>{sample.subtitle}</p>}</div>
            </>}
          </div>}
          </div></div>
        </div>
      </fieldset>}
        </CardContent></Card>
        <div className="sticky bottom-0 z-10 grid min-w-0 gap-2 rounded-lg border border-border bg-background/95 px-3 py-2.5 shadow-sm backdrop-blur">
          {saveError && <p role="alert" className="text-sm text-destructive">{saveError}</p>}
          {dirty && !disableOnly && messageIssue && <p role="alert" className="text-xs text-destructive">{messageIssue}</p>}
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground" role="status">{notice || (dirty ? 'Unsaved changes' : saved ? 'All changes saved' : 'Not configured')}{dirty&&!channel&&!disableOnly?' · Choose a channel to save.':''}</p>
            <div className="flex gap-1.5">
              {dirty && <Button size="sm" variant="ghost" type="button" disabled={working} onClick={reset}>Discard changes</Button>}
              <Button size="sm" type="button" disabled={!canSave} onClick={()=>void save()}>{working?'Saving…':'Save announcement'}</Button>
            </div>
          </div>
        </div>
      </TabsContent>
    </Tabs>}
    {workspace&&<details className="rounded-lg border border-border p-3">
      <summary className="cursor-pointer select-none text-sm font-medium">Delivery history</summary>
      <div className="mt-3 grid gap-2" aria-busy={paging}>{workspace.recentDeliveries.length ? workspace.recentDeliveries.map(d=><div key={d.rule_id+':'+d.event_key} className="grid gap-0.5 border-b pb-2 text-sm">
        <p className="font-medium capitalize">{d.status.replaceAll('_',' ')} <span className="font-normal text-muted-foreground">· {new Date(d.queued_at).toLocaleString()}</span></p>
        <p className="text-xs text-muted-foreground">{channels.find(candidate=>candidate.id===d.channel_id)?.name ? '#'+channels.find(candidate=>candidate.id===d.channel_id)?.name : 'Channel '+d.channel_id}</p>
        {d.discord_message_id && <a className="w-fit text-xs underline underline-offset-4" href={'https://discord.com/channels/'+guildId+'/'+d.channel_id+'/'+d.discord_message_id} target="_blank" rel="noreferrer">Open Discord message</a>}
        {d.error_code && <p className="break-all text-xs text-muted-foreground">{d.error_code}</p>}
      </div>) : <p className="text-sm text-muted-foreground">No delivery receipts yet.</p>}
      {(historyPage>0||workspace.moreDeliveries)&&<nav aria-label="Delivery history pagination" className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={paging||historyPage===0} onClick={()=>setHistoryPage(page=>page-1)}>Previous</Button>
        <span className="text-xs tabular-nums">Page {historyPage+1}</span>
        <Button type="button" variant="outline" size="sm" disabled={paging||!workspace.moreDeliveries} onClick={()=>setHistoryPage(page=>page+1)}>Next</Button>
      </nav>}</div>
    </details>}
  </main>;
}
