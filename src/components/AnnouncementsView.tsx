import { sentWithoutAnnouncementArtworkCode, validateAnnouncementWithoutArtwork } from '../../shared/announcement-artwork-fallback';
import { EmbedPreview } from './EmbedPreview';
import { reuseAnnouncementAppearance } from '../../shared/announcement-appearance';
import { AnnouncementSharedAppearance } from './AnnouncementSharedAppearance';
import type { AnnouncementRolePickerTarget } from '../../shared/announcement-role-picker';
import { DiscordChannelPicker, type DiscordChannelChoice } from './DiscordChannelPicker';
import type { AnnouncementDeliveryStatus } from '../../shared/announcement-readiness';
import { announcementHistoryCursorHeader, announcementReceiptLookupHeader, announcementReceiptLookupLimit, encodeAnnouncementHistoryCursor, type AnnouncementReceipt } from '../../shared/announcement-history';
import { BannerAdjustment, BannerColor, BannerDesignControls, BannerFrameControls, BannerNumber, BannerTypeControls } from './BannerDesignControls';
import { bannerAlphaColor, bannerPhotoCorner, bannerTypePreviewStyle } from '@/lib/banner-preview';
import { bannerEvents, bannerScriptNamePairing, defaultBannerRuleId, isBannerEvent, type BannerEvent, bannerTextDefaults, photoDefaults, photoShadowDefaults } from '../../shared/announcement-design';
import { AnnouncementSettingsHistory } from './AnnouncementSettingsHistory';
import { AnnouncementDraftCompare } from './AnnouncementDraftCompare';
import { AnnouncementMessageBuilder } from './AnnouncementMessageBuilder';
import { AnnouncementEventRehearsal } from './AnnouncementEventRehearsal';
import { AnnouncementLayoutTransfer } from './AnnouncementLayoutTransfer';
import { announcementComposerIssue, announcementPayloadUsesEmbeds, announcementTestPayload, defaultAnnouncementMessage, validateAnnouncementMessage, type AnnouncementMessage } from '../../shared/announcement-message';
import { StudioSelect } from '@/components/ui/studio-select';
import { announcementPreviewCases, announcementPreviewSample, isAnnouncementPreviewCase, type AnnouncementPreviewCase } from '../../shared/announcement-preview-cases';
import { BannerTextField } from './BannerTextField';
import { BannerPhotoCanvas } from './BannerPhotoCanvas';
import { BannerTextColors } from './BannerTextColors';
import { bannerInitials, bannerProfile, bannerVariables } from '../../shared/announcement-profile';
import { bannerBrowserAvatarPng } from '@/lib/banner-browser-avatar';
import { renderExactBanner } from '@/lib/banner-exact-render';
import { announcementTestArtworkMime, packAnnouncementTestArtwork } from '../../shared/announcement-test-artwork';
import { AnnouncementLayerEditor, AnnouncementLayerPreview } from './AnnouncementLayerEditor';
import { PaletteLibrary } from '@/components/PaletteLibrary';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EmbedsWorkspaceResponse, DestinationChannelOption } from '../../shared/types';
import { allowanceForPhotoShadows, announcementCanvasMaxPixels, announcementCanvasMaxWidth, announcementTextOffsetMax, announcementBackgroundPreview, announcementPresetAvatarGeometry, announcementPresetTextColor, estimatedPhotoShadowPixels, announcementTextAlignment, defaultAnnouncementArtwork, parseAnnouncementArtwork, resolveAnnouncementArtworkText, type AnnouncementArtworkSettings } from '../../shared/announcement-artwork';
import type { IntendantAdapter } from '@/lib/data-adapter';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { buildDashboardPath } from '@/lib/routing';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { IconBan, IconBolt, IconDoorEnter, IconDoorExit } from '@tabler/icons-react';

type SavedEvent = { id: string; name: string; kind: BannerEvent; enabled: number; channel_id: string; wait_for_screening: number; dm_enabled?: number; message?: AnnouncementMessage; inline_message?: string | null; artwork_json?: string | null; disabled_artwork?: AnnouncementArtworkSettings | null };
type Delivery = { rule_id: string; event_key: string; channel_id: string; status: string; error_code: string | null; discord_message_id: string | null; queued_at: number; attempted_at?: number | null; attempt_count?: number; next_attempt_at?: number };
type Workspace = AnnouncementDeliveryStatus & { eventRules?: SavedEvent[]; recentDeliveries: Delivery[]; moreDeliveries?: boolean };
type AnnouncementResources = Pick<EmbedsWorkspaceResponse,'mediaAssets'|'channelsStatus'|'channelsNote'> & {
  linkChannels?: DiscordChannelChoice[];
  guild:{id:string;name:string}; availableChannels:(DestinationChannelOption & {privateForEveryone?:boolean})[];
};
type Props = { guildId: string; adapter: IntendantAdapter; owner: boolean };
type AccessDenial = 401 | 403;
type OnAccessDenied = (status: AccessDenial) => void;

function stopForReadAccess(response: Response, onAccessDenied: OnAccessDenied) {
  if (response.status === 401 || response.status === 403) onAccessDenied(response.status);
}

function stopForWriteAccess(status: number, code: string | undefined, onAccessDenied: OnAccessDenied) {
  if (status === 401) onAccessDenied(401);
  if (status === 403 && (code === 'OWNER_REQUIRED' || code === 'GUILD_ACCESS_DENIED')) onAccessDenied(403);
}
type Draft = { enabled: boolean; channelId: string; dmEnabled: boolean; waitForScreening:boolean; message: AnnouncementMessage; artwork: boolean; design: AnnouncementArtworkSettings };
const empty: Workspace = { eventRules: [], recentDeliveries: [], intakeEnabled: false, dispatchEnabled: false };
const eventInfo = {
  join: { icon: IconDoorEnter, label: 'Welcome', description: 'Greet a member when they join the server.' },
  leave: { icon: IconDoorExit, label: 'Goodbye', description: 'Post a message when a member leaves the server.' },
  boost: { icon: IconBolt, label: 'Boost', description: 'Thank a member when they start boosting the server.' },
  ban: { icon: IconBan, label: 'Ban', description: 'Notify moderators when a member is banned.' },
} as const;
const historyFilters = [
  { value:'all', label:'All' },
  { value:'sent', label:'Confirmed sent' },
  { value:'attention', label:'Needs attention' },
  { value:'processing', label:'Queued or sending' },
  { value:'cancelled', label:'Cancelled' },
] as const;
type HistoryFilter = typeof historyFilters[number]['value'];
type HistoryEventFilter = BannerEvent | 'all';
function deliveryEvent(ruleId: string): BannerEvent | null {
  const event = ruleId.startsWith('announcement-') ? ruleId.slice('announcement-'.length) : '';
  return isBannerEvent(event) ? event : null;
}
type DeliveryOutcome = { filter: Exclude<HistoryFilter,'all'>; label:string; detail:string; messageId?:string };
const deliveryOutcomes: Record<string, DeliveryOutcome> = {
  pending: { filter:'processing', label: 'Queued', detail: 'Queued to send. Waiting for Discord confirmation.' },
  sending: { filter:'processing', label: 'Sending', detail: 'Attempting delivery to Discord. Waiting for message ID.' },
  sent: { filter:'sent', label: 'Sent', detail: 'Discord accepted this message.' },
  failed: { filter:'attention', label: 'Failed', detail: 'Delivery failed. Check the reason below.' },
  cancelled: { filter:'cancelled', label: 'Cancelled', detail: 'This queued delivery was stopped before a post was confirmed.' },
  ambiguous: { filter:'attention', label: 'Outcome unknown', detail: 'Discord may have received this message. Check the channel before sending again.' },
};
function describeDelivery(delivery: Delivery, fixture:boolean): DeliveryOutcome {
  if (delivery.error_code==='DISCORD_RATE_LIMITED') {
    if (delivery.status==='pending') return { filter:'processing', label:'Waiting to retry',
      detail:'Discord rate-limited this attempt. The message has not been confirmed.' };
    if (delivery.status==='failed') return { filter:'attention', label:'Rate-limit retries exhausted',
      detail:'This delivery stopped after repeated rate limits. It will not retry automatically.' };
  }
  if (delivery.status==='sent') {
    if (typeof delivery.discord_message_id!=='string' || !/^\d{17,20}$/.test(delivery.discord_message_id)) {
      return { filter:'attention', label:'Receipt not verified', detail:'This entry is marked sent but has no valid Discord message ID.' };
    }
    if (fixture) return { filter:'sent', label:'Sample sent', detail:'This fixture entry does not represent a live Discord post.' };
    if (delivery.error_code === sentWithoutAnnouncementArtworkCode) return {
      filter:'sent', label:'Sent without banner', detail:'Discord accepted the message, but the banner could not be generated.',
      messageId:delivery.discord_message_id,
    };
    return { ...deliveryOutcomes.sent, messageId:delivery.discord_message_id };
  }
  return Object.hasOwn(deliveryOutcomes,delivery.status) ? deliveryOutcomes[delivery.status]
    : { filter:'attention', label:'Unrecognized status', detail:'No delivery result can be confirmed from this status.' };
}
function confirmedDiscordMessageUrl(guildId: string, channelId: string, outcome: DeliveryOutcome) {
  const snowflake = /^[0-9]{17,20}$/;
  return outcome.messageId && snowflake.test(guildId) && snowflake.test(channelId)
    ? 'https://discord.com/channels/' + guildId + '/' + channelId + '/' + outcome.messageId
    : null;
}

type ReceiptLookupResult = { receipt: AnnouncementReceipt | null } | { error: true };

function AnnouncementReceiptLookup({ path, guildId, fixture, deliveries, channels, onAccessDenied }: {
  path: string; guildId: string; fixture: boolean; deliveries: Delivery[]; channels?: AnnouncementResources['availableChannels'];
  onAccessDenied: OnAccessDenied;
}) {
  const [input, setInput] = useState('');
  const [looking, setLooking] = useState(false);
  const [result, setResult] = useState<ReceiptLookupResult | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => { active.current?.abort(); }, []);
  const messageId = input.trim();
  const valid = /^\d{17,20}$/.test(messageId);

  async function lookup() {
    if (!valid || active.current) return;
    const request = new AbortController();
    active.current = request;
    setLooking(true);
    setResult(null);
    try {
      let receipt: AnnouncementReceipt | null;
      if (fixture) {
        const match=deliveries.slice(0, announcementReceiptLookupLimit).find(row=>row.status==='sent' && row.discord_message_id===messageId);
        receipt=match ? { rule_id:match.rule_id, channel_id:match.channel_id, queued_at:match.queued_at, discord_message_id:messageId } : null;
      } else {
        const response = await fetch(path, {
          credentials:'same-origin', headers:{[announcementReceiptLookupHeader]:messageId}, signal:request.signal,
        });
        if (!response.ok) {
          if (!request.signal.aborted) stopForReadAccess(response, onAccessDenied);
          throw new Error('Lookup unavailable');
        }
        const data=await response.json() as {receipt?:AnnouncementReceipt|null};
        if (data.receipt === undefined || (data.receipt !== null && data.receipt.discord_message_id !== messageId)) {
          throw new Error('Unexpected lookup result');
        }
        receipt=data.receipt;
      }
      if (!request.signal.aborted) setResult({ receipt });
    } catch {
      if (!request.signal.aborted) setResult({error:true});
    } finally {
      if (active.current===request && !request.signal.aborted) {
        active.current=null;
        setLooking(false);
      }
    }
  }

  const receipt=result && 'receipt' in result ? result.receipt : null;
  const event=receipt ? deliveryEvent(receipt.rule_id) : null;
  const channel=receipt ? channels?.find(item=>item.id===receipt.channel_id)?.name : undefined;
  const queued=receipt ? deliveryTimestamp(receipt.queued_at) : null;
  const link=receipt && !fixture ? confirmedDiscordMessageUrl(guildId,receipt.channel_id,{...deliveryOutcomes.sent,messageId:receipt.discord_message_id}) : null;
  return <details className="rounded-lg border border-border px-3 py-2">
    <summary className="cursor-pointer select-none text-xs font-medium">Find a recent message receipt</summary>
    <form className="mt-2 grid gap-2" onSubmit={event=>{event.preventDefault();void lookup();}}>
      <p id="announcement-receipt-scope" className="text-xs text-muted-foreground">{fixture
        ? `Searches up to ${announcementReceiptLookupLimit} loaded sample records, not Discord.`
        : `Searches the newest ${announcementReceiptLookupLimit} delivery records for this server, not your whole history.`}</p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid min-w-0 flex-1 gap-1">
          <Label htmlFor="announcement-receipt-id" className="text-xs">Discord message ID</Label>
          <Input id="announcement-receipt-id" value={input} inputMode="numeric" autoComplete="off" spellCheck={false} maxLength={32}
            aria-describedby="announcement-receipt-scope" aria-invalid={Boolean(messageId&&!valid)}
            onChange={event=>{active.current?.abort();active.current=null;setLooking(false);setResult(null);setInput(event.target.value);}}/>
        </div>
        <Button type="submit" variant="outline" size="sm" disabled={!valid||looking}>{looking?'Looking up…':'Look up receipt'}</Button>
      </div>
      {messageId&&!valid && <p className="text-xs text-muted-foreground">Enter the full message ID (17 to 20 digits).</p>}
      <div aria-live="polite" className="text-xs text-muted-foreground">
        {looking ? 'Checking recent receipts.'
          : result && 'error' in result ? 'Could not check recent receipts. Try again.'
          : receipt ? <div className="grid gap-1">
            <p className="font-medium text-foreground">{fixture?'Sample receipt found':'Recorded sent receipt found'}: {event?eventInfo[event].label:'Announcement'}</p>
            <p>{channel?'#'+channel:'Channel '+receipt.channel_id}{queued&&<> · Queued <time dateTime={queued.toISOString()}>{queued.toLocaleString('en-US')}</time></>}</p>
            {link&&<a className="w-fit underline underline-offset-4" href={link} target="_blank" rel="noreferrer">Open matched Discord message</a>}
          </div> : result ? 'No matching receipt in this search window. This does not mean the message was not sent.' : null}
      </div>
    </form>
  </details>;
}

function deliveryTimestamp(ms: number | null | undefined) {
  if (typeof ms !== 'number' || !Number.isSafeInteger(ms) || ms < 0 || ms > 8_640_000_000_000_000) return null;
  return new Date(ms);
}

function DeliveryRetryDeadline({ delivery }: { delivery: Delivery }) {
  const deadline = delivery.next_attempt_at;
  if (delivery.status!=='pending' || delivery.error_code!=='DISCORD_RATE_LIMITED' ||
      typeof deadline!=='number' || !Number.isSafeInteger(deadline) || deadline<=0 || deadline>8_640_000_000_000_000) return null;
  const time = new Date(deadline);
  return <p className="text-xs text-muted-foreground">Retry no earlier than <time dateTime={time.toISOString()}>{time.toLocaleString('en-US')}</time>. This is not a scheduled send time.</p>;
}

const deliveryReasons: Record<string, string> = {
  DISCORD_RATE_LIMITED: 'Discord temporarily rate-limited delivery.',
  SEND_INTERRUPTED: 'Delivery was interrupted before the result could be recorded.',
  RULE_CHANGED: 'The settings or event intake changed before the message could be sent.',
  RULE_DISABLED: 'The announcement was turned off.',
  RULE_UPDATED: 'The announcement was edited after this delivery was queued.',
  EVENT_EXPIRED: 'The event became too old to post.',
  DESTINATION_OR_OWNER_CHANGED: 'The owner or channel permissions changed.',
  ANNOUNCEMENT_OWNER_CHANGED: 'The current server owner must review and save these settings before future events can post.',
  ANNOUNCEMENT_CHANNEL_UNAVAILABLE: 'The saved channel is no longer an available text or announcement channel. Choose another destination and save the settings.',
  ANNOUNCEMENT_BAN_CHANNEL_NOT_PRIVATE: 'The saved Ban channel does not explicitly deny View Channel to @everyone. Choose a private moderation channel or restore its privacy, then review and save the settings.',
  ANNOUNCEMENT_BOT_NOT_INSTALLED: 'Intendant is not currently installed in this server. Invite Intendant with Administrator permissions and recheck Setup.',
  ANNOUNCEMENT_ADMIN_REQUIRED: 'Intendant is missing the Administrator permission in Discord. Restore Administrator for Intendant and recheck Setup.',
  ANNOUNCEMENT_CHANNEL_CANNOT_SEND: 'Intendant could not post to the saved channel. Check View Channel and Send Messages, or choose another destination.',
  ANNOUNCEMENT_CHANNEL_CANNOT_ATTACH: 'Intendant could not attach the banner in the saved channel. Check Attach Files or choose another destination.',
  ANNOUNCEMENT_DM_CLOSED: 'The member does not accept direct messages from this server.',
  INVALID_OR_UNSUPPORTED_MESSAGE: 'The saved message could not be prepared.',
  ARTWORK_PREPARATION_INTERRUPTED: 'Banner rendering stopped before Intendant attempted to post. Try Render exact in Banner or enable the text-only fallback.',
  ARTWORK_RENDER_FAILED: 'The banner could not be rendered or a required image was unavailable.',
};

function describeDeliveryReason(code: string | null) {
  return code && code !== 'DISCORD_RATE_LIMITED' && Object.hasOwn(deliveryReasons, code) ? deliveryReasons[code] : null;
}

function DraftPreflight({ label, details, setupPath }: { label:string; details:string[]; setupPath?:string }) {
  return <section aria-label="Draft checks" className="text-xs">
    <p className="font-medium" role="status">{label}</p>
    <ul className="mt-1 space-y-1 text-muted-foreground">{details.map(detail=><li key={detail}>{detail}</li>)}</ul>
    {setupPath&&<a href={setupPath} target="_blank" rel="noreferrer" className="mt-1 inline-block underline underline-offset-4">Check this server in Setup (new tab)</a>}
  </section>;
}
function bannerTypePreset(style:'name'|'eyebrow'|'event'):Partial<AnnouncementArtworkSettings>{
  const primary={...bannerTextDefaults,fontSize:54,fontWeight:900,leading:100};
  const secondary={...bannerTextDefaults,fontSize:20,fontWeight:700,leading:100,casing:'uppercase' as const,tracking:1};
  return {title:style==='event'?'{event.title}':'{member.name}',subtitle:style==='event'?'{member.name}':'{event.title}',
    textOrder:style==='eyebrow'?'subtitle-first':'title-first',textGap:8,
    titleStyle:{...primary,casing:style==='event'?'uppercase':'none'},subtitleStyle:{...secondary,casing:style==='event'?'none':'uppercase'}};
}
const newDesign:AnnouncementArtworkSettings={...defaultAnnouncementArtwork,placement:'auto',edge:'none',
  avatar:{...photoDefaults,radius:100},...bannerTypePreset('eyebrow')};

function fromSaved(kind: BannerEvent, saved?: SavedEvent): Draft {
  let design: AnnouncementArtworkSettings | null = null;
  try { if (saved?.artwork_json) design = parseAnnouncementArtwork(JSON.parse(saved.artwork_json)); } catch { /* Invalid historical image. */ }
  const message = saved?.message ?? defaultAnnouncementMessage(kind);
  return { enabled: Boolean(saved?.enabled), channelId: saved?.channel_id ?? '', waitForScreening:saved?.wait_for_screening===1,
    dmEnabled: Boolean(saved?.dm_enabled) && (kind === 'join' || kind === 'ban'),
    artwork: saved ? Boolean(design) : false,
    design: design ?? saved?.disabled_artwork ?? newDesign, message: saved?.inline_message != null && !saved.message ? {...message,draft:{...message.draft,content:saved.inline_message}} : message };
}

export function AnnouncementsView(props: Props) {
  if (!props.owner) return <section className="p-6"><h1 className="text-2xl font-semibold">Announcements</h1><p className="mt-3">Only the server owner can manage announcements.</p></section>;
  return <AnnouncementAccessGate key={props.guildId} {...props} />;
}

function AnnouncementAccessGate(props: Props) {
  const [denial, setDenial] = useState<AccessDenial | null>(null);
  const [attempt, setAttempt] = useState(0);
  const currentAttempt = useRef(0);
  const onAccessDenied = useCallback((status: AccessDenial) => {
    if (attempt !== currentAttempt.current) return;
    setDenial(current => current === 401 ? 401 : status);
  }, [attempt]);
  if (denial) return <section className="space-y-3 p-6">
    <h1 className="text-2xl font-semibold">Announcements</h1>
    <Alert role="alert"><AlertDescription className="flex flex-wrap items-center gap-2">
      {denial === 401 ? 'Your session is no longer authorized. Sign in again before retrying.' : 'Server owner access could not be confirmed.'}
      {' '}The editor and delivery history were closed. Unsaved edits were cleared.
      <Button type="button" variant="outline" size="sm" onClick={() => {
        currentAttempt.current += 1;
        setAttempt(currentAttempt.current);
        setDenial(null);
      }}>Retry access check</Button>
    </AlertDescription></Alert>
  </section>;
  // Unmount on a definite denial rather than carrying forward data from a previous owner check.
  return <AnnouncementWorkspace key={attempt} {...props} onAccessDenied={onAccessDenied} />;
}

function AnnouncementWorkspace({ guildId, adapter, owner, onAccessDenied }: Props & { onAccessDenied: OnAccessDenied }) {
  const tabKey = 'intendant:announcement-tab:' + guildId;
  const [kind, setKind] = useState<BannerEvent>(() => { try { const key = sessionStorage.getItem(tabKey); return isBannerEvent(key) ? key : 'join'; } catch { return 'join'; } });
  const [historyPaging, setHistoryPaging] = useState<{page:number; cursors:string[]}>({page:0,cursors:[]});
  const [loadedHistoryPage, setLoadedHistoryPage] = useState(0);
  const historyPage=historyPaging.page;
  const historyCursor=historyPaging.cursors[historyPage-1];
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [historyEvent, setHistoryEvent] = useState<HistoryEventFilter>('all');
  const allHistoryButton = useRef<HTMLButtonElement>(null);
  const historyDetails = useRef<HTMLDetailsElement>(null);
  const historySummary = useRef<HTMLElement>(null);
  const [reuseSource, setReuseSource] = useState<BannerEvent | ''>('');
  const [importBannerMode, setImportBannerMode] = useState<'design'|'full'>('design');
  const [messageSource, setMessageSource] = useState<BannerEvent | ''>('');
  const [confirmMessageCopy, setConfirmMessageCopy] = useState(false);
  const copyMessageButton = useRef<HTMLButtonElement>(null);
  const messageHeading = useRef<HTMLDivElement>(null);
  const [workspace, setWorkspace] = useState<Workspace>();
  const [resources, setResources] = useState<AnnouncementResources>();
  const [drafts, setDrafts] = useState<Partial<Record<BannerEvent, Draft>>>({});
  const [artHistory, setArtHistory] = useState<Partial<Record<BannerEvent,{undo:AnnouncementArtworkSettings[];redo:AnnouncementArtworkSettings[]}>>>({});
  const [paging, setPaging] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [channelError, setChannelError] = useState('');
  const [channelRevision, recheckChannels] = useState(0);
  const [checkingChannels, setCheckingChannels] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [notice, setNotice] = useState('');
  const [working, setWorking] = useState(false);
  const [testChannelIds, setTestChannelIds] = useState<Partial<Record<BannerEvent,string>>>({});
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{kind:BannerEvent; error?:string; notice?:string; previousMessageUrl?:string;previewOnly?:boolean; deniedChannelId?:string}>();
  const [testPosts,setTestPosts]=useState<Partial<Record<BannerEvent,{
    url:string;channelId:string;format:'classic'|'v2';receipt:{token:string;expiresAt:number};
  }>>>({});
  const [confirmTestDelete,setConfirmTestDelete]=useState(false);
  const testLock = useRef(false);
  const previousTest = useRef<{key:string;nonce:string}|null>(null);
  const [revision, refresh] = useState(0);
  const [avatarUrl,setAvatarUrl]=useState<string>();
  const [previewMember,setPreviewMember]=useState({name:'Aster Lin',username:'aster',id:'100000000000000001'});
  const [previewAt]=useState(()=>Date.now());
  const [profileReady,setProfileReady]=useState(false);
  const [assetUrls,setAssetUrls]=useState<Record<string,string>>({});
  const localUrls = useRef<string[]>([]);
  useEffect(() => () => { localUrls.current.forEach(url => URL.revokeObjectURL(url)); localUrls.current = []; }, []);
  const [imagePreview, setImagePreview] = useState<{ url:string; key:string; kind:BannerEvent; avatar:string|null; width:number; height:number }>();
  const previewAvatarCache=useRef<{url:string;base64:string}|null>(null);
  const artGesture=useRef<{event:BannerEvent;key:string;at:number}|null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [showExport,setShowExport]=useState(true);
  const [autoRender,setAutoRender]=useState(true);
  const [previewVisible,setPreviewVisible]=useState(false);
  const previewPanel=useRef<HTMLDivElement>(null);
  const activePreview=useRef<AbortController|null>(null);
  const [zoom,setZoom]=useState(100);
  const [actualPixels,setActualPixels]=useState(false);
  const [phonePreview,setPhonePreview]=useState(false);
  const [previewCase,setPreviewCase]=useState<AnnouncementPreviewCase>('standard');
  const [showArtworkFallback,setShowArtworkFallback]=useState(false);
  const [fallbackPreviewWidth,setFallbackPreviewWidth]=useState<'desktop'|'mobile'>('desktop');
  const [artPreviewError, setArtPreviewError] = useState('');
  const storageKey = 'intendant:fixture:announcements:' + guildId;
  const path = '/api/guilds/' + encodeURIComponent(guildId) + '/announcements';
  const saved = workspace?.eventRules?.find(row => row.kind === kind);
  const savedBanners = useMemo(() => (Object.keys(eventInfo) as BannerEvent[]).flatMap(event => {
    const row = workspace?.eventRules?.find(item => item.kind === event);
    if (!row || event === kind) return [];
    const state = fromSaved(event, row);
    const design = (state.artwork || row.disabled_artwork) && parseAnnouncementArtwork(state.design);
    return design ? [{ event, design }] : [];
  }), [kind, workspace?.eventRules]);
  const savedMessages = (workspace?.eventRules ?? []).filter(row => row.kind !== kind && isBannerEvent(row.kind));
  const sourceMessage = savedMessages.find(row => row.kind === messageSource);
  const baseline = useMemo(() => fromSaved(kind, saved), [kind, saved]);
  const draft = drafts[kind] ?? baseline;
  const { artwork, design: artworkDraft, channelId, message } = draft;
  const sourceBanner=savedBanners.find(candidate=>candidate.event===reuseSource);
  const importedBanner=sourceBanner?(importBannerMode==='design'?reuseAnnouncementAppearance(sourceBanner.design,artworkDraft):{
    design:{...sourceBanner.design,placement:artworkDraft.placement,sendWithoutArtworkOnFailure:artworkDraft.sendWithoutArtworkOnFailure},
  }):undefined;
  const name = bannerEvents[kind].title;
  const dirty = Boolean(drafts[kind] && JSON.stringify(drafts[kind]) !== JSON.stringify(baseline));
  const anyDirty = (Object.keys(drafts) as BannerEvent[]).some(key => JSON.stringify(drafts[key]) !== JSON.stringify(fromSaved(key,workspace?.eventRules?.find(row=>row.kind===key))));
  const undo = artHistory[kind]?.undo ?? [], redo = artHistory[kind]?.redo ?? [];
  const sampleServer=resources?.guild.id===guildId?resources.guild.name:'Example server';
  const visualProfile=announcementPreviewSample(previewCase,{displayName:previewMember.name,username:previewMember.username});
  const visualAvatarUrl=visualProfile.missingAvatar?undefined:avatarUrl;
  const artworkPreviewKey = JSON.stringify([kind, {...artworkDraft,sendWithoutArtworkOnFailure:undefined}, guildId, sampleServer, previewMember, visualAvatarUrl, previewAt, previewCase]);
  const previewInputsReady=profileReady&&(resources?.guild.id===guildId||Boolean(channelError));
  useEffect(() => () => { if (imagePreview) URL.revokeObjectURL(imagePreview.url); }, [imagePreview]);
  const artworkSettings = parseAnnouncementArtwork(artworkDraft);
  const shadowBudgetExceeded=estimatedPhotoShadowPixels(artworkDraft)>allowanceForPhotoShadows(artworkDraft);
  const values=bannerVariables({memberId:previewMember.id,profile:{displayName:previewMember.name,username:previewMember.username},
    guildId,guildName:sampleServer,kind,title:name,at:previewAt,members:125,boosts:8});
  const sampleVariables={rule:name,member:values['member.name'],server:sampleServer,
    values:{...values,'member.mention':'@'+values['member.name'],'timestamp.iso':new Date(previewAt).toISOString()}};
  const visualValues=bannerVariables({memberId:previewMember.id,profile:visualProfile.profile,
    guildId,guildName:sampleServer,kind,title:name,at:previewAt,members:visualProfile.members,boosts:visualProfile.boosts});
  const visualVariables={...sampleVariables,member:visualValues['member.name'],
    values:{...visualValues,'member.mention':'@'+visualValues['member.name'],'timestamp.iso':sampleVariables.values['timestamp.iso']}};
  const sample = resolveAnnouncementArtworkText(artworkDraft, visualVariables);
  const edge=artworkDraft.edge??'bottom';
  const frame=artworkDraft.frame;
  const visibleFrame=Boolean(frame?.width&&frame.opacity);
  const hasAvatar=Boolean(visualAvatarUrl&&artworkDraft.avatar);
  const {padding:inset,radius}=announcementPresetAvatarGeometry(artworkDraft);
  const avatarDiameter=2*radius;
  const canvasPx=(n:number)=>(n/Math.max(1,artworkDraft.width)*100)+'cqw';
  const avatarSize=canvasPx(avatarDiameter);
  const hasCurrentRender=imagePreview?.key===artworkPreviewKey;
  const exact=showExport&&hasCurrentRender?imagePreview:undefined;
  const isCurrent=Boolean(exact);
  const nativeView=Boolean(exact&&actualPixels);
  const oldRender=showExport&&imagePreview?.kind===kind&&!hasCurrentRender;
  const previewWidth=exact?.width??artworkDraft.width;
  const previewLabel=isCurrent?'Exact Discord attachment preview':'Editable canvas preview';
  const previewExplanation=isCurrent
    ? nativeView?'1:1 uses one CSS pixel per image pixel. Scroll sideways if the banner is wider than this panel.':'Fit shrinks the image when needed. Use 1:1 to inspect the unscaled render.'
    : adapter.mode==='fixture'?'Simulated layout. Exact output is unavailable in fixture mode.'
    : !showExport?'Simulated layout. Render exact to see the WebP for this draft.'
    : artPreviewError?'Simulated layout. The exact render is unavailable; retry to produce a new WebP.'
    : !artworkSettings?'Simulated layout. Correct the banner settings before rendering.'
    : previewing?'Simulated layout while the exact preview renders.'
    : oldRender?'The last exact preview is out of date. Showing the current draft’s simulated layout.'
    : 'Simulated layout. Render exact to inspect text and transparency in the WebP.';
  const titleBelow=artworkDraft.textOrder==='subtitle-first';
  const centered=artworkDraft.layout==='centered';
  const vertical=artworkDraft.verticalAlign==='top'?'flex-start':artworkDraft.verticalAlign==='bottom'?'flex-end':'center';
  function update(patch: Partial<Draft>) {
    setDrafts(current => ({ ...current, [kind]: { ...(current[kind] ?? baseline), ...patch } }));
    setNotice('');
    setSaveError('');
  }
  function copySavedMessage() {
    if (!sourceMessage || working) return;
    update({ message: fromSaved(sourceMessage.kind, sourceMessage).message });
    setNotice(eventInfo[sourceMessage.kind].label + ' message copied to this draft.');
    setMessageSource('');
    setConfirmMessageCopy(false);
  }
  function updateArtwork(patch: Partial<AnnouncementArtworkSettings>) {
    const key=Object.keys(patch).sort().join(',');
    const previous=artGesture.current,at=performance.now();
    artGesture.current={event:kind,key,at};
    const coalesce=key!=='layers'&&key!=='title'&&key!=='subtitle'&&previous?.event===kind&&previous.key===key&&at-previous.at<320;
    setArtHistory(current=>{
      const history=current[kind]??{undo:[],redo:[]};
      return {...current,[kind]:{undo:coalesce&&history.undo.length?history.undo:[...history.undo.slice(-39),artworkDraft],redo:[]}};
    });
    setDrafts(current=>{const item=current[kind]??baseline;return {...current,[kind]:{...item,design:{...item.design,...patch}}};});
    setNotice('');setSaveError('');
  }
  function reuseBanner() {
    if (!sourceBanner || !importedBanner || 'error' in importedBanner || working) return;
    artGesture.current = null;
    setArtHistory(current => {
      const history = current[kind] ?? { undo: [], redo: [] };
      return { ...current, [kind]: { undo: [...history.undo.slice(-39), artworkDraft], redo: [] } };
    });
    update({design:importedBanner.design});
    setReuseSource('');
    setImportBannerMode('design');
    setNotice(eventInfo[sourceBanner.event].label+' banner imported into this draft. Nothing was sent.');
  }
  function applyLook(look:'clean'|'studio'|'glow') {
    const style=artworkDraft.avatar;
    const frame=look==='clean'?{width:0,color:'#ffffff',opacity:100}:look==='studio'?{width:3,color:'#ffffff',opacity:84}:{width:5,color:'#8cb0ff',opacity:72};
    const photo=style?{...style,borderWidth:look==='clean'?0:look==='studio'?4:5,borderColor:frame.color,borderOpacity:frame.opacity,
      shadow:look==='clean'?photoShadowDefaults:{...photoShadowDefaults,opacity:look==='studio'?48:72,blur:look==='studio'?12:18,
        color:look==='studio'?'#000000':'#78a0ff',spread:look==='studio'?0:4,y:look==='studio'?7:0}}:undefined;
    updateArtwork({frame,edge:'none',...(photo?{avatar:photo}:{})});
  }
  function changeHistory(back: boolean) {
    artGesture.current=null;
    const value = (back ? undo : redo).at(-1);
    if (!value) return;
    setArtHistory(current => ({...current,[kind]:back ? { undo:undo.slice(0,-1), redo:[...redo,artworkDraft] } : { undo:[...undo,artworkDraft], redo:redo.slice(0,-1) }}));
    update({ design:value });
  }
  function reset() {
    artGesture.current=null;
    setDrafts(current => { const next={...current}; delete next[kind]; return next; });
    setArtHistory(current => { const next={...current}; delete next[kind]; return next; });
    setSaveError('');
    setNotice('');
  }
  function selectEvent(event: string) {
    if (!isBannerEvent(event) || event === kind || working) return;
    setConfirmTestDelete(false);
    setKind(event); setShowArtworkFallback(false); setReuseSource(''); setImportBannerMode('design'); setMessageSource(''); setConfirmMessageCopy(false); setNotice(''); setSaveError(''); setArtPreviewError(''); setZoom(100); setActualPixels(false); setShowExport(autoRender);
    try { sessionStorage.setItem(tabKey,event); } catch { /* Selection still works. */ }
  }
  useEffect(() => {
    if (!owner) return;
    let current=true;
    void adapter.getSession().then(({user}) => {
      if(!current || !user || !/^\d{17,20}$/.test(user.id)) return;
      if(adapter.mode!=='fixture'){
        const profile=bannerProfile({displayName:user.globalName??user.username,username:user.username});
        const member=profile.displayName??profile.username??'Aster Lin';
        setPreviewMember({name:member,username:profile.username??member,id:user.id});
      }
      setAvatarUrl(user.avatarHash && /^(?:a_)?[a-f0-9]{32}$/i.test(user.avatarHash)
        ? 'https://cdn.discordapp.com/avatars/'+user.id+'/'+user.avatarHash+'.png?size=512'
        : 'https://cdn.discordapp.com/embed/avatars/'+Number((BigInt(user.id)>>22n)%6n)+'.png');
    }).catch(() => {}).finally(()=>{if(current)setProfileReady(true);});
    return () => { current=false; };
  }, [adapter, owner]);
  const load = useCallback(async (requestedHistory: number, cursor: string | undefined, current: () => boolean) => {
    if (!owner || !current()) return;
    setLoadError(''); setPaging(true);
    try {
      let result: Workspace;
      if (adapter.mode === 'fixture') {
        try { result = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Workspace ?? empty; } catch { result = empty; }
      } else {
        const response = await fetch(path+'?'+new URLSearchParams({ historyOffset:String(requestedHistory*20) }), { credentials:'same-origin',
          headers:cursor ? {[announcementHistoryCursorHeader]:cursor} : undefined });
        if (!response.ok) {
          if (current()) stopForReadAccess(response, onAccessDenied);
          const data = await response.json().catch(() => ({})) as { error?: string; message?: string };
          throw new Error(data.message ?? data.error ?? 'Could not load announcements ('+response.status+').');
        }
        result = await response.json() as Workspace;
      }
      if (current()) { setWorkspace(result); setLoadedHistoryPage(requestedHistory); }
    } catch (err) {
      if (current()) setLoadError(err instanceof Error ? err.message : 'Could not load announcements.');
    } finally { if (current()) setPaging(false); }
  }, [adapter.mode, onAccessDenied, owner, path, storageKey]);
  useEffect(() => {
    let current=true;
    void Promise.resolve().then(() => load(historyPage, historyCursor, () => current));
    return () => { current=false; };
  }, [load,revision,historyPage,historyCursor]);
  const [managedTargets,setManagedTargets]=useState<AnnouncementRolePickerTarget[]>();
  const [managedTargetStatus,setManagedTargetStatus]=useState<'idle'|'loading'|'ready'|'error'>('idle');
  const managedTargetsInFlight=useRef(false);
  async function loadManagedTargets(){
    if(managedTargetsInFlight.current) return;
    managedTargetsInFlight.current=true;
    setManagedTargetStatus('loading');
    try {
      const reply=await fetch(path+'?rolePickerTargets=1',{credentials:'same-origin'});
      if(!reply.ok){stopForReadAccess(reply,onAccessDenied);throw new Error();}
      const body=await reply.json() as {targets:AnnouncementRolePickerTarget[]};
      if(!Array.isArray(body.targets))throw new Error();
      setManagedTargets(body.targets);
      setManagedTargetStatus('ready');
    } catch {setManagedTargetStatus('error');}
    finally {managedTargetsInFlight.current=false;}
  }
  const loadResources=useCallback(async (current: () => boolean):Promise<AnnouncementResources>=>{
    if(adapter.mode==='fixture') return adapter.getEmbedsWorkspace(guildId);
    const result=await fetch(path+'?resources=1',{credentials:'same-origin'});
    if(!result.ok){
      if(current()) stopForReadAccess(result, onAccessDenied);
      throw new Error('Could not load Discord channels or uploaded images.');
    }
    return await result.json() as AnnouncementResources;
  },[adapter,guildId,onAccessDenied,path]);
  useEffect(() => {
    if (!owner) return;
    let current=true;
    void loadResources(()=>current).then(value=>{if(current){setResources(value);setChannelError('');setCheckingChannels(false);}},
      ()=>{if(current){setChannelError('Could not load Discord channels or uploaded images.');setCheckingChannels(false);}});
    return () => {current=false;};
  }, [loadResources,owner,revision,channelRevision]);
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
  const artworkFallback = artwork && artworkDraft.sendWithoutArtworkOnFailure && showArtworkFallback
    ? validateAnnouncementWithoutArtwork(message,sampleVariables.values) : null;
  const messageIssue = announcementComposerIssue(preview,artwork);
  const channelIssue = !channel ? 'Choose a Discord channel.' : artwork && !channel.botCanAttach ? 'Intendant cannot attach images in this channel.' :
    preview.rendered.embeds.length && !channel.botCanEmbed ? 'Intendant cannot send embeds in this channel.' : '';
  const disableOnly = Boolean(saved?.enabled && !draft.enabled && channelId === baseline.channelId && draft.dmEnabled === baseline.dmEnabled && draft.waitForScreening === baseline.waitForScreening && artwork === baseline.artwork &&
    JSON.stringify(message) === JSON.stringify(baseline.message) && JSON.stringify(artworkDraft) === JSON.stringify(baseline.design));
  const checkingDestinations=checkingChannels||(!resources&&!channelError);
  const destinationsUnavailable=Boolean(channelError || (resources && resources.channelsStatus!=='available'));
  const canUseDestinations=!checkingDestinations&&!destinationsUnavailable;
  const canSave=Boolean(workspace&&dirty&&!working&&(disableOnly||(canUseDestinations&&!channelIssue&&!messageIssue&&(!artwork||artworkSettings))));
  const draftDestinationIssue=checkingDestinations?'Waiting for Discord channel information.'
    : destinationsUnavailable?'Channel access is unavailable. Check Issues or retry.'
    : !destinations.length?(kind==='ban'?'Choose a private moderation channel the bot can post in. No eligible channel was found.':'No channel that the bot can post in was found. Check the bot’s channel access in Discord.')
    : !channel?(channelId?'The selected channel is unavailable. Choose another destination.':'Choose a Discord channel from Destination.')
    : channelIssue;
  const draftDetails=[draftDestinationIssue,messageIssue,artwork&&!artworkSettings?'Correct the invalid settings in Banner.':''].filter((issue):issue is string=>Boolean(issue));
  const draftLabel=disableOnly?'Ready to turn off'
    : checkingDestinations?'Checking destinations'
    : destinationsUnavailable?'Destinations unavailable'
    : draftDestinationIssue?'Destination needs attention'
    : draftDetails.length?'Message or banner needs attention'
    : dirty?'Draft ready to save':'Saved settings on';
  const draftSteps=disableOnly?[]:draftDetails;
  const testChannelId = testChannelIds[kind] ?? '';
  const testPayload = !messageIssue && (!artwork || artworkSettings)
    ? announcementTestPayload(kind,preview,artwork ? artworkSettings : null) : null;
  const testNeedsEmbeds = announcementPayloadUsesEmbeds(testPayload?.payload);
  const channelTestPermission = (option: typeof destinations[number]) =>
    artwork && !option.botCanAttach ? 'Attach Files' :
      testNeedsEmbeds && !option.botCanEmbed ? 'Embed Links' : '';
  const testOptions = destinations.map(option => {
    const permission=channelTestPermission(option);
    return permission ? {...option, disabled:true, detail:'Needs '+permission} : option;
  });
  const testDestinations = destinations.filter(option => !channelTestPermission(option));
  const testChannel = canUseDestinations ? testDestinations.find(option => option.id === testChannelId) : undefined;
  const testIssue=messageIssue || testPayload?.issue || (artwork && !artworkSettings ? 'Fix the banner settings before sending a test.' : '');
  const selectedTestDestination = destinations.find(option => option.id === testChannelId);
  const missingTestPermission = selectedTestDestination ? channelTestPermission(selectedTestDestination) : '';
  const testAccessDenied=testResult?.kind===kind&&testResult.deniedChannelId===testChannelId;
  const testChannelNeedsCheck=Boolean(testChannelId&&(testAccessDenied||missingTestPermission||!selectedTestDestination));
  const testChannelIssue = checkingDestinations ? 'Checking Discord channels...' : destinationsUnavailable
    ? (channelError || resources?.channelsNote || 'Discord channels are unavailable.')
    : missingTestPermission
    ? 'Intendant needs '+missingTestPermission+' in the selected test channel.'
    : testChannelId && !selectedTestDestination ? 'The selected test channel is no longer available.'
    : !testDestinations.length && destinations.length > 0
      ? 'No available channel has the permissions needed for this test layout. Open the list to see what each channel is missing.' : '';
  const currentTest=testPosts[kind];
  const [expiredToken,setExpiredToken]=useState<string>();
  useEffect(()=>{
    if(!currentTest) return;
    const {token,expiresAt}=currentTest.receipt;
    const timeout=window.setTimeout(()=>setExpiredToken(token),Math.max(0,expiresAt-Date.now()));
    return ()=>window.clearTimeout(timeout);
  },[currentTest]);
  const expiredTest=Boolean(currentTest&&expiredToken===currentTest.receipt.token);
  const testFormat=message.mode==='components_v2'?'v2':'classic';
  const canReplaceTest=Boolean(currentTest&&!expiredTest&&currentTest.channelId===testChannelId);
  const testArtPreparation=useRef<AbortController|null>(null);
  useEffect(()=>()=>testArtPreparation.current?.abort(),[guildId,kind]);
  async function sendAnnouncementTest(action:'send'|'replace'|'delete'='send') {
    if (testLock.current || working || (action!=='send'&&(!currentTest||expiredTest)) ||
        (action==='replace'&&!canReplaceTest) || (action==='send'&&currentTest&&!expiredTest) ||
        (action!=='delete'&&(!testChannel||testIssue||testAccessDenied))) return;
    testLock.current = true;
    setTesting(true);
    setTestResult(undefined);
    let deniedChannelId:string|undefined;
    try {
      if (adapter.mode === 'fixture') { setTestResult({kind, previewOnly:true}); return; }
      const session = await adapter.getSession();
      const request = { testSend:true, kind, testChannelId, testAction:action,
        ...(action==='send'?{}:{testReceipt:currentTest?.receipt.token}),
        ...(action==='delete'?{}:{message,artwork:artwork?artworkSettings:null}),
      };
      const key = JSON.stringify(request);
      const nonce = action!=='delete'?(previousTest.current?.key === key ? previousTest.current.nonce : crypto.randomUUID().replaceAll('-', '').slice(0,24)):undefined;
      if(nonce) previousTest.current = {key,nonce};
      const metadata={...request,nonce};
      let testArtwork: Blob|undefined;
      if(action!=='delete'&&artwork&&artworkSettings&&session.user&&resources?.guild.id===guildId){
        const memberProfile=bannerProfile({displayName:session.user.globalName??session.user.username,username:session.user.username});
        const at=previewAt, server=resources.guild.name;
        const values={...bannerVariables({memberId:session.user.id,profile:memberProfile,guildId,guildName:server,kind,title:name,at,members:125,boosts:8}),
          'timestamp.iso':new Date(at).toISOString()};
        const preparation=new AbortController();
        testArtPreparation.current=preparation;
        const local=await renderExactBanner({guildId,kind,design:artworkSettings,avatarUrl,localAssets:assetUrls,
          variables:{member:values['member.name'],server,rule:name,values}},preparation.signal);
        testArtPreparation.current=null;
        if(preparation.signal.aborted)return;
        if(local&&'blob' in local)testArtwork=packAnnouncementTestArtwork(metadata,local.blob);
      }
      const response = await fetch(path, { method:'POST', credentials:'same-origin',
        headers:{'Content-Type':testArtwork?announcementTestArtworkMime:'application/json','X-CSRF-Token':session.csrfToken??''}, body:testArtwork??JSON.stringify(metadata) });
      const result=await response.json().catch(()=>null) as {
        messageUrl?:string;error?:string;code?:string;deleted?:boolean;previousMessageUrl?:string;testReceipt?:{token:string;expiresAt:number};
      }|null;
      if (!response.ok) stopForWriteAccess(response.status,result?.code,onAccessDenied);
      if (!response.ok) {
        if(result?.code==='TEST_DESTINATION_DENIED')deniedChannelId=action==='delete'?currentTest?.channelId:testChannelId;
        throw new Error(result?.error ?? 'Discord did not confirm the test. Check the channel before retrying.');
      }
      if(action==='delete'){
        if(!result?.deleted) throw new Error('Discord did not confirm deletion. Check the channel before retrying.');
        setTestPosts(posts=>({...posts,[kind]:undefined}));
        setTestResult({kind,notice:'Test deleted.'});
      } else {
        const url=result?.messageUrl, receipt=result?.testReceipt;
        if(!url||!receipt) throw new Error('Discord did not confirm a manageable test. Check the channel before retrying.');
        setTestPosts(posts=>({...posts,[kind]:{url,channelId:testChannelId,format:testFormat,receipt}}));
        previousTest.current=null;
        setTestResult({kind,notice:result?.previousMessageUrl?'New test sent, but the previous test couldn’t be removed.':action==='replace'?'New test sent. Previous test removed.':'Test sent.',previousMessageUrl:result?.previousMessageUrl});
      }
    } catch (error) {
      setTestResult({kind,error:error instanceof Error?error.message:'Could not send the test.',deniedChannelId});
    } finally { testLock.current=false; setTesting(false); }
  }
  async function uploadBackground(blob: Blob, filename:string) {
    if (adapter.mode === 'fixture') {
      const id=crypto.randomUUID(), local=URL.createObjectURL(blob);
      localUrls.current.push(local); setAssetUrls(prev=>({...prev,[id]:local})); return id;
    }
    const session=await adapter.getSession();
    const response=await fetch(path+'?'+new URLSearchParams({background:filename}),{method:'POST',credentials:'same-origin',
      headers:{'Content-Type':'image/png','X-CSRF-Token':session.csrfToken??''},body:blob});
    const answer=await response.json().catch(()=>null) as {id?:string;error?:string;code?:string}|null;
    if(!response.ok) stopForWriteAccess(response.status,answer?.code,onAccessDenied);
    if(!response.ok||!answer?.id)throw new Error(answer?.error??'Background upload failed.');
    const id=answer.id, local=URL.createObjectURL(blob);
    localUrls.current.push(local); setAssetUrls(prev=>({...prev,[id]:local}));
    void loadResources(()=>true).then(setResources).catch(()=>{});
    return id;
  }
  const previewCard=useCallback(async (effectSignal?:AbortSignal)=>{
    const [,raw,previewGuild,server,member,avatar,at,scenario]=JSON.parse(artworkPreviewKey) as [BannerEvent,unknown,string,string,typeof previewMember,string|null,number,AnnouncementPreviewCase];
    const design=parseAnnouncementArtwork(raw);
    if(!design||adapter.mode==='fixture'||effectSignal?.aborted)return;
    activePreview.current?.abort();
    const controller=new AbortController();
    activePreview.current=controller;
    const signal=effectSignal?AbortSignal.any([effectSignal,controller.signal]):controller.signal;
    setPreviewing(true);setArtPreviewError('');
    try{
      const sample=announcementPreviewSample(scenario,{displayName:member.name,username:member.username});
      const values=bannerVariables({memberId:member.id,profile:sample.profile,guildId:previewGuild,guildName:server,kind,title:name,at,
        members:sample.members,boosts:sample.boosts,fallbackName:'Aster Lin'});
      const local=await renderExactBanner({ guildId:previewGuild,kind,design,avatarUrl:avatar??undefined,localAssets:assetUrls,
        variables:{member:values['member.name'],server,rule:name,values} }, signal);
      if(signal.aborted)return;
      if(local && 'blob' in local){
        setImagePreview({url:URL.createObjectURL(local.blob),key:artworkPreviewKey,kind,width:design.width,height:design.height,avatar:local.avatar});
        return;
      }
      // Never turn an unavailable browser renderer into background production CPU load.
      if(effectSignal)throw new Error('Automatic exact preview is unavailable. Try Render exact once.');
      // Manual compatibility fallback for browsers unable to run the local WebP encoder.
      const session=await adapter.getSession();
      if(signal.aborted)return;
      const cached=previewAvatarCache.current;
      const ask=(previewAvatarPng?:string)=>fetch(path,{method:'POST',signal,credentials:'same-origin',
        headers:{'Content-Type':'application/json','X-CSRF-Token':session.csrfToken??''},
        body:JSON.stringify({preview:true,previewAt,name,kind,artwork:design,...(previewCase==='standard'?{}:{previewCase}),...(previewAvatarPng?{previewAvatarPng}:{})})});
      const known=cached&&cached.url===visualAvatarUrl?cached.base64:undefined;
      let reply=await ask(known);
      if(!known&&visualAvatarUrl&&reply.headers.get('X-Intendant-Preview-Avatar')==='initials'&&!signal?.aborted){
        const base64=await bannerBrowserAvatarPng(visualAvatarUrl,signal);
        if(base64&&!signal?.aborted){
          const fallback=await ask(base64).catch(()=>null);
          if(fallback && !fallback.ok && !signal.aborted) {
            const error = await fallback.json().catch(()=>({})) as {code?:string};
            if (!signal.aborted) stopForWriteAccess(fallback.status,error.code,onAccessDenied);
          }
          if(fallback?.ok&&fallback.headers.get('X-Intendant-Preview-Avatar')==='browser'){
            previewAvatarCache.current={url:visualAvatarUrl,base64};
            void reply.body?.cancel().catch(()=>{});
            reply=fallback;
          }
        }
      }
      if(!reply.ok){
        const data=await reply.json().catch(()=>({})) as {error?:string;code?:string};
        if(!signal.aborted) stopForWriteAccess(reply.status,data.code,onAccessDenied);
        throw new Error(data.error || `Could not generate the exact preview (HTTP ${reply.status}).`);
      }
      const blob=await reply.blob();
      if(blob.type!=='image/webp')throw new Error('The preview did not return a WebP image.');
      if(!signal?.aborted)setImagePreview({url:URL.createObjectURL(blob),key:artworkPreviewKey,kind,width:design.width,height:design.height,avatar:reply.headers.get('X-Intendant-Preview-Avatar')});
    }catch(err){if(!signal?.aborted)setArtPreviewError(err instanceof Error?err.message:'Could not generate this preview.');}
    finally{if(activePreview.current===controller){activePreview.current=null;setPreviewing(false);}}
  },[adapter,artworkPreviewKey,assetUrls,visualAvatarUrl,kind,name,onAccessDenied,path,previewAt,previewCase]);
  useEffect(()=>{
    const panel=previewPanel.current;
    if(!artwork||!panel||typeof IntersectionObserver==='undefined')return;
    const observer=new IntersectionObserver(([entry])=>setPreviewVisible(Boolean(entry?.isIntersecting)),{threshold:0.05});
    observer.observe(panel);
    return()=>observer.disconnect();
  },[artwork]);
  useEffect(()=>{
    if(!artwork||!autoRender||!showExport||!previewVisible||!previewInputsReady||hasCurrentRender||adapter.mode==='fixture')return;
    const controller=new AbortController();
    const timer=window.setTimeout(()=>void previewCard(controller.signal),1100);
    return()=>{window.clearTimeout(timer);controller.abort();};
  },[adapter.mode,artwork,autoRender,showExport,previewVisible,previewInputsReady,hasCurrentRender,previewCard]);
  useEffect(()=>()=>activePreview.current?.abort(),[artworkPreviewKey]);
  async function save() {
    if (!canSave) return;
    setWorking(true); setNotice(''); setSaveError('');
    try {
      const dmEnabled = (kind === 'join' || kind === 'ban') && draft.dmEnabled;
      const input={name,kind,channelId,message,defaultEvent:true,enabled:draft.enabled,waitForScreening:draft.waitForScreening,
        dmEnabled, artwork:artwork?artworkSettings:null, disabledArtwork:!artwork?artworkSettings:null};
      const id=saved?.id??defaultBannerRuleId(kind);
      if(adapter.mode!=='fixture'){
        const session=await adapter.getSession();
        const body=disableOnly?{id,enabled:false,toggleOnly:true}:saved?{...input,id}:input;
        const response=await fetch(path,{method:saved?'PATCH':'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-CSRF-Token':session.csrfToken??''},
          body:JSON.stringify(body)});
        if(!response.ok){
          const data=await response.json().catch(()=>({})) as {error?:string;message?:string;code?:string};
          stopForWriteAccess(response.status,data.code,onAccessDenied);
          throw new Error(data.message??data.error??'Could not save ('+response.status+').');
        }
      }
      const row:SavedEvent=disableOnly&&saved?{...saved,enabled:0}:{id,name,kind,enabled:Number(input.enabled),channel_id:channelId,
        wait_for_screening:Number(input.waitForScreening), dm_enabled:Number(dmEnabled), message, artwork_json:input.artwork?JSON.stringify(input.artwork):null,disabled_artwork:input.disabledArtwork};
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
  const history = (workspace?.recentDeliveries??[]).map(delivery=>({
    delivery, event:deliveryEvent(delivery.rule_id), outcome:describeDelivery(delivery,adapter.mode==='fixture'),
  }));
  const visibleHistory=history.filter(({event,outcome})=>
    (historyEvent==='all'||event===historyEvent) && (historyFilter==='all'||outcome.filter===historyFilter));
  const currentEventDelivery=history.find(({event})=>event===kind);
  const recordedChannelId=currentEventDelivery?.delivery.channel_id;
  const recordedChannel=resources?.availableChannels.find(candidate=>candidate.id===recordedChannelId)?.name;
  const recordedSavedChannel=saved?.channel_id;
  const recordedQueuedAt=deliveryTimestamp(currentEventDelivery?.delivery.queued_at);
  const recordedAttemptAt=deliveryTimestamp(currentEventDelivery?.delivery.attempted_at);
  const currentEventUrl=currentEventDelivery
    ? confirmedDiscordMessageUrl(guildId,currentEventDelivery.delivery.channel_id,currentEventDelivery.outcome) : null;
  const currentEventReason=describeDeliveryReason(currentEventDelivery?.delivery.error_code??null);
  const eventEvidenceLabel=loadError?'Last successful history check':paging?'Previous history page':'On this history page';
  function nextHistoryPage() {
    const boundary=workspace?.recentDeliveries.at(-1);
    if (!boundary || !workspace?.moreDeliveries || paging || loadError || historyPage!==loadedHistoryPage) return;
    setHistoryPaging({page:historyPage+1,
      cursors:[...historyPaging.cursors.slice(0,historyPage),encodeAnnouncementHistoryCursor(boundary)]});
  }
  function reviewCurrentEventHistory() {
    setHistoryEvent(kind);
    setHistoryFilter('all');
    if (historyDetails.current) historyDetails.current.open = true;
    historySummary.current?.focus();
  }
  if (!owner) return <section className="p-6"><h1 className="text-2xl font-semibold">Announcements</h1><p className="mt-3">Only the server owner can manage announcements.</p></section>;
  return <main className="mx-auto flex w-full min-w-0 max-w-none flex-col gap-5 p-4 md:p-6 2xl:px-8">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-2xl font-semibold tracking-tight">Announcements</h1>
      <a href={buildDashboardPath({guildId,tab:'issues'})+'#announcement-delivery'} target="_blank" rel="noreferrer"
        className="text-xs text-muted-foreground underline underline-offset-4" aria-label="View announcement delivery in Diagnostics (new tab)">Diagnostics</a>
    </header>
    {(loadError || channelError) && <Alert role="alert"><AlertDescription className="flex flex-wrap items-center gap-2">{loadError || channelError}<Button variant="outline" size="sm" onClick={() => refresh(n => n + 1)}>Retry</Button></AlertDescription></Alert>}
    {!workspace ? !loadError && <section className="grid gap-4" aria-label="Loading announcements"><Skeleton className="h-10 w-full" /><Skeleton className="h-48 w-full" /></section> :
    <Tabs value={kind} onValueChange={selectEvent} className="w-full min-w-0 gap-4">
      <TabsList aria-label="Announcement types" variant="line" className="grid h-auto w-full max-w-full grid-cols-4 border-b px-0 pb-1">
        {(Object.keys(eventInfo) as BannerEvent[]).map(event=>{
          const info=eventInfo[event], Icon=info.icon, row=workspace.eventRules?.find(item=>item.kind===event);
          const changed=drafts[event] && JSON.stringify(drafts[event])!==JSON.stringify(fromSaved(event,row));
          const savedState = row ? (row.enabled ? 'Saved on' : 'Saved off') : 'Not set';
          return <TabsTrigger key={event} value={event} aria-label={info.label} aria-describedby={'announcement-state-'+event+(changed ? ' unsaved-'+event : '')} disabled={working} className="min-w-0 flex-col gap-0.5 py-2 text-xs sm:text-sm">
            <span className="flex items-center gap-1.5"><Icon className="hidden sm:block"/><span>{info.label}</span></span>
            <span id={'announcement-state-'+event} className="text-[10px] font-normal text-muted-foreground">{savedState}</span>
            {changed && <><span aria-hidden="true" title="Unsaved changes" className="size-1.5 shrink-0 rounded-full bg-current"/><span id={'unsaved-'+event} className="sr-only">Unsaved changes</span></>}
          </TabsTrigger>;
        })}
      </TabsList>
      <TabsContent key={kind} value={kind} className="grid min-w-0 gap-4">
        <Card><CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <CardTitle>{eventInfo[kind].label} announcement</CardTitle>
            <CardDescription>{eventInfo[kind].description}</CardDescription>
          </div>
          <label className="flex select-none items-center gap-2 text-sm font-medium">
            <Switch className="rounded-full [&_[data-slot=switch-thumb]]:rounded-full [&_[data-slot=switch-thumb]]:data-[state=checked]:translate-x-3" aria-label={eventInfo[kind].label+' announcement'} checked={draft.enabled} disabled={working} onCheckedChange={checked=>update({enabled:checked})}/>
            {draft.enabled?'On':'Off'}
          </label>
        </CardHeader><CardContent className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {dirty ? <p className="text-xs text-muted-foreground">Unsaved settings · Saved: {baseline.enabled?'On':'Off'}</p> : <span />}
            <Button type="button" variant="ghost" size="sm" onClick={reviewCurrentEventHistory}>Review {eventInfo[kind].label} history</Button>
          </div>
          <DiscordChannelPicker className="max-w-xl" label="Destination" disabled={!canUseDestinations||working}
            value={channelId} onChange={channelId=>update({channelId})}
            placeholder={resources?.channelsStatus==='available'?(destinations.length?'Choose a channel':kind==='ban'?'No eligible private channels':'No writable channels'):resources?'Channels unavailable':'Loading channels'}
            unavailableLabel="Previously selected channel (unavailable)" choices={destinations}/>
          {resources && resources.channelsStatus!=='available' && <p className="text-xs text-muted-foreground">{resources.channelsNote || 'Discord channels are not available.'}</p>}
          {kind==='ban' && <p className="text-xs text-muted-foreground">Use a channel hidden from @everyone.</p>}
          {canUseDestinations&&channelId&&channelIssue&&<a className="w-fit text-xs underline underline-offset-4" target="_blank" rel="noreferrer"
            href={buildDashboardPath({guildId,tab:'channel-directory',query:{channelTarget:channelId}})}>Check destination permissions (new tab)</a>}
          {(kind==='join' || kind==='ban') && <div className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2">
            <div>
              <p className="text-sm font-medium">Also send a DM</p>
              <p className="text-xs text-muted-foreground">Sends a copy if the member allows DMs.</p>
            </div>
            <Switch className="rounded-full [&_[data-slot=switch-thumb]]:rounded-full [&_[data-slot=switch-thumb]]:data-[state=checked]:translate-x-3"
              aria-label={eventInfo[kind].label+' direct message'} checked={draft.dmEnabled} disabled={working}
              onCheckedChange={checked=>update({dmEnabled:checked})}/>
          </div>}
          {dirty && <DraftPreflight label={draftLabel} details={draftSteps}
            setupPath={adapter.mode!=='fixture' && !disableOnly && (draft.enabled||dirty) && resources?.channelsStatus==='not_installed'
              ? buildDashboardPath({guildId,tab:'setup'}) : undefined}/>}
        </CardContent></Card>
        <Card className="overflow-visible"><CardHeader><CardTitle ref={messageHeading} tabIndex={-1}>Message</CardTitle>
          {savedMessages.length > 0 && <details className="rounded-md border border-border p-3">
            <summary className="cursor-pointer text-sm font-medium">Copy a saved message</summary>
            <div className="mt-3 grid max-w-md gap-2">
              <StudioSelect label="Copy message from" value={sourceMessage ? messageSource : ''}
                onChange={value => setMessageSource(isBannerEvent(value) ? value : '')}
                options={savedMessages.map(row => ({value: row.kind, label: eventInfo[row.kind].label}))}
                placeholder="Choose an announcement" disabled={working}/>
              <p className="text-xs text-muted-foreground">Copies the message only. Your channel, banner, and delivery settings stay unchanged.</p>
              <Button ref={copyMessageButton} type="button" variant="outline" size="sm" className="justify-self-start"
                disabled={!sourceMessage || working} onClick={() => {
                  if (JSON.stringify(message) !== JSON.stringify(baseline.message)) setConfirmMessageCopy(true);
                  else copySavedMessage();
                }}>Copy to message draft</Button>
            </div>
          </details>}
          <AnnouncementLayoutTransfer key={guildId+':'+kind} guildId={guildId} value={message} variables={sampleVariables.values}
            hasArtwork={artwork} bannerPreviewUrl={artwork && imagePreview?.key===artworkPreviewKey ? imagePreview.url : undefined} channels={resources?.linkChannels??resources?.availableChannels??[]} assets={resources?.mediaAssets??[]}
            disabled={working} onApply={next=>update({message:next})}/>
          <AlertDialog open={confirmMessageCopy} onOpenChange={setConfirmMessageCopy}>
            <AlertDialogContent onCloseAutoFocus={event => {
              event.preventDefault();
              const button = copyMessageButton.current;
              if (button && !button.disabled) button.focus();
              else messageHeading.current?.focus();
            }}>
              <AlertDialogHeader><AlertDialogTitle>Replace this message draft?</AlertDialogTitle>
                <AlertDialogDescription>Your unsaved message edits will be replaced. Nothing is saved or sent.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter><AlertDialogCancel>Keep editing</AlertDialogCancel>
                <AlertDialogAction disabled={!sourceMessage || working} onClick={copySavedMessage}>Replace message</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </CardHeader>
          <CardContent className="min-w-0"><fieldset disabled={working} className="min-w-0"><AnnouncementMessageBuilder key={kind} value={message} onChange={next=>update({message:next})} variables={sampleVariables.values} hasArtwork={artwork} mediaAssets={resources?.mediaAssets} guildId={guildId}
            linkChannels={resources?.linkChannels ?? resources?.availableChannels}
            rolePickerLinks={adapter.mode==='fixture'?undefined:{status:managedTargetStatus,targets:managedTargets??[],load:()=>void loadManagedTargets()}} bannerPreviewUrl={artwork && imagePreview?.key===artworkPreviewKey ? imagePreview.url : undefined}/></fieldset></CardContent>
        </Card>
        <Card className="overflow-visible"><CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5"><CardTitle>Banner</CardTitle><CardDescription>Add a generated image with the member’s Discord profile photo.</CardDescription></div>
          <label className="flex items-center gap-2 text-sm"><Switch className="rounded-full [&_[data-slot=switch-thumb]]:rounded-full [&_[data-slot=switch-thumb]]:data-[state=checked]:translate-x-3" aria-label="Attach a generated banner" checked={artwork} disabled={working} onCheckedChange={checked=>update({artwork:checked})}/>{artwork?'On':'Off'}</label>
        </CardHeader>
        <CardContent className="grid min-w-0 gap-4">
          <section aria-label="Import banner design" className="grid min-w-0 gap-2 rounded-md border border-border p-3">
            <h3 className="text-sm font-medium">Import design from another event</h3>
            {savedBanners.length>0 ? <>
              <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                <StudioSelect label="Saved banner" value={sourceBanner?.event??''} disabled={working}
                  onChange={value=>setReuseSource(isBannerEvent(value)?value:'')}
                  options={savedBanners.map(({event})=>({value:event,label:eventInfo[event].label}))} placeholder="Choose an event"/>
                <StudioSelect label="Import option" value={importBannerMode} disabled={working}
                  onChange={value=>setImportBannerMode(value==='full'?'full':'design')}
                  options={{design:'Design only (keep wording)',full:'Design and source wording'}}/>
              </div>
              <p className="text-xs text-muted-foreground">Only changes this banner draft. The message, channel, and delivery settings stay unchanged.{!artwork?' Turn on the banner to preview or attach it.':''}</p>
              {importedBanner&&'error' in importedBanner&&<p role="status" className="text-xs text-muted-foreground">{importedBanner.error} Choose Design and source wording to import the complete layout.</p>}
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm"
                  disabled={working||!importedBanner||'error' in importedBanner} onClick={reuseBanner}>Import into banner draft</Button>
                {!artwork&&undo.length>0&&<Button type="button" variant="ghost" size="sm" disabled={working} onClick={()=>changeHistory(true)}>Undo banner change</Button>}
              </div>
            </>:<p className="text-xs text-muted-foreground">Save a banner in another event to use it here.</p>}
          </section>

      {artwork && <fieldset disabled={working} className="grid min-w-0 gap-5 lg:grid-cols-[minmax(330px,.85fr)_minmax(0,1.25fr)] 2xl:grid-cols-[minmax(370px,.8fr)_minmax(0,1.3fr)]">
        <legend className="sr-only">Banner editor</legend>
        <Tabs defaultValue="layout" onValueChange={panel=>{if(panel==='layers')setShowExport(false);else if(autoRender)setShowExport(true);}} className="order-2 min-w-0 lg:order-1">
          <TabsList aria-label="Banner controls" variant="line" className="grid h-auto w-full grid-cols-4 border-b px-0">
            <TabsTrigger value="layout" className="min-w-0 py-2 text-xs sm:text-sm">Canvas</TabsTrigger>
            <TabsTrigger value="text" className="min-w-0 py-2 text-xs sm:text-sm">Text</TabsTrigger>
            <TabsTrigger value="images" className="min-w-0 py-2 text-xs sm:text-sm">Photos</TabsTrigger>
            <TabsTrigger value="layers" className="min-w-0 py-2 text-xs sm:text-sm">Layers</TabsTrigger>
          </TabsList>
          <TabsContent value="layout" className="grid min-w-0 content-start gap-4 py-2">
            {workspace&&<AnnouncementSharedAppearance key={kind} source={artworkDraft}
              targets={(Object.keys(eventInfo) as BannerEvent[]).filter(event=>event!==kind).map(event=>({
                event,label:eventInfo[event].label,
                design:(drafts[event]??fromSaved(event,workspace.eventRules?.find(row=>row.kind===event))).design,
              }))}
              onApply={updates=>{
                artGesture.current=null;
                setDrafts(current=>{
                  const next={...current};
                  for(const {event,design} of updates) {
                    const existing=next[event]??fromSaved(event,workspace.eventRules?.find(row=>row.kind===event));
                    next[event]={...existing,design};
                  }
                  return next;
                });
                setArtHistory(current=>{
                  const next={...current};
                  for(const {event,previous} of updates) {
                    next[event]={undo:[...(next[event]?.undo??[]).slice(-39),previous],redo:[]};
                  }
                  return next;
                });
              }}/>}
            <section aria-label="Canvas size and shape" className="grid min-w-0 gap-3 rounded-md border border-border p-3">
              <div><h3 className="text-balance text-sm font-medium">Canvas size and shape</h3>
                <p className="text-pretty text-xs text-muted-foreground">Changes the whole banner. A corner radius above zero leaves transparent space outside the card.</p></div>
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <StudioSelect label="Canvas preset" value={artworkDraft.width+'x'+artworkDraft.height} onChange={value=>{const [width,height]=value.split('x').map(Number);if(width&&height)updateArtwork({width,height});}}
                options={[{value:artworkDraft.width+'x'+artworkDraft.height,label:artworkDraft.width+' x '+artworkDraft.height+' px (current)'}, ...[[1400,400,'Wide HD'],[960,320,'Wide'],[900,450,'Standard'],[1024,500,'Wide landscape'],[800,450,'Landscape'],[560,560,'Square']]
                  .filter(([w,h])=>w!==artworkDraft.width||h!==artworkDraft.height).map(([w,h,label])=>({value:w+'x'+h,label:label+' ('+w+' x '+h+')'}))]}/>
                <BannerNumber name="Width (px)" min={320} max={Math.min(announcementCanvasMaxWidth, announcementTextOffsetMax,Math.floor(announcementCanvasMaxPixels/artworkDraft.height))} value={artworkDraft.width} onChange={width=>updateArtwork({width})}/>
                <BannerNumber name="Height (px)" min={180} max={Math.min(600,Math.floor(announcementCanvasMaxPixels/artworkDraft.width))} value={artworkDraft.height} onChange={height=>updateArtwork({height})}/>
                <BannerAdjustment name="Banner corner radius (px)" min={0} max={300} value={artworkDraft.canvasRadius??0} onChange={canvasRadius=>updateArtwork({canvasRadius})}/>
              </div>
            </section>
            <section aria-label="Layout and spacing" className="grid min-w-0 gap-3 rounded-md border border-border p-3">
              <div><h3 className="text-balance text-sm font-medium">Layout and spacing</h3>
                <p className="text-pretty text-xs text-muted-foreground">Arrange the profile picture and text within the banner.</p></div>
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <StudioSelect label="Avatar layout" value={artworkDraft.layout} disabled={Boolean(artworkDraft.layers)} options={{left:'Avatar left',right:'Avatar right',centered:'Avatar above text','text-only':'Text only'}}
                onChange={layout=>updateArtwork({layout:layout as AnnouncementArtworkSettings['layout']})}/>
                <BannerAdjustment name="Canvas inset (px)" min={0} max={64} value={artworkDraft.inset??Math.min(64,Math.max(18,Math.floor(artworkDraft.width/20)))} onChange={inset=>updateArtwork({inset})}/>
              </div>
            {!artworkDraft.layers&&artworkDraft.layout!=='text-only'&&<div className="grid gap-3 sm:grid-cols-2">
              <BannerAdjustment name="Avatar size (%)" min={50} max={170} value={artworkDraft.avatarScale??100} onChange={avatarScale=>updateArtwork({avatarScale})}/>
              <BannerAdjustment name="Space around avatar (px)" min={0} max={64} value={artworkDraft.avatarGap??Math.max(10,Math.floor(artworkDraft.height/16))} onChange={avatarGap=>updateArtwork({avatarGap})}/>
            </div>}
            </section>
            <details className="rounded-md border border-border p-3">
              <summary className="cursor-pointer select-none text-sm font-medium">Background colors and pattern</summary>
              <p className="my-2 text-pretty text-xs text-muted-foreground">Changes what sits behind your photos and text. Use Photos to upload or crop an image.</p>
              <div className="grid min-w-0 gap-3">
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              {(['background','foreground','accent'] as const).map(key=><BannerColor key={key} name={key[0].toUpperCase()+key.slice(1)} value={artworkDraft[key]} onChange={value=>updateArtwork({[key]:value})}/>)}
                <label className="flex min-h-9 items-center gap-2 text-sm"><Switch checked={Boolean(artworkDraft.gradientEnd)} onCheckedChange={checked=>updateArtwork({gradientEnd:checked?artworkDraft.accent:undefined})}/>Gradient background</label>
                {artworkDraft.gradientEnd&&<>
                  <BannerColor name="Gradient end color" value={artworkDraft.gradientEnd} onChange={gradientEnd=>updateArtwork({gradientEnd})}/>
                  <StudioSelect label="Gradient direction" value={artworkDraft.gradientDirection??'down'} options={{down:'Top to bottom',right:'Left to right',diagonal:'Diagonal'}} onChange={v=>updateArtwork({gradientDirection:v as AnnouncementArtworkSettings['gradientDirection']})}/>
                </>}
                <StudioSelect label="Background pattern" value={artworkDraft.pattern??''} options={{'':'None',dots:'Dots',grid:'Grid',diagonal:'Diagonal lines'}} onChange={v=>updateArtwork({pattern:(v||undefined) as AnnouncementArtworkSettings['pattern']})}/>
                {artworkDraft.pattern&&<>
                  <BannerColor name="Pattern color" value={artworkDraft.patternColor??artworkDraft.accent} onChange={patternColor=>updateArtwork({patternColor})}/>
                  <BannerAdjustment name="Pattern spacing (px)" min={12} max={80} value={artworkDraft.patternSpacing??24} onChange={patternSpacing=>updateArtwork({patternSpacing})}/>
                  <BannerAdjustment name="Pattern opacity (%)" min={5} max={60} value={artworkDraft.patternOpacity??20} onChange={patternOpacity=>updateArtwork({patternOpacity})}/>
                </>}
              </div>
            <PaletteLibrary guildId={guildId} fixture={adapter.mode==='fixture'} onApply={colors=>updateArtwork({...colors,gradientEnd:colors.gradientEnd})}
              manage={{colors:artworkDraft,csrfToken:async ()=>(await adapter.getSession()).csrfToken??''}}/>
              </div>
            </details>
            <details className="rounded-md border border-border p-3">
              <summary className="cursor-pointer select-none text-sm font-medium">Frame and edge accents</summary>
              <p className="my-2 text-pretty text-xs text-muted-foreground">Styles the outside edge of the whole banner, not a photo border.</p>
              <div className="grid min-w-0 gap-3">
            <BannerFrameControls value={artworkDraft} patch={updateArtwork}/>
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <StudioSelect label="Accent placement" value={edge} options={{none:'No accent',bottom:'Bottom edge',top:'Top edge',frame:'Full frame'}}
                onChange={next=>updateArtwork({edge:next as AnnouncementArtworkSettings['edge']})}/>
              <BannerAdjustment name="Accent opacity (%)" min={0} max={100} value={artworkDraft.accentOpacity??100} onChange={accentOpacity=>updateArtwork({accentOpacity})}/>
              <p className="text-xs text-muted-foreground sm:col-span-2">Set accent opacity to 0 for a transparent edge. It won’t hide your text, image, or avatar.</p>
              </div>
            <details className="rounded-md border p-3"><summary className="cursor-pointer select-none text-sm font-medium">Frame and portrait presets</summary>
              <p className="mb-3 mt-2 text-xs text-muted-foreground">Try a coordinated frame, avatar border, and shadow without changing your text or images.</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={()=>applyLook('clean')}>Clean</Button>
                <Button type="button" size="sm" variant="outline" onClick={()=>applyLook('studio')}>Studio portrait</Button>
                <Button type="button" size="sm" variant="outline" onClick={()=>applyLook('glow')}>Blue glow</Button>
              </div></details>
              </div>
            </details>
            <section aria-label="Export and Discord placement" className="grid min-w-0 gap-3 rounded-md border border-border p-3">
              <div><h3 className="text-balance text-sm font-medium">Export and Discord placement</h3>
                <p className="text-pretty text-xs text-muted-foreground">Banners are always rendered as lossless WebP. Choose where the banner appears in the message.</p></div>
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <StudioSelect label="Banner position in Discord" value={artworkDraft.placement??'below'} options={{auto:'Automatic',above:'Above message',below:'Attachment below message',...(message.mode!=='components_v2'?{embed:'Inside an embed'}:{})}}
                onChange={placement=>updateArtwork({placement:placement as AnnouncementArtworkSettings['placement']})}/>
              </div>
              <label className="flex min-h-9 items-center gap-2 text-sm">
                <Switch checked={artworkDraft.sendWithoutArtworkOnFailure===true}
                  onCheckedChange={enabled=>{updateArtwork({sendWithoutArtworkOnFailure:enabled||undefined});setShowArtworkFallback(false);}}/>
                Send the message if the banner fails
              </label>
              {artworkDraft.sendWithoutArtworkOnFailure&&<div className="grid min-w-0 gap-2">
                <Button type="button" variant="outline" size="sm" className="justify-self-start"
                  aria-expanded={showArtworkFallback} onClick={()=>setShowArtworkFallback(v=>!v)}>
                  {showArtworkFallback?'Hide fallback preview':'Preview without banner'}
                </Button>
                {showArtworkFallback&&<div className="grid min-w-0 gap-2">
                  <p className="text-xs text-muted-foreground">Preview only. Test sends still require the banner.</p>
                  {artworkFallback?<EmbedPreview messageMode={message.mode==='components_v2'?'components_v2':'classic'}
                    validation={artworkFallback} senderName="Intendant" previewWidth={fallbackPreviewWidth} onPreviewWidthChange={setFallbackPreviewWidth} timestampLocale="en-US"/>:
                    <p role="status" className="text-xs text-muted-foreground">Nothing can be sent without the banner. Add message content to use the fallback.</p>}
                </div>}
              </div>}
            </section>
          </TabsContent>
          <TabsContent value="text" className="grid min-w-0 content-start gap-4 py-2">
            {artworkDraft.layers ? <p className="text-sm text-muted-foreground">Custom banners edit each text box in Layers. The text styles here apply to preset layouts.</p> : <>
              <div className="grid gap-2">
                <p className="text-sm font-medium">Type presets</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={()=>updateArtwork(bannerTypePreset('name'))}>Name leads</Button>
                  <Button type="button" variant="outline" size="sm" onClick={()=>updateArtwork(bannerTypePreset('eyebrow'))}>Event above name</Button>
                  <Button type="button" variant="outline" size="sm" onClick={()=>updateArtwork(bannerScriptNamePairing())}>Script + bold name</Button>
                  <Button type="button" variant="outline" size="sm" onClick={()=>updateArtwork(bannerTypePreset('event'))}>Event leads</Button>
                  <Button type="button" variant="outline" size="sm" onClick={()=>updateArtwork({...bannerTypePreset('event'),layout:'centered',avatarScale:150,textAlign:'center',avatarGap:10,edge:'none'})}>Centered welcome</Button>
                </div>
              </div>
              <div className="grid gap-3">
                <BannerTextField label="Title text" value={artworkDraft.title??'{event.title}'} onChange={title=>updateArtwork({title})}/>
                <BannerTextField label="Subtitle text" value={artworkDraft.subtitle??'{member.name} / {server.name}'} onChange={subtitle=>updateArtwork({subtitle})}/>
                <p className="text-xs text-muted-foreground">Leave either line blank to hide it. Variables use the member and event details when Discord posts the banner.</p>
              </div>
              <h3 className="text-balance text-sm font-medium">Text colors</h3>
              <BannerTextColors title={artworkDraft.titleColor} subtitle={artworkDraft.subtitleColor}
                foreground={artworkDraft.foreground} onChange={updateArtwork}/>
              <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
                <StudioSelect label="Line order" value={artworkDraft.textOrder??'title-first'} options={{'title-first':'Title above subtitle','subtitle-first':'Subtitle above title'}} onChange={v=>updateArtwork({textOrder:v as AnnouncementArtworkSettings['textOrder']})}/>
                <StudioSelect label="Text alignment" value={artworkDraft.textAlign??''} options={{'':'Match layout',left:'Left',center:'Center',right:'Right'}} onChange={v=>updateArtwork({textAlign:(v||undefined) as AnnouncementArtworkSettings['textAlign']})}/>
                <StudioSelect label="Vertical alignment" value={artworkDraft.verticalAlign??'center'} options={{top:'Top',center:'Middle',bottom:'Bottom'}} onChange={v=>updateArtwork({verticalAlign:v as AnnouncementArtworkSettings['verticalAlign']})}/>
                <BannerAdjustment name="Space between lines (px)" min={0} max={48} value={artworkDraft.textGap??Math.max(10,Math.floor(artworkDraft.height/16))} onChange={textGap=>updateArtwork({textGap})}/>
              </div>
              <details className="rounded-md border p-3">
                <summary className="cursor-pointer select-none text-sm font-medium">Fine positioning</summary>
                <div className="mt-3 grid gap-3">
                  <p className="text-xs text-muted-foreground">Move either line without shifting the avatar or the other line. Positive values move right or down.</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <BannerAdjustment name="Title horizontal offset (px)" min={-announcementTextOffsetMax} max={announcementTextOffsetMax} value={artworkDraft.titleOffsetX??0} onChange={titleOffsetX=>updateArtwork({titleOffsetX})}/>
                    <BannerAdjustment name="Title vertical offset (px)" min={-announcementTextOffsetMax} max={announcementTextOffsetMax} value={artworkDraft.titleOffsetY??0} onChange={titleOffsetY=>updateArtwork({titleOffsetY})}/>
                    <BannerAdjustment name="Subtitle horizontal offset (px)" min={-announcementTextOffsetMax} max={announcementTextOffsetMax} value={artworkDraft.subtitleOffsetX??0} onChange={subtitleOffsetX=>updateArtwork({subtitleOffsetX})}/>
                    <BannerAdjustment name="Subtitle vertical offset (px)" min={-announcementTextOffsetMax} max={announcementTextOffsetMax} value={artworkDraft.subtitleOffsetY??0} onChange={subtitleOffsetY=>updateArtwork({subtitleOffsetY})}/>
                  </div>
                  <Button type="button" size="sm" variant="ghost" className="justify-self-start"
                    disabled={!artworkDraft.titleOffsetX&&!artworkDraft.titleOffsetY&&!artworkDraft.subtitleOffsetX&&!artworkDraft.subtitleOffsetY}
                    onClick={()=>updateArtwork({titleOffsetX:undefined,titleOffsetY:undefined,subtitleOffsetX:undefined,subtitleOffsetY:undefined})}>Reset text position</Button>
                </div>
              </details>
              <details className="rounded-md border p-3"><summary className="cursor-pointer select-none text-sm font-medium">Title font and effects</summary><div className="mt-3">
                <BannerTypeControls prefix="Title" value={artworkDraft.titleStyle??bannerTextDefaults} patch={next=>updateArtwork({titleStyle:{...bannerTextDefaults,...artworkDraft.titleStyle,...next}})}/>
              </div></details>
              <details className="rounded-md border p-3"><summary className="cursor-pointer select-none text-sm font-medium">Subtitle font and effects</summary><div className="mt-3">
                <BannerTypeControls prefix="Subtitle" value={artworkDraft.subtitleStyle??{...bannerTextDefaults,fontSize:21}} patch={next=>updateArtwork({subtitleStyle:{...bannerTextDefaults,fontSize:21,...artworkDraft.subtitleStyle,...next}})}/>
              </div></details>
            </>}
          </TabsContent>
          <TabsContent value="images" className="grid min-w-0 gap-3 py-2">
            <p className="text-pretty text-xs text-muted-foreground">Edit the background photo and profile picture here. Whole-banner corners and borders are under Canvas.</p>
            <BannerDesignControls value={artworkDraft} patch={updateArtwork} assets={resources?.mediaAssets??[]} upload={uploadBackground}/>
          </TabsContent>
          <TabsContent value="layers" className="min-w-0 py-2">
            <AnnouncementLayerEditor layers={artworkDraft.layers} foreground={artworkDraft.foreground} accent={artworkDraft.accent}
              onChange={layers=>updateArtwork({layers})} media={resources?.mediaAssets??[]}/>
          </TabsContent>
          {!artworkSettings&&<p role="alert" className="text-sm text-destructive">{shadowBudgetExceeded?'This design has too much combined shadow coverage. Reduce blur or spread, or turn off a layer shadow.':'Check the layers and text. The canvas supports up to 1,400 px wide, within the 600,000-pixel limit.'}</p>}
        </Tabs>
        <div id="announcement-banner-preview" ref={previewPanel} className="order-1 min-w-0 rounded-lg border border-border bg-muted/20 p-3 lg:sticky lg:top-16 lg:order-2 lg:self-start">
          <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <h3 className="text-sm font-semibold">Banner preview</h3>
              <p role="status" className="text-xs font-medium">{previewLabel}</p>
              <p className="text-xs text-muted-foreground">{previewExplanation}</p>
            </div>
            {adapter.mode!=='fixture'&&<div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" aria-pressed={!showExport} onClick={()=>{setShowExport(false);setActualPixels(false);}}>Edit canvas</Button>
              <Button type="button" size="sm" variant="outline" aria-pressed={showExport} disabled={!artworkSettings||previewing}
                onClick={()=>{setShowExport(true);void previewCard();}}>{previewing?'Rendering':artPreviewError?'Retry exact preview':'Render exact'}</Button>
            </div>}
          </div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1" aria-label="Preview zoom">
              <Button type="button" variant="ghost" size="sm" disabled={!nativeView&&zoom<=50} onClick={()=>{setActualPixels(false);setZoom(v=>v>50?v-25:v);}} aria-label="Zoom out">-</Button>
              <Button type="button" variant="outline" size="sm" onClick={()=>{setActualPixels(false);setZoom(100);}}>{zoom===100||nativeView?'Fit':zoom+'% of fit'}</Button>
              <Button type="button" variant="ghost" size="sm" disabled={!nativeView&&zoom>=225} onClick={()=>{setActualPixels(false);setZoom(v=>v<225?v+25:v);}} aria-label="Zoom in">+</Button>
              {exact&&<Button type="button" size="sm" variant="outline" aria-label="Actual pixels (1:1)" aria-pressed={nativeView} onClick={()=>setActualPixels(v=>!v)}>1:1</Button>}
            </div>
            <Button type="button" variant="outline" size="sm" aria-pressed={phonePreview}
              onClick={()=>{setPhonePreview(v=>!v);setActualPixels(false);setZoom(100);}}>Phone width</Button>
            <div className="flex flex-wrap items-center gap-1" aria-label="Design history">
              <Button type="button" variant="ghost" size="sm" disabled={!undo.length} onClick={()=>changeHistory(true)}>Undo</Button>
              <Button type="button" variant="ghost" size="sm" disabled={!redo.length} onClick={()=>changeHistory(false)}>Redo</Button>
            </div>
          </div>
          <div className="mb-3 max-w-xs">
            <StudioSelect label="Banner preview sample" value={previewCase} options={announcementPreviewCases}
              onChange={next=>{if(isAnnouncementPreviewCase(next)){setPreviewCase(next);setActualPixels(false);}}}/>
          </div>
          {adapter.mode!=='fixture'&&<label className="mb-3 flex items-center gap-2 text-xs text-muted-foreground"><Switch size="sm" checked={autoRender}
            onCheckedChange={enabled=>{setAutoRender(enabled);if(enabled)setShowExport(true);}}/>Keep preview matched to export</label>}
          {artPreviewError && <p className="mb-2 text-xs text-destructive" role="alert">{artPreviewError} Your draft is still available.</p>}
          {Boolean(artworkDraft.canvasRadius) && <p className="mb-2 text-pretty text-xs text-muted-foreground">The checkerboard shows transparent corners. It won’t be part of the download.</p>}
          {phonePreview&&<p className="mb-2 text-xs text-muted-foreground">320 px preview to check small text. Discord display sizes vary.</p>}
          <div className="min-w-0"><div style={phonePreview?{maxWidth:320}:undefined} role="region" aria-label="Banner image viewport" tabIndex={nativeView||zoom>100?0:undefined} className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring"><div className={"[container-type:inline-size]"+(artworkDraft.canvasRadius?" banner-transparency-grid":"")} style={{width:nativeView?previewWidth:`min(${zoom}%, ${previewWidth*zoom/100}px)`}}>
          {exact ? <img src={exact.url} alt="Rendered announcement banner" width={exact.width} height={exact.height} className="block h-auto w-full" /> : <div className="relative flex w-full items-center justify-center overflow-hidden"
            style={{ ...announcementBackgroundPreview(artworkSettings ?? defaultAnnouncementArtwork),
              borderRadius:artworkDraft.canvasRadius?(artworkDraft.canvasRadius/artworkDraft.width*100)+'cqw':undefined,
              color:artworkDraft.foreground,
              gap:canvasPx(artworkDraft.avatarGap??Math.max(10,Math.floor(artworkDraft.height/16))),padding:artworkDraft.layers?0:canvasPx(inset),
              justifyContent:centered?vertical:undefined,
              aspectRatio: artworkSettings ? artworkSettings.width + ' / ' + artworkSettings.height : undefined,
              flexDirection: centered ? 'column' : artworkDraft.layout === 'right' ? 'row-reverse' : 'row' }}>
            {bgImageUrl&&bgAsset&&<><BannerPhotoCanvas src={bgImageUrl} photo={bgAsset} canvasWidth={artworkDraft.width} className="absolute inset-0 size-full"/>
              <span className="pointer-events-none absolute inset-0" style={{background:bgAsset.overlayColor,opacity:bgAsset.overlayOpacity/100}}/></>}
            {artworkDraft.layers ? <AnnouncementLayerPreview layers={artworkDraft.layers} variables={visualVariables} avatarUrl={visualAvatarUrl} canvasWidth={artworkDraft.width}
              imageFor={id=>assetUrls[id]?? '/api/guilds/'+encodeURIComponent(guildId)+'/media/'+encodeURIComponent(id)+'/content'}
              onMove={(index,x,y)=>updateArtwork({layers:artworkDraft.layers!.map((item,i)=>i===index?{...item,x,y}:item)})}/> : <>
            {artworkDraft.layout!=='text-only'&&artworkDraft.badge!=='hidden'&&
              <div className="relative z-0 grid shrink-0 place-items-center text-[5cqw] font-semibold" style={{
                width:avatarSize,height:avatarSize,background:hasAvatar?'transparent':artworkDraft.accent,
                borderRadius:artworkDraft.avatar?bannerPhotoCorner(artworkDraft.avatar,artworkDraft.width):artworkDraft.badge==='square'?0:'50%'}}>
                {hasAvatar&&artworkDraft.avatar&&visualAvatarUrl?<BannerPhotoCanvas src={visualAvatarUrl} photo={artworkDraft.avatar} canvasWidth={artworkDraft.width} className="absolute inset-0 size-full"/>:bannerInitials(visualVariables.member)}
              </div>}
            <div className="relative z-[1] flex min-w-0 w-full flex-col break-words" style={{textAlign:announcementTextAlignment(artworkDraft),
                flex:centered?'0 1 auto':'1 1 auto',alignSelf:centered?undefined:vertical,
                gap:sample.title&&sample.subtitle?canvasPx(artworkDraft.textGap??Math.max(10,Math.floor(artworkDraft.height/16))):0}}>
              {sample.title&&<p className="relative z-[1] font-semibold" style={{...bannerTypePreviewStyle(artworkDraft.titleStyle??bannerTextDefaults,artworkDraft.width),order:titleBelow?2:1,translate:canvasPx(artworkDraft.titleOffsetX??0)+' '+canvasPx(artworkDraft.titleOffsetY??0),color:announcementPresetTextColor(artworkDraft,'title')}}>{sample.title}</p>}
              {sample.subtitle&&<p className="relative z-0 text-[0.875em]" style={{...bannerTypePreviewStyle(artworkDraft.subtitleStyle??{...bannerTextDefaults,fontSize:21,fontWeight:400},artworkDraft.width),order:titleBelow?1:2,translate:canvasPx(artworkDraft.subtitleOffsetX??0)+' '+canvasPx(artworkDraft.subtitleOffsetY??0),color:announcementPresetTextColor(artworkDraft,'subtitle')}}>{sample.subtitle}</p>}
            </div>
            </>}
            {(visibleFrame||(edge!=='none'&&(artworkDraft.accentOpacity??100)>0))&&<span aria-hidden="true" className="pointer-events-none absolute inset-0 z-[2] border-solid" style={{
              borderRadius:'inherit',
              borderWidth:visibleFrame&&frame?canvasPx(frame.width):edge==='frame'?canvasPx(3):edge==='top'?canvasPx(3)+' 0 0':edge==='bottom'?'0 0 '+canvasPx(3):0,
              borderColor:visibleFrame&&frame?bannerAlphaColor(frame.color,frame.opacity):bannerAlphaColor(artworkDraft.accent,artworkDraft.accentOpacity??100),
            }}/>}
          </div>}
          </div></div>
          {exact&&<>
            {isCurrent&&previewCase!=='missing-avatar'&&exact.avatar==='initials'&&<p role="status" className="mt-2 rounded border border-border p-2 text-xs text-muted-foreground">Discord did not return a usable profile image. This render uses initials instead. Choose Render exact to retry the photo.</p>}
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{exact.width} × {exact.height} · Lossless WebP</span>
              {isCurrent&&<a className="underline underline-offset-4" href={exact.url} download={kind+'-banner.webp'}>Download preview</a>}
            </div>
          </>}
          </div>
        </div>
      </fieldset>}
        </CardContent></Card>
        <div className="sticky bottom-0 z-10 grid min-w-0 gap-2 rounded-lg border border-border bg-background/95 px-3 py-2.5 shadow-sm backdrop-blur">
          {saveError && <p role="alert" className="text-sm text-destructive">{saveError}</p>}
          {dirty && !disableOnly && messageIssue && <p role="alert" className="text-xs text-destructive">{messageIssue}</p>}
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground" role="status">{notice || (dirty ? 'Unsaved changes' : saved ? 'All changes saved' : 'Not configured')}{dirty&&!channel&&!disableOnly?' · Choose a channel to save.':''}</p>
            <div className="flex flex-wrap gap-1.5">
              {saved && <AnnouncementDraftCompare key={kind} event={eventInfo[kind].label} saved={baseline} draft={draft} channels={resources?.availableChannels}
                disabled={working} canRestore={dirty} onRestore={()=>{reset();setNotice('Last saved settings restored to this draft.');}}/>}
              {saved && adapter.mode!=='fixture' && <AnnouncementSettingsHistory key={"history-"+kind} event={eventInfo[kind].label} kind={kind}
                path={path} channels={resources?.availableChannels} disabled={working} dirty={dirty} onAccessDenied={onAccessDenied}
                onRestore={snapshot=>{
                  reset();
                  update({enabled:snapshot.enabled,waitForScreening:snapshot.waitForScreening,dmEnabled:snapshot.dmEnabled,
                    channelId:snapshot.channelId,message:snapshot.message,artwork:Boolean(snapshot.artwork),
                    design:snapshot.artwork??snapshot.disabledArtwork??newDesign});
                  setNotice('Saved version loaded into this draft. Review and save to apply it.');
                }}/>}
              {dirty && !saved && <Button size="sm" variant="ghost" type="button" disabled={working} onClick={reset}>Discard changes</Button>}
              <Button size="sm" type="button" disabled={!canSave} onClick={()=>void save()}>{working?'Saving…':'Save announcement'}</Button>
            </div>
          </div>
        </div>
      </TabsContent>
    </Tabs>}
    {workspace&&<details ref={historyDetails} className="rounded-lg border border-border p-3">
      <summary ref={historySummary} className="cursor-pointer select-none text-sm font-medium">Delivery history</summary>
      <div className="mt-3 grid gap-2" aria-busy={paging}>
      <AnnouncementReceiptLookup key={guildId} path={path} guildId={guildId} fixture={adapter.mode==='fixture'}
        deliveries={workspace.recentDeliveries} channels={resources?.availableChannels} onAccessDenied={onAccessDenied}/>
      <div role="group" aria-label="Filter history by event" className="flex flex-wrap gap-1.5">
        <Button type="button" size="sm" variant={historyEvent==='all'?'secondary':'outline'}
          aria-pressed={historyEvent==='all'} onClick={()=>setHistoryEvent('all')}>All events</Button>
        {Object.keys(eventInfo).filter(isBannerEvent).map(event=><Button key={event} type="button" size="sm"
          variant={historyEvent===event?'secondary':'outline'} aria-pressed={historyEvent===event}
          onClick={()=>setHistoryEvent(event)}>{eventInfo[event].label}</Button>)}
      </div>
      <div role="group" aria-label="Filter history by outcome" className="flex flex-wrap gap-1.5">
        {historyFilters.map(({value,label})=><Button key={value} ref={value==='all'?allHistoryButton:undefined} size="sm" type="button"
          variant={historyFilter===value?'secondary':'outline'} aria-pressed={historyFilter===value}
          onClick={()=>setHistoryFilter(value)}>{value==='sent'&&adapter.mode==='fixture'?'Sample sent':label}</Button>)}
      </div>
      <p role="status" className="text-xs text-muted-foreground">Showing {visibleHistory.length} of {history.length} {history.length===1?'entry':'entries'}{loadError?' from the last successful check.':' on this page.'}</p>
      {visibleHistory.length ? visibleHistory.map(({delivery:d,event,outcome})=>{
        const label=event?eventInfo[event].label:'Announcement';
        const channelName=resources?.availableChannels.find(candidate=>candidate.id===d.channel_id)?.name;
        const reason=describeDeliveryReason(d.error_code);
        const messageUrl=confirmedDiscordMessageUrl(guildId,d.channel_id,outcome);
        return <div key={d.rule_id+':'+d.event_key} className="grid gap-0.5 border-b pb-2 text-sm">
          <p className="font-medium">{label} · {outcome.label}</p>
          <p className="text-xs text-muted-foreground">{d.channel_id==='dm'?'Direct message':channelName?'#'+channelName:'Channel '+d.channel_id} · Queued {new Date(d.queued_at).toLocaleString('en-US')}</p>
          {d.attempted_at!=null && <p className="text-xs text-muted-foreground">Last attempt {new Date(d.attempted_at).toLocaleString('en-US')}{d.attempt_count ? ' · '+d.attempt_count+' '+(d.attempt_count===1?'attempt':'attempts') : ''}</p>}
          <p className="text-xs text-muted-foreground">{outcome.detail}{reason?' '+reason:''}</p>
          <DeliveryRetryDeadline delivery={d} />
          {messageUrl && <a className="w-fit text-xs underline underline-offset-4" href={messageUrl} target="_blank" rel="noreferrer">Open Discord message</a>}
          {d.error_code && <p className="break-all text-xs text-muted-foreground">Code: {d.error_code}</p>}
        </div>;
      }) : history.length>0 && (historyFilter!=='all' || historyEvent!=='all') ? <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-muted-foreground">No deliveries match this filter on this page.</p>
        <Button size="sm" variant="outline" type="button" onClick={()=>{setHistoryFilter('all');setHistoryEvent('all');allHistoryButton.current?.focus();}}>Clear filter</Button>
      </div> : <p className="text-sm text-muted-foreground">No delivery entries on this page.</p>}
      {(historyPage>0||workspace.moreDeliveries)&&<nav aria-label="Delivery history pagination" className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={paging||historyPage===0} onClick={()=>setHistoryPaging(previous=>({...previous,page:previous.page-1}))}>Previous</Button>
        <span className="text-xs tabular-nums">Page {loadedHistoryPage+1}{loadedHistoryPage!==historyPage ?
          (loadError ? ' (could not load page '+(historyPage+1)+')' : ' (loading page '+(historyPage+1)+')') : ''}</span>
        <Button type="button" variant="outline" size="sm" disabled={paging||Boolean(loadError)||historyPage!==loadedHistoryPage||!workspace.moreDeliveries} onClick={nextHistoryPage}>Next</Button>
      </nav>}</div>
    </details>}
    {workspace&&<details className="rounded-lg border border-border px-3 py-2">
        <summary className="cursor-pointer text-xs font-medium">{eventInfo[kind].label} delivery details</summary>
          <section aria-label={eventInfo[kind].label+' delivery evidence'} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border border-border px-3 py-2">
            <div className="space-y-1 text-xs">
              <p className="font-medium">{eventEvidenceLabel}: {currentEventDelivery?.outcome.label??'No matching delivery recorded'}</p>
              <p className="text-muted-foreground">{currentEventDelivery?.outcome.detail??'An empty page does not show whether Discord sent an event.'}</p>
              {recordedChannelId && <p className="text-muted-foreground wrap-anywhere">
                Recorded destination: {recordedChannelId==='dm'?'Direct message':recordedChannel?'#'+recordedChannel:'Channel '+recordedChannelId}.
                {recordedChannelId!=='dm' && recordedSavedChannel && recordedSavedChannel!==recordedChannelId ? ' The current saved destination is different.' : ''}
              </p>}
              {recordedQueuedAt && <p className="text-muted-foreground">
                Queued <time dateTime={recordedQueuedAt.toISOString()}>{recordedQueuedAt.toLocaleString('en-US')}</time>
                {recordedAttemptAt && <>. Last attempt <time dateTime={recordedAttemptAt.toISOString()}>{recordedAttemptAt.toLocaleString('en-US')}</time></>}.
              </p>}
              {currentEventDelivery && <DeliveryRetryDeadline delivery={currentEventDelivery.delivery} />}
              {currentEventReason && <p className="text-muted-foreground">{currentEventReason}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {currentEventUrl && <a className="text-xs underline underline-offset-4" href={currentEventUrl}
                target="_blank" rel="noreferrer">Open recorded Discord message</a>}

            </div>
          </section>
      </details>}
    {workspace && <AnnouncementEventRehearsal key={kind} kind={kind} status={workspace} enabled={draft.enabled}
      waitForScreening={draft.waitForScreening} channelName={channel?.name} channelIssue={draftDestinationIssue}
      dmEnabled={draft.dmEnabled} artwork={artwork} format={message.mode}
      messageIssue={messageIssue || (artwork && !artworkSettings ? 'Correct the invalid banner settings.' : undefined)} />}
    {workspace && <Card aria-label="Test announcement" className="min-w-0">
      <CardHeader><CardTitle>Test announcement</CardTitle>
        <CardDescription>Send the current {eventInfo[kind].label} draft without saving or changing its live destination. No pings or DMs.</CardDescription>
      </CardHeader>
      <CardContent className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <DiscordChannelPicker label="Test channel" choices={testOptions} value={testChannelId}
          onChange={id=>{setTestChannelIds(previous=>({...previous,[kind]:id}));setTestResult(undefined);}}
          disabled={testing || working || !canUseDestinations}
          placeholder={resources?.channelsStatus!=='available'?'Channels unavailable':testDestinations.length?'Choose a test channel':'No usable test channels'}
          unavailableLabel="Previously chosen test channel (unavailable)" />
        <Button type="button" variant="outline" disabled={!testChannel || testing || working || Boolean(testIssue) || testAccessDenied || Boolean(currentTest&&!expiredTest)}
          onClick={()=>void sendAnnouncementTest()}>{testing?'Working…':'Send test'}</Button>
        {currentTest&&<div className="flex flex-wrap items-center gap-2 text-sm sm:col-span-full" aria-label="Current test message">
          <Button variant="link" size="sm" asChild><a href={currentTest.url} target="_blank" rel="noreferrer">Open test in Discord</a></Button>
          <Button type="button" variant="outline" size="sm" disabled={!canReplaceTest || !testChannel || Boolean(testIssue) || testAccessDenied || testing || working}
            onClick={()=>void sendAnnouncementTest('replace')}>Replace with latest draft</Button>
          <Button type="button" variant="outline" size="sm" disabled={expiredTest||testing||working}
            onClick={()=>setConfirmTestDelete(true)}>Delete test</Button>
          {expiredTest?<span className="text-xs text-muted-foreground">The one-hour test receipt expired. Manage this post in Discord.</span>:
            currentTest.channelId!==testChannelId&&<span className="text-xs text-muted-foreground">Select the original test channel to replace this post.</span>}
        </div>}
        <AlertDialog open={confirmTestDelete} onOpenChange={setConfirmTestDelete}>
          <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Delete this test?</AlertDialogTitle>
            <AlertDialogDescription>Only this test post is deleted. Your announcement settings stay unchanged.</AlertDialogDescription>
          </AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={()=>{setConfirmTestDelete(false);void sendAnnouncementTest('delete');}}>Delete test</AlertDialogAction>
          </AlertDialogFooter></AlertDialogContent>
        </AlertDialog>
        {testIssue&&<p role="status" className="text-xs text-muted-foreground sm:col-span-full">{testIssue}</p>}
        {testChannelIssue&&<p role="status" className="text-xs text-muted-foreground sm:col-span-full">{testChannelIssue}</p>}
        <div className="flex flex-wrap items-center gap-2 sm:col-span-full">
          <Button type="button" variant="outline" size="sm" disabled={checkingDestinations||testing||working} onClick={()=>{
            setCheckingChannels(true); recheckChannels(value=>value+1);
            setTestResult(result=>result?.kind===kind&&result.deniedChannelId?undefined:result);
          }}>Refresh channels</Button>
          {channelRevision>0&&canUseDestinations&&!testChannelIssue&&<span role="status" className="text-xs text-muted-foreground">Channels refreshed.</span>}
          {testChannelId&&testChannelNeedsCheck&&<a className="text-xs underline underline-offset-4" target="_blank" rel="noreferrer"
            href={buildDashboardPath({guildId,tab:'channel-directory',query:{channelTarget:testChannelId}})}>Check test channel permissions (new tab)</a>}
        </div>
        {artwork&&artPreviewError&&<p className="text-xs text-destructive sm:col-span-full">The last banner preview failed. <a href="#announcement-banner-preview" className="underline underline-offset-4">See the banner error</a>, or turn off Attach a generated banner to test without it.</p>}
        {testResult?.kind===kind && <div className="text-sm sm:col-span-full">
          {testResult.error ? <p role="alert" className="text-destructive">{testResult.error}</p> :
            <p role="status">{testResult.previewOnly?'Test preview only. Nothing was sent to Discord.':testResult.notice}{testResult.previousMessageUrl&&<> <a className="underline" href={testResult.previousMessageUrl} target="_blank" rel="noreferrer">Open previous test</a></>}</p>}
        </div>}
      </CardContent>
    </Card>}
  </main>;
}
