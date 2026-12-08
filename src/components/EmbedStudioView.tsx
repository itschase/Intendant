import { STUDIO_RECORD_ID, type StudioReceiptRecord } from '../../shared/studio-receipts';
import { DiscordChannelPicker } from './DiscordChannelPicker';
import { StudioDraftShelf } from '@/components/StudioDraftShelf';
import { studioShelfHasContent, studioShelfKey, type StudioShelfDraft } from '@/lib/studio-draft-shelf';
import { BrandKitApplyButton } from '@/components/BrandKitApplyButton';
import { applyBrandToStudioDraft, hasBrandableStudioDraft } from '../../shared/studio-draft-brand';
import { PaletteLibrary } from '@/components/PaletteLibrary';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type SetStateAction } from 'react';
import {
  IconAlertTriangle as AlertTriangle,
  IconArchive as Archive,
  IconArrowDown as ArrowDown,
  IconArrowUp as ArrowUp,
  IconCalendarTime as CalendarTime,
  IconCheck as Check,
  IconCopy as DuplicateIcon,
  IconDownload as Download,
  IconEdit as EditIcon,
  IconExternalLink as ExternalLink,
  IconFileImport as FileImport,
  IconPhotoPlus as PhotoPlus,
  IconPlus as Plus,
  IconRefresh as RefreshCw,
  IconSend as Send,
  IconTrash as Trash2,
  IconUpload as Upload,
  IconWebhook as WebhookIcon,
} from '@tabler/icons-react';
import type {
  ClassicEmbedSpec,
  ComponentsV2Block,
  EmbedFieldSpec,
  EmbedMessageDraft,
  EmbedMessageMode,
  EmbedPublicationRecord,
  EmbedsWorkspaceResponse,
  EmbedTemplateCategory,
  EmbedTemplateRecord,
  GuildMediaAssetKind,
  PublishSenderMode,
  TemplateSampleVariables,
} from '../../shared/types';
import {
  buildStarterTemplates,
  DISCORD_LIMITS,
  TEMPLATE_VARIABLE_CATALOG,
  validateAndRenderEmbedDraft,
} from '../../shared/embed-validation';
import { BrandedCardModal } from '@/components/BrandedCardModal';
import { EmbedPreview } from '@/components/EmbedPreview';
import { StatusBadge, type StatusTone } from '@/components/StatusBadge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { StudioTemplateCollections } from '@/components/StudioTemplateCollections';
import { readStudioCollections, studioCollectionsKey, writeStudioCollections, type StudioCollectionStorage, type StudioTemplateCollection } from '@/lib/studio-template-collections';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { formatLocalTime } from '@/lib/audit-format';
import { resolveLocalScheduleTime, validateScheduleInstant } from '../../shared/schedule-time';

export type EmbedStudioSection = 'compose' | 'templates' | 'scheduled' | 'sent';

const studioSections: { id: EmbedStudioSection; label: string }[] = [
  { id: 'compose', label: 'Compose' },
  { id: 'templates', label: 'Templates' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'sent', label: 'Sent' },
];

interface EmbedStudioViewProps {
  accountId?: string;
  section?: EmbedStudioSection;
  onSectionChange?: (section: EmbedStudioSection) => void;
  workspace: EmbedsWorkspaceResponse | null;
  onUnsavedDraftsChange?: (guildId: string, count: number) => void;
  loading: boolean;
  error: string | null;
  focusedScheduleId?: string;
  onClearScheduleFocus?: () => void;
  selectedTemplateId: string | null;
  searchQuery: string;
  showArchived: boolean;
  previewWidth: 'desktop' | 'mobile';
  isFixture: boolean;
  botHasAdministrator: boolean | null;
  actionError?: string | null;
  mutating: boolean;
  onSelectTemplate: (templateId: string | null) => void;
  onSearchChange: (q: string) => void;
  onShowArchivedChange: (archived: boolean) => void;
  onPreviewWidthChange: (width: 'desktop' | 'mobile') => void;
  onRefresh: () => void;
  onCreateTemplate: (input: {
    name: string;
    description?: string | null;
    category?: EmbedTemplateCategory;
    messageMode?: EmbedMessageMode;
    payload?: EmbedMessageDraft;
    sampleVars?: TemplateSampleVariables;
    publishInitialRevision?: boolean;
  }) => Promise<EmbedTemplateRecord | null>;
  onUpdateTemplate: (
    templateId: string,
    patch: {
      name?: string;
      description?: string | null;
      category?: EmbedTemplateCategory;
      messageMode?: EmbedMessageMode;
      draftPayload?: EmbedMessageDraft;
      draftSampleVars?: TemplateSampleVariables;
      archived?: boolean;
    },
  ) => Promise<void>;
  onPublishRevision: (
    templateId: string,
    input: {
      changeNote?: string;
      messageMode?: EmbedMessageMode;
      draftPayload?: EmbedMessageDraft;
      draftSampleVars?: TemplateSampleVariables;
    },
  ) => Promise<void>;
  onDuplicateTemplate: (templateId: string) => Promise<void>;
  onExportTemplate: (templateId: string) => Promise<Record<string, unknown> | null>;
  onPublishToDiscord: (input: (
    | { templateId: string; revisionId?: string | null; draft?: never; messageMode?: never }
    | { draft: EmbedMessageDraft; messageMode: EmbedMessageMode; templateId?: never; revisionId?: never }
  ) & {
    channelId: string;
    threadId?: string | null;
    senderMode: PublishSenderMode;
    webhookId?: string | null;
    senderProfileId?: string | null;
    senderNameOverride?: string | null;
    senderAvatarOverride?: string | null;
    allowedRoleIds?: string[];
    variables?: TemplateSampleVariables;
    isTest?: boolean;
    idempotencyKey?: string;
  }) => Promise<{ ok: boolean; error?: string; code?: string; publicationStatus?: EmbedPublicationRecord['status'] }>;
  onEditPublication: (publicationId: string, revisionId?: string) => Promise<{ ok: boolean; error?: string }>;
  onDeletePublication: (publicationId: string) => Promise<void>;
  onReconcilePublication: (publicationId: string) => Promise<void>;
  onSchedulePublication: (input: {
    templateId: string;
    revisionId?: string | null;
    channelId: string;
    channelName: string;
    threadId?: string | null;
    senderMode: PublishSenderMode;
    webhookId?: string | null;
    senderProfileId?: string | null;
    allowedRoleIds?: string[];
    timezone: string;
    nextRunAt: string;
    recurrence: 'once' | 'daily' | 'weekly';
  }) => Promise<void | { ok: boolean; error?: string }>;
  onToggleScheduledJob: (jobId: string, nextStatus: 'paused' | 'scheduled') => Promise<void>;
  onDeleteScheduledJob: (jobId: string) => Promise<void>;
  onCreateManagedWebhook: (input: { channelId: string; name: string }) => Promise<void>;
  onVerifyExistingWebhook: (input: { webhookUrl: string; label?: string }) => Promise<void>;
  onUploadMedia: (input: {
    name: string;
    kind: GuildMediaAssetKind;
    sourceType: 'external_url' | 'uploaded' | 'generated_card';
    externalUrl?: string;
    dataUri?: string;
    cardConfig?: Record<string, unknown>;
  }) => Promise<void>;
  onDeleteMedia: (assetId: string) => Promise<void>;
}

type LiveSendReview = {
  guildId: string;
  input: Parameters<EmbedStudioViewProps['onPublishToDiscord']>[0];
  destination: string;
  template: string;
  version: number | null;
  sender: string;
  effectiveAvatar: string | undefined;
  allowedMentions: string[];
};

type ScheduleReview = {
  guildId: string;
  input: Parameters<EmbedStudioViewProps['onSchedulePublication']>[0];
  template: string;
  revision: number;
  destination: string;
  sender: string;
  roleMentions: string[];
  localStart: string;
};

function makeUid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function makeBlankClassicEmbed(): ClassicEmbedSpec {
  return {
    id: makeUid('emb'),
    title: 'New Announcement',
    description: '',
    colorHex: '#52525b',
    fields: [],
    timestampMode: 'none',
  };
}

const PUBLICATION_BATCH_SIZE = 12;
const publicationKindFilters = [
  { value: 'all', label: 'All sends' },
  { value: 'test', label: 'Test sends' },
  { value: 'live', label: 'Live publishes' },
] as const;
const publicationOutcomeFilters = [
  { value: 'all', label: 'All outcomes' },
  { value: 'review', label: 'Needs review' },
  { value: 'receipt', label: 'With receipt' },
] as const;
type PublicationHistoryView = {
  kind: typeof publicationKindFilters[number]['value'];
  outcome: typeof publicationOutcomeFilters[number]['value'];
  search: string;
  limit: number;
};
const defaultPublicationHistory: PublicationHistoryView = { kind: 'all', outcome: 'all', search: '', limit: PUBLICATION_BATCH_SIZE };

const publicationStatusLabel: Record<EmbedPublicationRecord['status'], string> = {
  pending: 'Awaiting confirmation',
  sent: 'Sent',
  edited: 'Edited',
  deleted: 'Deleted',
  failed: 'Failed',
  ambiguous: 'Outcome unknown',
  rate_limited: 'Rate limited',
  blocked_permissions: 'Permission blocked',
};

function describePublication(pub: StudioReceiptRecord, guildId: string, isFixture: boolean) {
  const confirmedStatus = pub.status === 'sent' || pub.status === 'edited';
  const targetId = pub.threadId ?? pub.channelId;
  const validId = (value: string | null) => typeof value === 'string' && /^\d{17,20}$/.test(value);
  const destinationUrl = pub.guildId === guildId && validId(guildId) && validId(targetId)
    ? `https://discord.com/channels/${guildId}/${targetId}` : null;
  const hasReceipt = confirmedStatus && Boolean(destinationUrl) && validId(pub.discordMessageId);
  const missingReceipt = confirmedStatus && !hasReceipt;
  return {
    hasReceipt,
    missingReceipt,
    needsReview: missingReceipt || ['ambiguous', 'failed', 'rate_limited', 'blocked_permissions'].includes(pub.status),
    label: missingReceipt ? 'Recorded without receipt'
      : isFixture && hasReceipt ? `Simulated ${pub.status}` : publicationStatusLabel[pub.status] ?? 'Status unknown',
    tone: missingReceipt ? 'warning' as const : isFixture && hasReceipt ? 'unknown' as const : pubStatusTone(pub.status),
    messageUrl: !isFixture && hasReceipt ? `${destinationUrl}/${pub.discordMessageId}` : null,
    reviewUrl: !isFixture && (pub.status === 'ambiguous' || missingReceipt) ? destinationUrl : null,
  };
}

function StudioRecordLookup({ guildId, fixture, loaded }: {
  guildId: string; fixture: boolean; loaded: readonly EmbedPublicationRecord[];
}) {
  const [initialId] = useState(() => {
    const prefix = '#studio-record=';
    const hash = window.location.hash;
    const id = hash.startsWith(prefix) ? hash.slice(prefix.length) : '';
    return STUDIO_RECORD_ID.test(id) ? id : '';
  });
  const [input, setInput] = useState(initialId);
  const [record, setRecord] = useState<StudioReceiptRecord | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function lookup() {
    if (active.current) return;
    const id = input.trim().toLowerCase();
    setRecord(null);
    setNotice('');
    if (!STUDIO_RECORD_ID.test(id)) {
      setNotice('Paste a Studio record ID beginning with pub_.');
      return;
    }
    const local = loaded.find(item => item.guildId === guildId && item.id === id);
    if (local) {
      setRecord(local);
      return;
    }
    if (fixture) {
      setNotice('No matching record in this fixture.');
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    try {
      const response = await fetch('/api/guilds/' + encodeURIComponent(guildId) + '/embeds/publications/' + encodeURIComponent(id), {
        method: 'GET', credentials: 'same-origin', signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.status === 404) {
        setNotice('No matching Studio record in this server.');
        return;
      }
      if (response.status === 401 || response.status === 403) {
        setNotice('Server access could not be verified. Sign in or check your Discord permissions.');
        return;
      }
      if (!response.ok) throw new Error();
      const data = await response.json() as { record?: StudioReceiptRecord };
      if (!data.record || data.record.guildId !== guildId || data.record.id !== id) throw new Error();
      if (!controller.signal.aborted) setRecord(data.record);
    } catch {
      if (!controller.signal.aborted) setNotice('The Studio record could not be loaded. Try again.');
    } finally {
      if (active.current === controller) active.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  // Recent rows can change in-place after explicit Studio edits or deletion.
  const currentRecord = record && (loaded.find(item => item.guildId === guildId && item.id === record.id) ?? record);
  const evidence = currentRecord && describePublication(currentRecord, guildId, fixture);
  return <details open={Boolean(initialId) || undefined} className="space-y-2 rounded-md border border-border px-3 py-2">
    <summary className="cursor-pointer text-sm font-medium">Find by Studio record ID</summary>
    <form className="space-y-1.5" onSubmit={event => { event.preventDefault(); void lookup(); }}>
      <Label htmlFor="studio-record-id">Studio record ID</Label>
      <div className="flex flex-wrap gap-2">
        <Input id="studio-record-id" className="min-w-0 flex-1" value={input} maxLength={64} disabled={pending}
          placeholder="pub_..." onChange={event => { setInput(event.target.value); setRecord(null); setNotice(''); }} />
        <Button type="submit" size="sm" variant="outline" disabled={pending || !input.trim()}>{pending ? 'Looking up...' : 'Find record'}</Button>
      </div>
    </form>
    {notice && <p role="alert" className="text-xs text-muted-foreground">{notice}</p>}
    {currentRecord && evidence && <div role="region" aria-label="Matched Studio record" className="space-y-2 py-1">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={evidence.tone} label={evidence.label} />
        <span className="break-all text-sm">#{currentRecord.channelName}{currentRecord.threadId ? ' / ' + (currentRecord.threadName || 'Thread') : ''}</span>
        <Badge variant="outline">{currentRecord.isTest ? 'Test send' : 'Live publish'}</Badge>
        <time dateTime={currentRecord.createdAt} className="text-xs text-muted-foreground">{formatLocalTime(currentRecord.createdAt)}</time>
      </div>
      <code className="block select-text break-all text-xs text-muted-foreground">{currentRecord.id}</code>
      {currentRecord.errorCode && <p className="break-all text-xs text-muted-foreground">Code: {currentRecord.errorCode}</p>}
      {evidence.messageUrl && <a href={evidence.messageUrl} target="_blank" rel="noreferrer" className="text-xs underline underline-offset-4">Open Discord message</a>}
      {evidence.reviewUrl && <p className="text-xs text-muted-foreground"><a href={evidence.reviewUrl} target="_blank" rel="noreferrer" className="underline underline-offset-4">Check the Discord destination</a> before another send.</p>}
    </div>}
  </details>;
}

function pubStatusTone(status: EmbedPublicationRecord['status']): StatusTone {
  switch (status) {
    case 'sent':
    case 'edited':
      return 'success';
    case 'ambiguous':
    case 'rate_limited':
    case 'pending':
      return 'warning';
    case 'failed':
    case 'blocked_permissions':
      return 'danger';
    case 'deleted':
    default:
      return 'unknown';
  }
}

type StudioEditorDraft = {
  name: string;
  description: string;
  category: EmbedTemplateCategory;
  messageMode: EmbedMessageMode;
  draftPayload: EmbedMessageDraft;
  sampleVars: TemplateSampleVariables;
  changeNote: string;
};

type SendDiagnostic = { heading: string; next: string };
const confirmationUnclear: SendDiagnostic = {
  heading: 'Delivery not confirmed',
  next: 'Check the requested destination in Discord and Publication history before sending again. The message may already be there.',
};
const sendDiagnostics: Record<string, SendDiagnostic> = {
  DISCORD_UPSTREAM_5XX: confirmationUnclear,
  MISSING_MESSAGE_ID: confirmationUnclear,
  NETWORK_TIMEOUT: confirmationUnclear,
  DELIVERY_RECONCILIATION_REQUIRED: confirmationUnclear,
  DELIVERY_IN_PROGRESS: {
    heading: 'Delivery in progress',
    next: 'Check Publication history before sending again. A second attempt could duplicate the message.',
  },
  DISCORD_RATE_LIMITED: {
    heading: 'Discord rate limit',
    next: 'Wait for the time shown below, or give Discord a moment if no time was provided. Studio will not resend it automatically.',
  },
  REVISION_NOT_FOUND: {
    heading: 'Published revision unavailable',
    next: 'Choose an available published revision or publish a new revision before sending.',
  },
  EMBED_VALIDATION_FAILED: {
    heading: 'Published revision did not pass validation',
    next: 'Review the validation detail and publish a corrected revision. Saving an editor draft does not change which revision is sent.',
  },
  DISCORD_REJECTED_PAYLOAD: {
    heading: 'Discord rejected this message',
    next: 'Review the selected published revision’s format and content. Publish a corrected revision before sending it again.',
  },
  BOT_NOT_INSTALLED: {
    heading: 'Intendant installation could not be verified',
    next: 'Check this server in Setup before sending again.',
  },
  BOT_ADMINISTRATOR_REQUIRED: {
    heading: 'Administrator permission required',
    next: 'Check the Intendant bot in Setup before sending as the bot.',
  },
  DISCORD_API_UNAVAILABLE: {
    heading: 'Discord destination check unavailable',
    next: 'Wait briefly, then refresh Studio to check channel access before trying again.',
  },
  CHANNEL_ACCESS_DENIED: {
    heading: 'Channel not available to this account',
    next: 'Choose a visible text channel on this server or check your channel access in Discord.',
  },
  THREAD_NOT_FOUND: {
    heading: 'Thread is not available on this channel',
    next: 'Choose an active thread under the selected channel or select Post directly to channel.',
  },
  MISSING_CHANNEL_PERMISSIONS: {
    heading: 'Intendant cannot send to this channel',
    next: 'Check the destination’s Discord permissions or choose another channel.',
  },
  DISCORD_FORBIDDEN: {
    heading: 'Discord refused this sender',
    next: 'Check the bot’s channel permissions or whether the selected webhook is still active.',
  },
  TARGET_NOT_FOUND: {
    heading: 'Discord did not find this destination',
    next: 'Check whether the channel, thread, or webhook still exists before selecting it again.',
  },
  WEBHOOK_REQUIRED: {
    heading: 'A verified webhook is required',
    next: 'Select an active verified webhook for the chosen channel.',
  },
  WEBHOOK_NOT_FOUND: {
    heading: 'Webhook not available on this server',
    next: 'Refresh the saved webhook list and choose an active webhook for the selected channel.',
  },
  WEBHOOK_INACTIVE: {
    heading: 'Selected webhook is inactive',
    next: 'Choose an active webhook or re-verify the one on this channel.',
  },
  WEBHOOK_CHANNEL_MISMATCH: {
    heading: 'Webhook and channel do not match',
    next: 'Choose a webhook for this channel or change to the channel that owns it.',
  },
  WEBHOOK_MODE_MISMATCH: {
    heading: 'Webhook and sender identity do not match',
    next: 'Choose a managed webhook or switch to the verified existing webhook sender.',
  },
  WEBHOOK_DESTINATION_CHANGED: {
    heading: 'Webhook destination has changed',
    next: 'Re-verify the webhook’s current channel before sending.',
  },
  WEBHOOK_VERIFICATION_FAILED: {
    heading: 'Discord could not verify the webhook',
    next: 'Re-verify the webhook for the selected channel before sending.',
  },
};
type SendFeedback = { isTest: boolean; target: string; version: number | null; code?: string; error?: string };

type StudioUnsavedDraft = { id: string; scope: string; version: string; name: string };

function savedStudioEditor(template: EmbedTemplateRecord): StudioEditorDraft {
  return {
    name: template.name,
    description: template.description ?? '',
    category: template.category,
    messageMode: template.messageMode,
    draftPayload: template.draftPayload,
    sampleVars: template.draftSampleVars,
    changeNote: '',
  };
}

async function directAttemptStorageKey(scope: string, fixture: boolean): Promise<string | null> {
  try {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scope));
    const digest = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
    return 'intendant:studio:send:' + (fixture ? 'fixture:' : 'live:') + digest;
  } catch {
    return null;
  }
}

function readDirectAttempt(storageKey: string | null): string | null {
  if (!storageKey) return null;
  try {
    const key = sessionStorage.getItem(storageKey);
    return key && /^[a-f0-9-]{36}$/.test(key) ? key : null;
  } catch { return null; }
}

function storeDirectAttempt(storageKey: string | null, key: string | null) {
  if (!storageKey) return;
  try {
    if (key) sessionStorage.setItem(storageKey, key);
    else sessionStorage.removeItem(storageKey);
  } catch { /* In-memory recovery still works if storage is disabled. */ }
}

const studioCategories: Record<EmbedTemplateCategory, string> = {
  announcement: 'Announcement', creator_activity: 'Creator Activity', custom: 'Custom',
};

type LibraryFilters = {
  category: EmbedTemplateCategory | 'all';
  status: 'all' | 'draft' | 'published';
  format: EmbedMessageMode | 'all';
  sort: 'newest' | 'oldest' | 'name';
};
const defaultLibraryFilters: LibraryFilters = { category: 'all', status: 'all', format: 'all', sort: 'newest' };

export function EmbedStudioView(props: EmbedStudioViewProps) {
  // Keep edits for this open Studio, scoped to the template and the saved version they were made from.
  const [localDrafts, setLocalDrafts] = useState<Record<string, { version: string; draft: StudioEditorDraft }>>({});
  const [libraryFilters, setLibraryFilters] = useState(defaultLibraryFilters);
  const [composeReplacement, setComposeReplacement] = useState<string | null>(null);
  const [publicationHistory, setPublicationHistory] = useState(defaultPublicationHistory);
  const [scheduleRevisions, setScheduleRevisions] = useState<Record<string, string>>({});
  const { workspace, loading, error, onRefresh } = props;
  const collectionKey = studioCollectionsKey(props.accountId, workspace?.guild.id, props.isFixture);
  const collectionStorage = useMemo<StudioCollectionStorage>(() => ({
    getItem: key => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: key => window.localStorage.removeItem(key),
  }), []);
  const initialCollections = useMemo(() => readStudioCollections(collectionStorage, collectionKey), [collectionStorage, collectionKey]);
  const [collectionState, setCollectionState] = useState<{ key: string | null; list: StudioTemplateCollection[]; active: string } | null>(null);
  const scopedCollections = collectionState?.key === collectionKey ? collectionState : null;
  const collections = scopedCollections?.list ?? initialCollections;
  const currentCollection = collections.find(row => row.id === scopedCollections?.active);
  function chooseCollection(id: string) {
    setCollectionState(prev => ({ key: collectionKey, list: prev?.key === collectionKey ? prev.list : collections, active: id }));
  }
  function saveCollections(update: (fresh: StudioTemplateCollection[]) => StudioTemplateCollection[] | null) {
    const next = update(readStudioCollections(collectionStorage, collectionKey));
    if (!next || !writeStudioCollections(collectionStorage, collectionKey, next)) return false;
    setCollectionState(prev => ({ key: collectionKey, list: next, active: prev?.key === collectionKey ? prev.active : 'all' }));
    return true;
  }
  const [localSection, setLocalSection] = useState<EmbedStudioSection>(() => props.selectedTemplateId ? 'templates' : 'compose');
  const section = props.section ?? localSection;
  function changeSection(next: EmbedStudioSection) {
    if (next === section) return;
    if (props.onSectionChange) props.onSectionChange(next);
    else setLocalSection(next);
  }
  const [directSendKeys, setDirectSendKeys] = useState<ReadonlyMap<string, string>>(() => new Map());
  function rememberDirectSend(scope: string, key: string | null) {
    setDirectSendKeys(current => {
      const next = new Map(current);
      if (key === null) next.delete(scope);
      else next.set(scope, key);
      return next;
    });
  }
  const [discardDraft, setDiscardDraft] = useState<StudioUnsavedDraft | null>(null);
  const discardDraftTrigger = useRef<HTMLButtonElement>(null);
  const draftTrayHeading = useRef<HTMLDivElement>(null);
  const [resumeTemplateId, setResumeTemplateId] = useState<string | null>(null);
  const workspaceGuildId = workspace?.guild.id;
  const workspaceTemplates = workspace?.templates;
  const editorScope = JSON.stringify([props.accountId ?? null, props.isFixture, workspaceGuildId]);
  const composeScope = editorScope + ':compose';
  const [composeCheckpoint, setComposeCheckpoint] = useState<{ scope: string; draft: StudioShelfDraft } | null>(null);
  const unsavedDrafts = useMemo(() => (workspaceTemplates ?? []).flatMap(template => {
    const scope = `${editorScope}:${template.id}`;
    const local = localDrafts[scope];
    if (!local || local.version !== template.updatedAt ||
      JSON.stringify(local.draft) === JSON.stringify(savedStudioEditor(template))) return [];
    return [{ id: template.id, scope, version: local.version, name: local.draft.name.trim() || template.name }];
  }), [localDrafts, editorScope, workspaceTemplates]);
  const localCompose = localDrafts[composeScope]?.draft;
  const checkpoint = composeCheckpoint?.scope === composeScope ? composeCheckpoint.draft : null;
  const composeMatchesCheckpoint = localCompose && checkpoint
    && localCompose.messageMode === checkpoint.mode
    && JSON.stringify(localCompose.draftPayload) === JSON.stringify(checkpoint.payload)
    && JSON.stringify(localCompose.sampleVars) === JSON.stringify(checkpoint.sampleVars);
  const composeDirty = Boolean(localCompose && !composeMatchesCheckpoint && (
    studioShelfHasContent(localCompose.draftPayload) || localCompose.messageMode !== 'classic' ||
    Object.entries(localCompose.sampleVars).some(([key, value]) => {
      if (key === 'server.name') return value !== workspace?.guild.name;
      if (key === 'server.id') return value !== workspaceGuildId;
      return Boolean(value);
    })
  ));
  const reportUnsaved = props.onUnsavedDraftsChange;
  const unsavedCount = unsavedDrafts.length + Number(composeDirty);
  useEffect(() => {
    if (workspaceGuildId && reportUnsaved) reportUnsaved(workspaceGuildId,unsavedCount);
  }, [reportUnsaved, workspaceGuildId, unsavedCount]);
  useEffect(() => () => {
    if (workspaceGuildId && reportUnsaved) reportUnsaved(workspaceGuildId,0);
  }, [reportUnsaved, workspaceGuildId]);
  const matchedDiscard = unsavedDrafts.find(item => item.scope === discardDraft?.scope && item.version === discardDraft?.version);
  useEffect(() => {
    if (!unsavedCount) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true; // Legacy browser fallback; the browser controls the prompt.
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsavedCount]);

  function discardLocalDraft() {
    if (!matchedDiscard) return;
    const { scope, version } = matchedDiscard;
    setLocalDrafts(current => {
      if (current[scope]?.version !== version) return current;
      const next = {...current};
      delete next[scope];
      return next;
    });
    setDiscardDraft(null);
  }

  if (loading && !workspace) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  if (error && !workspace) {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="size-4" aria-hidden="true" />
        <AlertTitle>Could not load Embed Studio</AlertTitle>
        <AlertDescription className="mt-2 space-y-2">
          <p>{error}</p>
          <Button variant="outline" size="sm" onClick={onRefresh}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span>Retry</span>
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  if (!workspace) return null;

  const archiveTemplates = workspace.templates.filter(t => props.showArchived ? Boolean(t.archivedAt) : !t.archivedAt);
  const selectedMembers = currentCollection ? new Set(currentCollection.templateIds) : null;
  const filteredTemplates = archiveTemplates.filter((t) => {
    if (selectedMembers && !selectedMembers.has(t.id)) return false;
    if (libraryFilters.category !== 'all' && t.category !== libraryFilters.category) return false;
    if (libraryFilters.status !== 'all' && (t.publishedVersion > 0 ? 'published' : 'draft') !== libraryFilters.status) return false;
    if (libraryFilters.format !== 'all' && t.messageMode !== libraryFilters.format) return false;
    const words = props.searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const haystack = [t.name, t.description, studioCategories[t.category], t.messageMode === 'components_v2' ? 'Components V2' : 'Classic'].join(' ').toLowerCase();
    return words.every(word => haystack.includes(word));
  }).sort((a, b) => {
    if (libraryFilters.sort === 'name') return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    if (libraryFilters.sort === 'oldest') return a.updatedAt.localeCompare(b.updatedAt) || a.id.localeCompare(b.id);
    return b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id);
  });

  const scheduleTemplates = workspace.templates.filter(template => !template.archivedAt);
  const selectedTemplate = workspace.templates.find(template => template.id === props.selectedTemplateId);
  const activeTemplate = section === 'compose' ? null : section === 'scheduled'
    ? scheduleTemplates.find(template => template.id === selectedTemplate?.id) ?? scheduleTemplates[0] ?? null
    : selectedTemplate ?? archiveTemplates[0] ?? null;

  const scope = section === 'compose' ? composeScope : `${editorScope}:${activeTemplate?.id ?? 'none'}`;
  const version = activeTemplate?.updatedAt ?? '';
  const savedEditor: StudioEditorDraft = activeTemplate ? savedStudioEditor(activeTemplate) : {
    name:'', description:'', category:'custom', messageMode:'classic',
    draftPayload: { content:'', embeds:[], linkButtons:[], attachments:[], componentsV2:[] },
    sampleVars: { 'server.name':workspace.guild.name, 'server.id':workspace.guild.id },
    changeNote:'',
  };
  const local = localDrafts[scope];
  const editor = local?.version === version ? local.draft : savedEditor;
  function loadSavedIntoCompose(template: EmbedTemplateRecord) {
    setLocalDrafts(current => ({ ...current, [composeScope]: { version: '', draft: savedStudioEditor(template) } }));
    setComposeReplacement(null);
    changeSection('compose');
  }
  const replacement = workspace.templates.find(template => template.id === composeReplacement && !template.archivedAt);
  function updateEditor(update: (draft: StudioEditorDraft) => StudioEditorDraft) {
    setLocalDrafts(current => {
      const entry = current[scope];
      const previous = entry?.version === version ? entry.draft : savedEditor;
      return { ...current, [scope]: { version, draft: update(previous) } };
    });
  }

  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-1">
        <h1 className="text-[28px] leading-[1.2] font-semibold text-foreground sm:text-[32px]">Embed Studio</h1>
        {props.isFixture && <p className="text-sm text-muted-foreground">Fixture mode. No Discord messages are sent.</p>}
      </div>
      <Button variant="outline" size="sm" onClick={onRefresh}>
        <RefreshCw className="size-3.5" aria-hidden="true" />
        Refresh
      </Button>
    </div>
    <nav aria-label="Embed Studio sections" className="flex flex-wrap gap-1 border-b border-border pb-2">
        {studioSections.map(({ id, label }) => (
          <Button key={id} type="button" size="sm" variant={section === id ? 'secondary' : 'ghost'}
            aria-current={section === id ? 'page' : undefined} onClick={() => changeSection(id)}>
            {label}
          </Button>
        ))}
    </nav>
    <EmbedStudioBody
      key={`${scope}:${version}`}
      unsavedDrafts={unsavedDrafts}
      draftTrayHeading={draftTrayHeading}
      onDiscardDraft={(draft, trigger) => { discardDraftTrigger.current=trigger; setDiscardDraft(draft); }}
      onResumeDraft={draft => { setResumeTemplateId(draft.id); props.onSelectTemplate(draft.id); }}
      focusResumedDraft={resumeTemplateId !== null && resumeTemplateId === activeTemplate?.id}
      onResumeFocused={setResumeTemplateId}
      editor={editor}
      updateEditor={updateEditor}
      onShelfCheckpoint={draft => setComposeCheckpoint({ scope: composeScope, draft })}
      onShelfDelete={id => setComposeCheckpoint(previous => previous?.scope === composeScope && previous.draft.id === id ? null : previous)}
      publicationHistory={publicationHistory}
      setPublicationHistory={setPublicationHistory}
      scheduleRevisionChoice={scheduleRevisions[scope] ?? 'latest'}
      onScheduleRevisionChange={(choice) => setScheduleRevisions(prev => ({ ...prev, [scope]: choice }))}
      hasLocalEdits={section === 'compose' ? composeDirty : unsavedDrafts.some(item => item.scope === scope)}
      {...props}
      section={section}
      onSectionChange={changeSection}
      directSendKeys={directSendKeys}
      rememberDirectSend={rememberDirectSend}
      workspace={workspace}
      filteredTemplates={filteredTemplates}
      collectionControls={section === 'templates' && collectionKey ? <StudioTemplateCollections key={collectionKey}
        templates={workspace.templates} collections={collections} selectedId={currentCollection?.id ?? 'all'}
        onSelect={chooseCollection} onSave={saveCollections} /> : null}
      collectionFilterActive={Boolean(currentCollection)}
      onClearCollectionFilter={() => chooseCollection('all')}
      libraryFilters={libraryFilters}
      onLibraryFiltersChange={setLibraryFilters}
      onUseSavedInCompose={(template) => {
        if (composeDirty) setComposeReplacement(template.id);
        else loadSavedIntoCompose(template);
      }}
      activeTemplate={activeTemplate}
    />
    <AlertDialog open={composeReplacement !== null} onOpenChange={open=>{if (!open) setComposeReplacement(null);}}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Replace the current Compose draft?</AlertDialogTitle>
          <AlertDialogDescription>Use the saved template in Compose instead. This does not save, publish, or change either template.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep editing</AlertDialogCancel>
          <AlertDialogAction disabled={!replacement} onClick={()=>{if (replacement) loadSavedIntoCompose(replacement);}}>Replace Compose draft</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <AlertDialog open={discardDraft !== null} onOpenChange={open=>{if (!open) setDiscardDraft(null);}}>
      <AlertDialogContent onCloseAutoFocus={event=>{
        event.preventDefault();
        if (discardDraftTrigger.current?.isConnected) discardDraftTrigger.current.focus();
        else draftTrayHeading.current?.focus();
      }}>
        <AlertDialogHeader>
          <AlertDialogTitle>Discard unsaved draft changes?</AlertDialogTitle>
          <AlertDialogDescription>{matchedDiscard
            ? `This removes unsaved edits to “${matchedDiscard.name}” from this editor. The saved draft and published revisions do not change.`
            : 'These unsaved edits are no longer active.'}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep edits</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={!matchedDiscard} onClick={discardLocalDraft}>Discard local edits</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}

function EmbedStudioBody({
  workspace,
  filteredTemplates,
  collectionControls,
  collectionFilterActive,
  onClearCollectionFilter,
  libraryFilters,
  onLibraryFiltersChange,
  onUseSavedInCompose,
  activeTemplate,
  section,
  onSectionChange,
  directSendKeys,
  rememberDirectSend,
  unsavedDrafts,
  draftTrayHeading,
  onDiscardDraft,
  onResumeDraft,
  focusResumedDraft,
  onResumeFocused,
  focusedScheduleId,
  onClearScheduleFocus,
  editor,
  updateEditor,
  onShelfCheckpoint,
  onShelfDelete,
  publicationHistory,
  setPublicationHistory,
  scheduleRevisionChoice,
  onScheduleRevisionChange,
  hasLocalEdits,
  accountId,
  searchQuery,
  showArchived,
  previewWidth,
  isFixture,
  botHasAdministrator,
  actionError,
  mutating,
  onSelectTemplate,
  onSearchChange,
  onShowArchivedChange,
  onPreviewWidthChange,
  onCreateTemplate,
  onUpdateTemplate,
  onPublishRevision,
  onDuplicateTemplate,
  onExportTemplate,
  onPublishToDiscord,
  onEditPublication,
  onDeletePublication,
  onReconcilePublication,
  onSchedulePublication,
  onToggleScheduledJob,
  onDeleteScheduledJob,
  onCreateManagedWebhook,
  onVerifyExistingWebhook,
  onUploadMedia,
  onDeleteMedia,
}: EmbedStudioViewProps & {
  workspace: EmbedsWorkspaceResponse;
  filteredTemplates: EmbedTemplateRecord[];
  collectionControls: React.ReactNode;
  collectionFilterActive: boolean;
  onClearCollectionFilter: () => void;
  libraryFilters: LibraryFilters;
  onLibraryFiltersChange: (filters: LibraryFilters) => void;
  onUseSavedInCompose: (template: EmbedTemplateRecord) => void;
  activeTemplate: EmbedTemplateRecord | null;
  section: EmbedStudioSection;
  onSectionChange: (section: EmbedStudioSection) => void;
  directSendKeys: ReadonlyMap<string, string>;
  rememberDirectSend: (scope: string, key: string | null) => void;
  unsavedDrafts: StudioUnsavedDraft[];
  draftTrayHeading: React.RefObject<HTMLDivElement | null>;
  onDiscardDraft: (draft: StudioUnsavedDraft, trigger: HTMLButtonElement) => void;
  onResumeDraft: (draft: StudioUnsavedDraft) => void;
  focusResumedDraft: boolean;
  onResumeFocused: (id: null) => void;
  editor: StudioEditorDraft;
  updateEditor: (update: (draft: StudioEditorDraft) => StudioEditorDraft) => void;
  onShelfCheckpoint: (draft: StudioShelfDraft) => void;
  onShelfDelete: (id: string) => void;
  publicationHistory: PublicationHistoryView;
  setPublicationHistory: (update: SetStateAction<PublicationHistoryView>) => void;
  scheduleRevisionChoice: string;
  onScheduleRevisionChange: (choice: string) => void;
  hasLocalEdits: boolean;
}) {
  const composing = section === 'compose';
  const scheduling = section === 'scheduled';
  const editingTemplate = section === 'templates' && activeTemplate !== null;
  const focusedSchedule = scheduling ? focusedScheduleId : undefined;
  const scheduledJobs = workspace.scheduledJobs.filter(job => job.guildId === workspace.guild.id &&
    (!focusedSchedule || job.id === focusedSchedule));
  const showDestination = composing || editingTemplate || (scheduling && !focusedSchedule && activeTemplate !== null);
  const { name, description, category, messageMode, draftPayload, sampleVars, changeNote } = editor;
  const templateNameField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focusResumedDraft) return;
    templateNameField.current?.focus();
    onResumeFocused(null);
  }, [focusResumedDraft, onResumeFocused]);
  function setField<K extends keyof StudioEditorDraft>(key: K, update: SetStateAction<StudioEditorDraft[K]>) {
    updateEditor(draft => ({ ...draft, [key]: typeof update === 'function' ? update(draft[key]) : update }));
  }
  const setName = (value: string) => setField('name', value);
  const setDescription = (value: string) => setField('description', value);
  const setCategory = (value: EmbedTemplateCategory) => setField('category', value);
  const setMessageMode = (value: EmbedMessageMode) => setField('messageMode', value);
  const setDraftPayload = (value: SetStateAction<EmbedMessageDraft>) => setField('draftPayload', value);
  const setSampleVars = (value: SetStateAction<TemplateSampleVariables>) => setField('sampleVars', value);
  const setChangeNote = (value: string) => setField('changeNote', value);
  const [pendingDraftRevision, setPendingDraftRevision] = useState<EmbedTemplateRecord['revisions'][number] | null>(null);
  const [loadedRevisionVersion, setLoadedRevisionVersion] = useState<number | null>(null);
  const revisionLoadTrigger = useRef<HTMLButtonElement>(null);
  const [previewRevisionId, setPreviewRevisionId] = useState<string | null>(null);
  const revisionPreviewTrigger = useRef<HTMLButtonElement>(null);
  const [revisionPreviewWidth, setRevisionPreviewWidth] = useState(previewWidth);
  const [draftCopySource, setDraftCopySource] = useState<{
    version: number | null; description: string | null; category: EmbedTemplateCategory;
    messageMode: EmbedMessageMode; payload: EmbedMessageDraft; sampleVars: TemplateSampleVariables;
  } | null>(null);
  const [draftCopyName, setDraftCopyName] = useState('');
  const [draftCopyError, setDraftCopyError] = useState('');
  const [copyingDraft, setCopyingDraft] = useState(false);
  const draftCopyTrigger = useRef<HTMLButtonElement>(null);
  const draftCopyAttempt = useRef<object | null>(null);
  useEffect(() => () => { draftCopyAttempt.current = null; }, []);

  // Publishing controls state
  const primaryChannels = workspace.availableChannels.filter((c) => !c.isThread);
  const threads = workspace.availableChannels.filter((c) => c.isThread);
  const [selectedChannelId, setSelectedChannelId] = useState(
    composing ? '' : primaryChannels[0]?.id ?? workspace.availableChannels[0]?.id ?? '',
  );
  const [selectedThreadId, setSelectedThreadId] = useState<string>('none');
  const [senderMode, setSenderMode] = useState<PublishSenderMode>('bot');
  const [selectedWebhookId, setSelectedWebhookId] = useState<string>(
    workspace.webhooks[0]?.id ?? 'none',
  );
  const [selectedSenderProfileId, setSelectedSenderProfileId] = useState<string>('none');
  const [senderNameOverride, setSenderNameOverride] = useState('');
  const [senderAvatarOverride, setSenderAvatarOverride] = useState('');
  const [allowedRoleIds, setAllowedRoleIds] = useState<string[]>([]);
  const [selectedRevisionId, setSelectedRevisionId] = useState<string>('draft');
  const [localError, setLocalError] = useState<string | null>(null);
  const [sendFeedback, setSendFeedback] = useState<SendFeedback | null>(null);
  const [sendSuccess, setSendSuccess] = useState<{ message: string; next: 'templates' | 'sent' } | null>(null);
  const [sendingTest, setSendingTest] = useState(false);
  const shelfKey = composing ? studioShelfKey(accountId, workspace.guild.id, isFixture) : null;
  function openShelfDraft(draft: StudioShelfDraft) {
    updateEditor(current => ({
      ...current, messageMode: draft.mode, draftPayload: draft.payload, sampleVars: draft.sampleVars,
    }));
    onShelfCheckpoint(draft);
    setSelectedChannelId('');
    setSelectedThreadId('none');
    setSenderMode('bot');
    setSelectedWebhookId(workspace.webhooks[0]?.id ?? 'none');
    setSelectedSenderProfileId('none');
    setSenderNameOverride('');
    setSenderAvatarOverride('');
    setAllowedRoleIds([]);
    setLocalError(null);
    setSendFeedback(null);
    setSendSuccess(null);
  }

  // Schedule controls
  const [schedRecurrence, setSchedRecurrence] = useState<'once' | 'daily' | 'weekly'>('once');
  const [scheduleDate, setScheduleDate] = useState('');
  const [scheduleClock, setScheduleClock] = useState('');
  const [scheduleOffsetChoice, setScheduleOffsetChoice] = useState('');
  const [scheduleSubmitIssue, setScheduleSubmitIssue] = useState('');
  const [scheduleReview, setScheduleReview] = useState<ScheduleReview | null>(null);
  const [creatingSchedule, setCreatingSchedule] = useState(false);
  const [scheduleReviewError, setScheduleReviewError] = useState('');
  const scheduleRequest = useRef(false);
  const scheduleReviewButton = useRef<HTMLButtonElement>(null);
  const scheduleDateField = useRef<HTMLInputElement>(null);
  const schedulePendingNotice = useRef<HTMLParagraphElement>(null);
  const scheduleBackButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (creatingSchedule) schedulePendingNotice.current?.focus();
    else if (scheduleReviewError) scheduleBackButton.current?.focus();
  }, [creatingSchedule, scheduleReviewError]);
  const scheduleTimeZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', []);
  const localSchedule = useMemo(() => resolveLocalScheduleTime(scheduleDate, scheduleClock, scheduleTimeZone),
    [scheduleDate, scheduleClock, scheduleTimeZone]);
  const availableTimes = 'candidates' in localSchedule ? localSchedule.candidates : [];
  const pickedTime = localSchedule.kind === 'unique' ? availableTimes[0] : availableTimes.find(time => time.iso === scheduleOffsetChoice);
  const scheduleInstant = pickedTime ? validateScheduleInstant(pickedTime.iso) : null;
  const scheduleTimeIssue = scheduleSubmitIssue ||
    (localSchedule.kind === 'nonexistent' ? 'This local time does not occur in this timezone. Pick a time outside the clock change.'
      : localSchedule.kind === 'invalid' ? 'Enter a valid date and time.'
      : scheduleInstant && !scheduleInstant.ok ? 'Choose a date and time in the future.' : '');
  const availableScheduleRevisions = activeTemplate?.revisions.filter(rev => rev.templateId === activeTemplate.id && rev.guildId === workspace.guild.id) ?? [];
  const latestScheduleRevision = availableScheduleRevisions.find(rev => rev.id === activeTemplate?.publishedRevisionId);
  const scheduledRevision = scheduleRevisionChoice === 'latest' ? latestScheduleRevision
    : availableScheduleRevisions.find(rev => rev.id === scheduleRevisionChoice);
  const scheduleRevisionMissing = scheduleRevisionChoice !== 'latest' && !scheduledRevision;

  // Dialogs
  const [newTplOpen, setNewTplOpen] = useState(false);
  const [newTplName, setNewTplName] = useState('');
  const [newTplStarter, setNewTplStarter] = useState<
    'blank_classic' | 'blank_v2' | 'starter_announcement' | 'starter_creator'
  >('starter_announcement');

  const [importOpen, setImportOpen] = useState(false);
  const [importJsonText, setImportJsonText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  const [exportOpen, setExportOpen] = useState(false);
  const [exportedJson, setExportedJson] = useState<string>('');

  const [managedHookOpen, setManagedHookOpen] = useState(false);
  const [managedHookName, setManagedHookName] = useState(`${workspace.guild.name} Relay`);
  const [managedHookChannelId, setManagedHookChannelId] = useState(
    primaryChannels.find((c) => c.botCanManageWebhooks)?.id ?? primaryChannels[0]?.id ?? '',
  );

  const [existingHookOpen, setExistingHookOpen] = useState(false);
  const [existingHookUrl, setExistingHookUrl] = useState('');
  const [existingHookLabel, setExistingHookLabel] = useState('');

  const [mediaUrlName, setMediaUrlName] = useState('');
  const [mediaUrlInput, setMediaUrlInput] = useState('');
  const [mediaKind, setMediaKind] = useState<GuildMediaAssetKind>('thumbnail');
  const [brandedModalOpen, setBrandedModalOpen] = useState(false);

  const [liveReview, setLiveReview] = useState<LiveSendReview | null>(null);
  const liveReviewButton = useRef<HTMLButtonElement>(null);
  const liveSendRequest = useRef(false);
  const [sendingLive, setSendingLive] = useState(false);
  const livePendingNotice = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (sendingLive) livePendingNotice.current?.focus(); }, [sendingLive]);
  const [confirmDeletePubId, setConfirmDeletePubId] = useState<string | null>(null);

  const selectedProfile = workspace.senderProfiles.find(
    (p) => p.id === selectedSenderProfileId,
  );
  const selectedWebhook = workspace.webhooks.find((w) => w.id === selectedWebhookId);
  const effectiveSenderName =
    senderMode === 'bot'
      ? 'Intendant'
      : senderNameOverride.trim() ||
        selectedProfile?.name ||
        selectedWebhook?.name ||
        'Webhook Sender';
  const effectiveSenderAvatar =
    senderMode === 'bot'
      ? undefined
      : senderAvatarOverride.trim() ||
        selectedProfile?.avatarUrl ||
        selectedWebhook?.avatarUrl ||
        undefined;

  // Keep both builders available in the draft, but only validate/publish the selected format.
  const activePayload = useMemo(() => messageMode === 'components_v2'
    ? { ...draftPayload, content: '', embeds: [], linkButtons: [] }
    : { ...draftPayload, componentsV2: [] }, [draftPayload, messageMode]);
  const publishedSelection = activeTemplate?.revisions.find((revision) =>
    revision.id === (selectedRevisionId === 'draft' ? activeTemplate.publishedRevisionId : selectedRevisionId));
  const publishedValidation = publishedSelection ? validateAndRenderEmbedDraft({
    messageMode: publishedSelection.messageMode,
    draft: publishedSelection.payload,
    variables: { ...publishedSelection.sampleVars, ...sampleVars },
    senderMode,
    mediaAssets: workspace.mediaAssets,
  }) : null;

  // Use the exact same validation + rendering module as the Worker publisher!
  const previewValidation = useMemo(
    () =>
      validateAndRenderEmbedDraft({
        messageMode,
        draft: activePayload,
        variables: sampleVars,
        senderMode,
        mediaAssets: workspace.mediaAssets,
      }),
    [messageMode, activePayload, sampleVars, senderMode, workspace.mediaAssets],
  );

  const sendValidation = composing ? previewValidation : publishedValidation;

  const previewRevision = activeTemplate?.revisions.find(revision =>
    revision.id === previewRevisionId && revision.templateId === activeTemplate.id && revision.guildId === workspace.guild.id,
  );
  const revisionPreviewValidation = useMemo(() => previewRevision ? validateAndRenderEmbedDraft({
    messageMode: previewRevision.messageMode,
    draft: previewRevision.payload,
    variables: previewRevision.sampleVars,
    senderMode: 'bot',
    mediaAssets: workspace.mediaAssets,
  }) : null, [previewRevision, workspace.mediaAssets]);

  const templateHasSentPubs = Boolean(
    activeTemplate &&
      workspace.publications.some(
        (p) => p.templateId === activeTemplate.id && p.status !== 'deleted',
      ),
  );

  const selectedChannelObj = workspace.availableChannels.find(
    (c) => c.id === selectedChannelId,
  );
  const selectedThread = threads.find(thread => thread.id === selectedThreadId);
  const scheduleThreadId = selectedThreadId === 'none' ? null : selectedThreadId;
  const scheduleDestinationIssue = workspace.channelsStatus !== 'available' || !selectedChannelObj || selectedChannelObj.isThread
    ? 'Choose a loaded channel under Destination or refresh Studio.'
    : scheduleThreadId && (!selectedThread || selectedThread.parentId !== selectedChannelObj.id)
      ? 'Choose an active thread under the selected channel, or post directly to the channel.'
      : senderMode !== 'bot' && (!selectedWebhook || selectedWebhook.status !== 'active' ||
        selectedWebhook.channelId !== selectedChannelObj.id || (senderMode === 'managed_webhook' && !selectedWebhook.managedByIntendant))
        ? 'Choose an active webhook for the selected channel and sender type.'
        : senderMode !== 'bot' && selectedSenderProfileId !== 'none' && !selectedProfile
          ? 'Choose a loaded sender profile or select Webhook default.'
          : '';
  const scheduleDeliveryActive = Boolean(isFixture || workspace.scheduleDelivery === 'active');
  const currentScheduleReview: ScheduleReview | null = scheduleDeliveryActive && activeTemplate && scheduledRevision && selectedChannelObj &&
    !scheduleDestinationIssue && scheduleInstant?.ok && pickedTime ? {
      guildId: workspace.guild.id,
      input: {
        templateId: activeTemplate.id,
        revisionId: scheduledRevision.id,
        channelId: selectedChannelObj.id,
        channelName: selectedChannelObj.name,
        threadId: scheduleThreadId,
        senderMode,
        webhookId: senderMode === 'bot' ? null : selectedWebhook?.id ?? null,
        senderProfileId: selectedSenderProfileId === 'none' ? null : selectedSenderProfileId,
        allowedRoleIds: [...allowedRoleIds],
        timezone: scheduleTimeZone,
        nextRunAt: scheduleInstant.iso,
        recurrence: schedRecurrence,
      },
      template: activeTemplate.name,
      revision: scheduledRevision.version,
      destination: `#${selectedChannelObj.name}${scheduleThreadId && selectedThread ? ' / ' + selectedThread.name.replace(selectedChannelObj.name + ' / ', '') : ''}`,
      sender: senderMode === 'bot' ? 'Intendant (bot)'
        : `${senderMode === 'managed_webhook' ? 'Intendant-managed webhook' : 'Verified webhook'}: ${selectedWebhook?.name}${selectedProfile ? ' · Profile: ' + selectedProfile.name : ''}`,
      roleMentions: allowedRoleIds.map(id => {
        const role = workspace.roles.find(item => item.id === id);
        return role ? '@' + role.name : 'Role ID ' + id;
      }),
      localStart: `${scheduleDate} at ${scheduleClock} · ${scheduleTimeZone} (${pickedTime.offset})`,
    } : null;
  const scheduleReviewExpired = Boolean(scheduleReview && !validateScheduleInstant(scheduleReview.input.nextRunAt).ok);
  const scheduleReviewChanged = Boolean(scheduleReview && JSON.stringify(scheduleReview) !== JSON.stringify(currentScheduleReview));

  function openScheduleReview() {
    if (!currentScheduleReview || mutating || scheduleRequest.current) return;
    if (!validateScheduleInstant(currentScheduleReview.input.nextRunAt).ok) {
      setScheduleSubmitIssue('Choose a date and time in the future.');
      return;
    }
    setScheduleReviewError('');
    setScheduleReview(currentScheduleReview);
  }

  async function confirmSchedule() {
    if (!scheduleReview || mutating || scheduleRequest.current || scheduleReviewError) return;
    if (!validateScheduleInstant(scheduleReview.input.nextRunAt).ok) {
      setScheduleSubmitIssue('Choose a date and time in the future.');
      setScheduleReviewError('The first run time has passed. Go back and choose a future time.');
      return;
    }
    if (scheduleReviewChanged) return;
    scheduleRequest.current = true;
    setCreatingSchedule(true);
    const unconfirmed = 'Schedule creation was not confirmed. Check saved schedules before trying again.';
    try {
      const result = await onSchedulePublication(scheduleReview.input);
      if (result && !result.ok) {
        setScheduleReviewError(result.error ? `${result.error} ${unconfirmed}` : unconfirmed);
        return;
      }
      setScheduleReview(null);
    } catch {
      setScheduleReviewError(unconfirmed);
    } finally {
      scheduleRequest.current = false;
      setCreatingSchedule(false);
    }
  }
  const destinationIssues: string[] = [];
  const verificationUnavailable = workspace.channelsStatus === 'unavailable' ||
    (workspace.channelsStatus === 'available' && senderMode === 'bot' && botHasAdministrator === null);

  if (workspace.channelsStatus === 'not_installed') {
    destinationIssues.push('Intendant is not installed on this server. Check Setup, then refresh Studio.');
  } else if (workspace.channelsStatus === 'unavailable') {
    destinationIssues.push('Channel access could not be checked. Refresh Studio before relying on this destination.');
  } else if (!selectedChannelObj || selectedChannelObj.isThread) {
    destinationIssues.push(selectedChannelId
      ? 'The selected channel is no longer in the available list. Choose an available channel or refresh Studio.'
      : 'Choose a Discord channel under Channel.');
  } else {
    if (selectedThreadId !== 'none' && selectedThread?.parentId !== selectedChannelObj.id) {
      destinationIssues.push(selectedThread
        ? 'The selected thread belongs to a different channel. Choose that channel, select one of this channel’s threads, or post directly to the channel.'
        : 'The selected thread is no longer in the active list. Refresh Studio or choose Post directly to channel.');
    }
    if (senderMode === 'bot') {
      if (botHasAdministrator === false) {
        destinationIssues.push('Sending as Intendant requires Administrator. Check the bot in Setup and refresh Studio.');
      } else if (botHasAdministrator === null) {
        destinationIssues.push('Administrator has not been verified. Check Setup and refresh Studio.');
      }
      const thread = selectedThread?.parentId === selectedChannelObj.id ? selectedThread : undefined;
      const target = selectedThreadId === 'none' ? selectedChannelObj : thread;
      if (!selectedChannelObj.botCanSend) {
        destinationIssues.push('Intendant cannot post to this channel. Check View Channel and Send Messages in Discord or select another channel.');
      } else if (thread && !thread.botCanSend) {
        destinationIssues.push('Intendant cannot post to this thread. Check Send Messages in Threads or post directly to the channel.');
      }
      if (sendValidation?.valid && sendValidation.rendered.embeds.length > 0 && target && !target.botCanEmbed) {
        destinationIssues.push(composing
          ? 'This message contains embeds. Check Embed Links for this destination or choose another one.'
          : 'The selected revision contains embeds. Check Embed Links for this destination or choose another one.');
      }
      if (sendValidation?.valid && sendValidation.rendered.attachments.length > 0 && target && !target.botCanAttach) {
        destinationIssues.push(composing
          ? 'This message contains attachments. Check Attach Files for this destination or choose another one.'
          : 'The selected revision contains attachments. Check Attach Files for this destination or choose another one.');
      }
    } else if (!selectedWebhook) {
      destinationIssues.push('Choose a verified webhook for the selected channel.');
    } else if (selectedWebhook.status !== 'active') {
      destinationIssues.push(`The selected webhook is marked ${selectedWebhook.status}. Select an active webhook or re-verify it.`);
    } else if (selectedWebhook.channelId !== selectedChannelObj.id) {
      destinationIssues.push(`The selected webhook belongs to #${selectedWebhook.channelName}. Select a webhook for this channel or choose its channel.`);
    } else if (senderMode === 'managed_webhook' && !selectedWebhook.managedByIntendant) {
      destinationIssues.push('The selected webhook is not managed by Intendant. Choose a managed webhook or switch to the verified existing webhook sender.');
    }
  }
  if (senderMode !== 'bot' && selectedSenderProfileId !== 'none' && !selectedProfile) {
    destinationIssues.push('The selected sender profile is no longer available. Choose another profile or Webhook default.');
  }
  const destinationStatus = destinationIssues.length ? verificationUnavailable
    ? 'Destination checks incomplete' : 'Destination needs attention'
    : 'No destination blocker found';

  const messageSource = composing ? { draft: activePayload, messageMode } :
    activeTemplate && publishedSelection ? { templateId: activeTemplate.id, revisionId: publishedSelection.id } : null;
  const currentLiveReview: LiveSendReview | null = messageSource && selectedChannelObj &&
    sendValidation?.valid && destinationIssues.length === 0 ? {
      guildId: workspace.guild.id,
      input: {
        ...messageSource,
        channelId: selectedChannelObj.id, threadId: selectedThread?.id ?? null,
        senderMode, webhookId: senderMode === 'bot' ? null : selectedWebhook?.id ?? null,
        senderProfileId: selectedSenderProfileId === 'none' ? null : selectedSenderProfileId,
        senderNameOverride: senderNameOverride.trim() || null,
        senderAvatarOverride: senderAvatarOverride.trim() || null,
        allowedRoleIds: [...allowedRoleIds], variables: { ...sampleVars }, isTest: false,
      },
      destination: '#' + selectedChannelObj.name + (selectedThread ? ' / ' +
        selectedThread.name.replace(selectedChannelObj.name + ' / ', '') : ''),
      template: activeTemplate?.name ?? 'One-time message', version: publishedSelection?.version ?? null,
      sender: senderMode === 'bot' ? 'Intendant (bot)' :
        effectiveSenderName + ' (' + (senderMode === 'managed_webhook' ? 'Intendant-managed webhook' : 'Verified webhook') + ')',
      effectiveAvatar: effectiveSenderAvatar,
      allowedMentions: allowedRoleIds.map(id => {
        const role = workspace.roles.find(item => item.id === id);
        return role ? '@' + role.name : 'Role ID ' + id;
      }),
    } : null;
  const liveReviewChanged = Boolean(liveReview && JSON.stringify(liveReview) !== JSON.stringify(currentLiveReview));

  function reviewedInput(review: LiveSendReview, isTest: boolean) {
    const input = { ...review.input, isTest };
    if (input.draft !== undefined && isTest) input.allowedRoleIds = [];
    return input;
  }

  function attemptScope(review: LiveSendReview, isTest: boolean) {
    return JSON.stringify([review.guildId, reviewedInput(review, isTest)]);
  }

  const recheckingLive = Boolean(!sendingLive && composing && currentLiveReview && directSendKeys.has(attemptScope(currentLiveReview, false)));
  const recheckingTest = Boolean(composing && currentLiveReview && directSendKeys.has(attemptScope(currentLiveReview, true)));

  async function sendReviewed(review: LiveSendReview, isTest: boolean) {
    if (mutating || liveSendRequest.current) return;
    liveSendRequest.current = true;
    (isTest ? setSendingTest : setSendingLive)(true);
    setLocalError(null);
    setSendFeedback(null);
    setSendSuccess(null);
    const input = reviewedInput(review, isTest);
    const direct = input.draft !== undefined;
    // Reusing the key after an uncertain response prevents a second Discord write.
    const keyScope = direct ? attemptScope(review, isTest) : '';
    try {
      const storageKey = direct ? await directAttemptStorageKey(keyScope, isFixture) : null;
      if (direct) {
        input.idempotencyKey = directSendKeys.get(keyScope) ?? readDirectAttempt(storageKey) ?? crypto.randomUUID();
        rememberDirectSend(keyScope, input.idempotencyKey);
        storeDirectAttempt(storageKey, input.idempotencyKey);
      }
      const result = await onPublishToDiscord(input);
      if (!result.ok) {
        if (direct && (result.publicationStatus === 'failed' || result.publicationStatus === 'blocked_permissions')) {
          rememberDirectSend(keyScope, null);
          storeDirectAttempt(storageKey, null);
        }
        setSendFeedback({ isTest, target: review.destination, version: review.version, code: result.code, error: result.error });
      } else {
        if (direct) {
          rememberDirectSend(keyScope, null);
          storeDirectAttempt(storageKey, null);
        }
        setSendSuccess({ message: isFixture ? 'Fixture send recorded.' : 'Discord send recorded.', next: 'sent' });
      }
    } catch {
      setSendFeedback({ isTest, target: review.destination, version: review.version, error: 'The send result could not be checked.' });
    } finally {
      liveSendRequest.current = false;
      (isTest ? setSendingTest : setSendingLive)(false);
      if (!isTest) setLiveReview(null);
    }
  }

  async function confirmLiveSend() {
    if (liveReview && !liveReviewChanged) await sendReviewed(liveReview, false);
  }

  const updateEmbedAt = (idx: number, patch: Partial<ClassicEmbedSpec>) => {
    setDraftPayload((prev) => ({
      ...prev,
      embeds: prev.embeds.map((e, i) => (i === idx ? { ...e, ...patch } : e)),
    }));
  };

  const moveEmbedField = (embedIdx: number, fieldIdx: number, dir: -1 | 1) => {
    setDraftPayload((prev) => ({
      ...prev,
      embeds: prev.embeds.map((e, i) => {
        if (i !== embedIdx) return e;
        const nextIdx = fieldIdx + dir;
        if (nextIdx < 0 || nextIdx >= e.fields.length) return e;
        const nextFields = [...e.fields];
        const [item] = nextFields.splice(fieldIdx, 1);
        nextFields.splice(nextIdx, 0, item);
        return { ...e, fields: nextFields };
      }),
    }));
  };

  const addEmbedField = (embedIdx: number) => {
    setDraftPayload((prev) => ({
      ...prev,
      embeds: prev.embeds.map((e, i) =>
        i === embedIdx && e.fields.length < DISCORD_LIMITS.EMBED_FIELDS_MAX
          ? {
              ...e,
              fields: [
                ...e.fields,
                {
                  id: makeUid('fld'),
                  name: 'New field',
                  value: 'Value',
                  inline: true,
                  missingBehavior: 'hide_field',
                },
              ],
            }
          : e,
      ),
    }));
  };

  const updateEmbedField = (
    embedIdx: number,
    fieldIdx: number,
    patch: Partial<EmbedFieldSpec>,
  ) => {
    setDraftPayload((prev) => ({
      ...prev,
      embeds: prev.embeds.map((e, i) =>
        i === embedIdx
          ? {
              ...e,
              fields: e.fields.map((f, fi) => (fi === fieldIdx ? { ...f, ...patch } : f)),
            }
          : e,
      ),
    }));
  };

  const removeEmbedField = (embedIdx: number, fieldIdx: number) => {
    setDraftPayload((prev) => ({
      ...prev,
      embeds: prev.embeds.map((e, i) =>
        i === embedIdx
          ? { ...e, fields: e.fields.filter((_, fi) => fi !== fieldIdx) }
          : e,
      ),
    }));
  };

  const addV2Block = (kind: ComponentsV2Block['type']) => {
    let block: ComponentsV2Block;
    if (kind === 'text_display') {
      block = { id: makeUid('v2_txt'), type: 'text_display', content: '**{{event.title}}**\n{{event.summary}}' };
    } else if (kind === 'separator') {
      block = { id: makeUid('v2_sep'), type: 'separator', divider: true, spacing: 1 };
    } else if (kind === 'media_gallery') {
      block = {
        id: makeUid('v2_gal'),
        type: 'media_gallery',
        items: [
          {
            id: makeUid('v2_img'),
            url: workspace.mediaAssets[0]?.discordFetchUrl ?? 'https://cdn.example.com/artwork.png',
            description: 'Featured artwork',
          },
        ],
      };
    } else if (kind === 'section') {
      block = {
        id: makeUid('v2_sec'),
        type: 'section',
        texts: ['### {{event.title}}', '{{event.summary}}'],
        accessory: { type: 'link_button', label: 'Open link', url: '{{event.url}}' },
      };
    } else if (kind === 'action_row') {
      block = {
        id: makeUid('v2_row'),
        type: 'action_row',
        buttons: [{ id: makeUid('btn'), label: 'Learn more', url: '{{event.url}}' }],
      };
    } else {
      block = {
        id: makeUid('v2_cnt'),
        type: 'container',
        accentColorHex: '#52525b',
        blocks: [
          { id: makeUid('v2_in_txt'), type: 'text_display', content: '**{{event.title}}**' },
        ],
      };
    }
    setDraftPayload((prev) => ({
      ...prev,
      componentsV2: [...prev.componentsV2, block],
    }));
  };

  const moveV2Block = (idx: number, dir: -1 | 1) => {
    setDraftPayload((prev) => {
      const nextIdx = idx + dir;
      if (nextIdx < 0 || nextIdx >= prev.componentsV2.length) return prev;
      const list = [...prev.componentsV2];
      const [item] = list.splice(idx, 1);
      list.splice(nextIdx, 0, item);
      return { ...prev, componentsV2: list };
    });
  };

  function loadRevisionDraft(revision: EmbedTemplateRecord['revisions'][number]) {
    setMessageMode(revision.messageMode);
    setDraftPayload(revision.payload);
    setSampleVars(revision.sampleVars);
    setLoadedRevisionVersion(revision.version);
    setPendingDraftRevision(null);
  }

  function requestRevisionDraft(revision: EmbedTemplateRecord['revisions'][number], trigger: HTMLButtonElement) {
    const matchesEditor = (mode: EmbedMessageMode, payload: EmbedMessageDraft, vars: TemplateSampleVariables) =>
      mode === messageMode &&
      JSON.stringify(payload) === JSON.stringify(draftPayload) &&
      JSON.stringify(vars) === JSON.stringify(sampleVars);
    const hasUnsavedContent = activeTemplate && !matchesEditor(activeTemplate.messageMode, activeTemplate.draftPayload, activeTemplate.draftSampleVars);
    if (hasUnsavedContent && !matchesEditor(revision.messageMode, revision.payload, revision.sampleVars)) {
      revisionLoadTrigger.current = trigger;
      setPendingDraftRevision(revision);
      return;
    }
    loadRevisionDraft(revision);
  }

  function openDraftCopy(source: NonNullable<typeof draftCopySource>, name: string, suffix: string, trigger: HTMLButtonElement) {
    if (mutating || draftCopyAttempt.current) return;
    draftCopyTrigger.current = trigger;
    setDraftCopyName(name.slice(0, 80 - suffix.length).trimEnd() + suffix);
    setDraftCopyError('');
    setDraftCopySource({
      ...source,
      payload: structuredClone(source.payload),
      sampleVars: { ...source.sampleVars },
    });
  }

  function openRevisionCopy(revision: EmbedTemplateRecord['revisions'][number], trigger: HTMLButtonElement) {
    if (!activeTemplate) return;
    openDraftCopy({
      version: revision.version,
      description: activeTemplate.description,
      category: activeTemplate.category,
      messageMode: revision.messageMode,
      payload: revision.payload,
      sampleVars: revision.sampleVars,
    }, activeTemplate.name, ` (v${revision.version} copy)`, trigger);
  }

  function openEditorCopy(trigger: HTMLButtonElement) {
    if (!activeTemplate && !composing) return;
    openDraftCopy({
      version: null,
      description: description.trim() || null,
      category,
      messageMode,
      payload: draftPayload,
      sampleVars,
    }, name.trim() || activeTemplate?.name || '', composing ? '' : ' (Draft copy)', trigger);
  }

  async function saveDraftCopy() {
    const name = draftCopyName.trim();
    if (!draftCopySource || !name || mutating || draftCopyAttempt.current) return;
    const attempt = {};
    draftCopyAttempt.current = attempt;
    setCopyingDraft(true);
    setDraftCopyError('');
    try {
      const created = await onCreateTemplate({
        name,
        description: draftCopySource.description,
        category: draftCopySource.category,
        messageMode: draftCopySource.messageMode,
        payload: structuredClone(draftCopySource.payload),
        sampleVars: { ...draftCopySource.sampleVars },
        publishInitialRevision: false,
      });
      if (draftCopyAttempt.current !== attempt) return;
      if (!created) {
        setDraftCopyError('Could not create the new draft. Your name and original edits are unchanged.');
        return;
      }
      setDraftCopySource(null);
      if (!composing) onSelectTemplate(created.id);
      else setSendSuccess({ message: 'Template saved as an unpublished draft.', next: 'templates' });
    } catch {
      if (draftCopyAttempt.current === attempt) setDraftCopyError('Could not create the new draft. Your name and original edits are unchanged.');
    } finally {
      if (draftCopyAttempt.current === attempt) {
        draftCopyAttempt.current = null;
        setCopyingDraft(false);
      }
    }
  }

  const handleSaveDraft = async () => {
    if (!activeTemplate) return;
    setLocalError(null);
    await onUpdateTemplate(activeTemplate.id, {
      name,
      description: description.trim() || null,
      category,
      messageMode,
      draftPayload,
      draftSampleVars: sampleVars,
    });
  };

  const handlePublishRev = async () => {
    if (!activeTemplate) return;
    setLocalError(null);
    if (!previewValidation.valid) {
      setLocalError(previewValidation.errors[0]?.message ?? 'Fix validation errors first.');
      return;
    }
    await onPublishRevision(activeTemplate.id, {
      changeNote: changeNote.trim() || undefined,
      messageMode,
      draftPayload: activePayload,
      draftSampleVars: sampleVars,
    });
  };

  const handleCreateTemplateSubmit = async () => {
    const cleanName = newTplName.trim();
    if (!cleanName) return;
    const starters = buildStarterTemplates(
      workspace.guild.id,
      workspace.guild.name,
      new Date().toISOString(),
    );
    let mode: EmbedMessageMode = 'classic';
    let tplCategory: EmbedTemplateCategory = 'custom';
    let payload: EmbedMessageDraft = {
      content: '',
      embeds: [makeBlankClassicEmbed()],
      linkButtons: [],
      attachments: [],
      componentsV2: [],
    };
    let vars: TemplateSampleVariables = {
      'server.name': workspace.guild.name,
      'server.id': workspace.guild.id,
      'timestamp.iso': new Date().toISOString(),
    };
    if (newTplStarter === 'blank_v2') {
      mode = 'components_v2';
      payload = {
        content: '',
        embeds: [],
        linkButtons: [],
        attachments: [],
        componentsV2: [
          { id: makeUid('v2_txt'), type: 'text_display', content: '**{{event.title}}**\n{{event.summary}}' },
        ],
      };
      vars['event.title'] = 'Update Title';
      vars['event.summary'] = 'Structured Components V2 announcement.';
    } else if (newTplStarter === 'starter_announcement') {
      const s = starters[0];
      tplCategory = s.category;
      payload = s.payload;
      vars = s.sampleVars;
    } else if (newTplStarter === 'starter_creator') {
      const s = starters[1];
      tplCategory = s.category;
      payload = s.payload;
      vars = s.sampleVars;
    }
    const created = await onCreateTemplate({
      name: cleanName,
      category: tplCategory,
      messageMode: mode,
      payload,
      sampleVars: vars,
      publishInitialRevision: true,
    });
    setNewTplOpen(false);
    setNewTplName('');
    if (created) onSelectTemplate(created.id);
  };

  const handleImportSubmit = async () => {
    setImportError(null);
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(importJsonText) as Record<string, unknown>;
    } catch {
      setImportError('Paste valid JSON exported from Intendant.');
      return;
    }
    try {
      const created = await onCreateTemplate({
        name: String(parsed.name || 'Imported Template'),
        description: typeof parsed.description === 'string' ? parsed.description : null,
        category:
          parsed.category === 'announcement' || parsed.category === 'creator_activity'
            ? parsed.category
            : 'custom',
        messageMode: parsed.messageMode === 'components_v2' ? 'components_v2' : 'classic',
        payload: (parsed.payload as EmbedMessageDraft) ?? undefined,
        sampleVars: (parsed.sampleVars as TemplateSampleVariables) ?? undefined,
        publishInitialRevision: false,
      });
      setImportOpen(false);
      setImportJsonText('');
      if (created) onSelectTemplate(created.id);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import rejected.');
    }
  };

  const handleFileUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 512 * 1024) {
      setLocalError('Uploaded images must be 512 KB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void onUploadMedia({
          name: file.name.replace(/\.[^.]+$/, ''),
          kind: mediaKind,
          sourceType: 'uploaded',
          dataUri: reader.result,
        });
      }
    };
    reader.readAsDataURL(file);
    event.target.value = '';
  };

  const sendDiagnostic = sendFeedback?.code && Object.hasOwn(sendDiagnostics, sendFeedback.code)
    ? sendDiagnostics[sendFeedback.code] : confirmationUnclear;
  const allHistoryKinds = useRef<HTMLButtonElement>(null);
  const historyCount = useRef<HTMLParagraphElement>(null);
  const searchWords = publicationHistory.search.toLowerCase().split(/\s+/).map(word => word.replace(/^#/, '')).filter(Boolean);
  const matchingPublications = section !== 'sent' ? [] : workspace.publications
    .filter(pub => {
      if (pub.guildId !== workspace.guild.id) return false;
      if (!searchWords.length) return true;
      const template = workspace.templates.find(item => item.id === pub.templateId);
      const text = [
        pub.channelName, pub.threadName, pub.senderNameSnapshot, template?.name, pub.renderedSummary,
        pub.id, pub.channelId, pub.threadId, pub.discordMessageId, pub.errorCode,
      ].filter(Boolean).join(' ').toLowerCase();
      return searchWords.every(word => text.includes(word));
    })
    .filter(pub => publicationHistory.kind === 'all' || pub.isTest === (publicationHistory.kind === 'test'))
    .map(pub => ({ pub, evidence: describePublication(pub, workspace.guild.id, isFixture) }))
    .filter(({ evidence }) => publicationHistory.outcome === 'all' ||
      (publicationHistory.outcome === 'receipt' ? evidence.hasReceipt : evidence.needsReview));
  const visiblePublications = matchingPublications.slice(0, publicationHistory.limit);
  const morePublications = Math.min(PUBLICATION_BATCH_SIZE, matchingPublications.length - visiblePublications.length);

  return (
    <div className="space-y-6">
      {section === 'templates' && <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
          <FileImport className="size-3.5" aria-hidden="true" />
          Import JSON
        </Button>
        <Button size="sm" onClick={() => setNewTplOpen(true)}>
          <Plus className="size-3.5" aria-hidden="true" />
          New template
        </Button>
      </div>}

      {showDestination && botHasAdministrator === false ? (
        <Alert className="border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]">
          <AlertTriangle className="size-4" aria-hidden="true" />
          <AlertTitle className="text-sm font-medium">
            Administrator permission missing on Discord
          </AlertTitle>
          <AlertDescription className="text-sm">
            Drafting and previewing templates remains available, but sending as Intendant or creating managed webhooks is blocked until Administrator is restored.
          </AlertDescription>
        </Alert>
      ) : null}

      {localError || actionError ? (
        <Alert variant="destructive">
          <AlertTitle className="text-sm font-medium">Studio notice</AlertTitle>
          <AlertDescription className="text-sm">{localError || actionError}</AlertDescription>
        </Alert>
      ) : null}

      {section === 'templates' && <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle ref={draftTrayHeading} tabIndex={-1} role="heading" aria-level={2} className="text-[17px] font-semibold">Message library</CardTitle>
              <CardDescription className="text-sm">
                {filteredTemplates.length} of {workspace.templates.length} saved templates
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                aria-label="Search templates"
                placeholder="Search templates..."
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                className="h-8 w-52 max-w-full"
              />
              <Button
                type="button"
                variant={showArchived ? 'secondary' : 'outline'}
                size="sm"
                onClick={() => onShowArchivedChange(!showArchived)}
              >
                <Archive className="size-3.5" aria-hidden="true" />
                <span>{showArchived ? 'Showing archived' : 'Active only'}</span>
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {collectionControls}
          <div role="group" aria-label="Template filters" className="grid gap-2 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center">
            <Select value={libraryFilters.category} onValueChange={(category: LibraryFilters['category']) => onLibraryFiltersChange({ ...libraryFilters, category })}>
              <SelectTrigger aria-label="Filter templates by category"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">Any category</SelectItem>
                {Object.entries(studioCategories).map(([id,label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={libraryFilters.status} onValueChange={(status: LibraryFilters['status']) => onLibraryFiltersChange({ ...libraryFilters, status })}>
              <SelectTrigger aria-label="Filter templates by publication"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">Any publication state</SelectItem><SelectItem value="draft">Draft only</SelectItem><SelectItem value="published">Published</SelectItem></SelectContent>
            </Select>
            <Select value={libraryFilters.format} onValueChange={(format: LibraryFilters['format']) => onLibraryFiltersChange({ ...libraryFilters, format })}>
              <SelectTrigger aria-label="Filter templates by format"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">Any format</SelectItem><SelectItem value="classic">Classic</SelectItem><SelectItem value="components_v2">Components V2</SelectItem></SelectContent>
            </Select>
            <Select value={libraryFilters.sort} onValueChange={(sort: LibraryFilters['sort']) => onLibraryFiltersChange({ ...libraryFilters, sort })}>
              <SelectTrigger aria-label="Sort templates"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="newest">Recently updated</SelectItem><SelectItem value="name">Name A to Z</SelectItem><SelectItem value="oldest">Oldest updated</SelectItem></SelectContent>
            </Select>
            {(collectionFilterActive || searchQuery || showArchived || Object.entries(defaultLibraryFilters).some(([key, value]) => libraryFilters[key as keyof LibraryFilters] !== value)) &&
              <Button variant="ghost" size="sm" onClick={() => { onSearchChange(''); onShowArchivedChange(false); onLibraryFiltersChange(defaultLibraryFilters); onClearCollectionFilter(); }}>Clear filters</Button>}
          </div>
          {activeTemplate && !filteredTemplates.some(item => item.id === activeTemplate.id) &&
            <p className="text-xs text-muted-foreground">Still editing {activeTemplate.name}. The open template is outside these filters.</p>}
          {unsavedDrafts.length > 0 && <section aria-label="Unsaved drafts" className="mb-4 grid gap-2 rounded-md border border-border bg-muted/20 p-3">
            <p role="status" className="text-sm font-medium">{unsavedDrafts.length} unsaved {unsavedDrafts.length===1?'draft':'drafts'} in this Studio</p>
            <p className="text-xs text-muted-foreground">These edits are only in this open Studio. Save before leaving. Your browser may warn you before a reload or close.</p>
            <ul className="grid gap-2">
              {unsavedDrafts.map(draft => <li key={draft.scope} className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 break-words text-sm">{draft.name}{activeTemplate?.id===draft.id?' (open)':''}</span>
                <div className="flex flex-wrap gap-1.5">
                  {activeTemplate?.id!==draft.id && <Button type="button" size="sm" variant="outline"
                    aria-label={`Resume draft: ${draft.name}`} onClick={()=>onResumeDraft(draft)}>Resume draft</Button>}
                  <Button type="button" size="sm" variant="ghost" disabled={mutating}
                    aria-label={`Discard edits: ${draft.name}`} onClick={event=>onDiscardDraft(draft,event.currentTarget)}>Discard edits</Button>
                </div>
              </li>)}
            </ul>
          </section>}
          {filteredTemplates.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No templates match. Clear the filters or change what you are looking for.
            </p>
          ) : (
            <div role="group" aria-label="Saved templates" className="grid grid-cols-[minmax(0,1fr)] gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {filteredTemplates.map((tpl) => {
                const selected = activeTemplate?.id === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => onSelectTemplate(tpl.id)}
                    aria-pressed={selected}
                    className={`flex min-w-0 flex-col items-start gap-1.5 rounded-md border p-3 text-left transition-colors ${
                      selected
                        ? 'border-foreground bg-muted/60'
                        : 'border-border bg-card hover:bg-muted/30'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-sm font-medium text-foreground">
                        {tpl.name}
                      </span>
                      <Badge variant="outline" className="shrink-0 text-xs tabular-nums">
                        {tpl.publishedVersion > 0 ? `v${tpl.publishedVersion}` : 'Draft'}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <span>
                        {tpl.messageMode === 'components_v2' ? 'Components V2' : 'Classic'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{studioCategories[tpl.category]}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>}

      {scheduling && !focusedSchedule && (workspace.templates.some(template => !template.archivedAt) ? (
        <div className="max-w-sm space-y-1.5">
          <Label htmlFor="schedule-template">Template</Label>
          <Select value={activeTemplate?.id ?? ''} onValueChange={onSelectTemplate}>
            <SelectTrigger id="schedule-template"><SelectValue placeholder="Choose a template" /></SelectTrigger>
            <SelectContent>
              {workspace.templates.filter(template => !template.archivedAt).map(template => (
                <SelectItem key={template.id} value={template.id}>{template.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : <p className="text-sm text-muted-foreground">Create and publish a template revision to schedule a message.</p>)}

      {(composing || editingTemplate || scheduling || section === 'sent') && (
        <div className={composing || editingTemplate || scheduling ? 'grid gap-6 xl:grid-cols-12' : 'max-w-4xl'}>
          {(composing || editingTemplate) && <div className="min-w-0 space-y-6 xl:col-span-7">
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-[18px] font-semibold">
                      {composing ? 'Message editor' : 'Template editor'}
                    </CardTitle>
                    {activeTemplate && <CardDescription className="text-sm">
                      {activeTemplate.publishedVersion > 0
                        ? `Latest published revision: v${activeTemplate.publishedVersion}`
                        : 'Unpublished draft'}
                    </CardDescription>}
                  </div>
                  {composing && <Button variant="outline" size="sm" onClick={() => onSectionChange('templates')}>Browse saved templates</Button>}
                  {activeTemplate && <div className="flex flex-wrap items-center gap-1.5">
                    {!activeTemplate.archivedAt && <Button type="button" variant="outline" size="sm" disabled={mutating} onClick={() => onUseSavedInCompose(activeTemplate)}>Use saved template in Compose</Button>}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={mutating}
                      onClick={() => void onDuplicateTemplate(activeTemplate.id)}
                    >
                      <DuplicateIcon className="size-3.5" aria-hidden="true" />
                      <span>Duplicate saved draft</span>
                    </Button>
                    <Button type="button" variant="outline" size="sm" disabled={mutating}
                      onClick={(event) => openEditorCopy(event.currentTarget)}>
                      Copy editor draft
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={async () => {
                        const data = await onExportTemplate(activeTemplate.id);
                        if (data) {
                          setExportedJson(JSON.stringify(data, null, 2));
                          setExportOpen(true);
                        }
                      }}
                    >
                      <Download className="size-3.5" aria-hidden="true" />
                      <span>Export JSON</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={mutating}
                      onClick={() =>
                        void onUpdateTemplate(activeTemplate.id, {
                          archived: !activeTemplate.archivedAt,
                        })
                      }
                    >
                      <Archive className="size-3.5" aria-hidden="true" />
                      <span>{activeTemplate.archivedAt ? 'Unarchive' : 'Archive'}</span>
                    </Button>
                  </div>}
                </div>
              </CardHeader>

              <CardContent className="space-y-5">
                {shelfKey && <StudioDraftShelf key={shelfKey} storageKey={shelfKey} mode={messageMode} payload={draftPayload}
                  sampleVars={sampleVars} replacingEdits={hasLocalEdits} blocked={mutating || sendingLive || sendingTest}
                  mediaIds={new Set(workspace.mediaAssets.map(asset => asset.id))} onOpen={openShelfDraft}
                  onSave={draft => onShelfCheckpoint({ ...draft, payload: draftPayload, sampleVars })} onDelete={onShelfDelete} />}
                <div className="grid gap-4 sm:grid-cols-2">
                  {activeTemplate && <div className="min-w-0 space-y-1.5">
                    <Label htmlFor="tpl-name-input">Template name</Label>
                    <Input
                      id="tpl-name-input"
                      ref={templateNameField}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </div>}
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor="tpl-mode-select">Discord message mode</Label>
                    <Select
                      value={messageMode}
                      onValueChange={(v) => {
                        setMessageMode(v as EmbedMessageMode);
                        if (v === 'components_v2') {
                          setDraftPayload((prev) => {
                            if (prev.componentsV2.length) return prev;
                            const embed = prev.embeds[0];
                            const migrated = [prev.content, embed?.title ? '**' + embed.title + '**' : '', embed?.description]
                              .filter((part): part is string => Boolean(part?.trim())).join('\n');
                            return migrated ? { ...prev, componentsV2: [
                              { id: makeUid('v2_txt'), type: 'text_display', content: migrated },
                            ] } : prev;
                          });
                        }
                      }}
                    >
                      <SelectTrigger className="max-w-full" id="tpl-mode-select">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="classic">Classic message &amp; embeds</SelectItem>
                        <SelectItem value="components_v2">Components V2</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {messageMode === 'components_v2' && (draftPayload.content.trim() || draftPayload.embeds.length || draftPayload.linkButtons.length) ? (
                  <p className="text-xs text-muted-foreground">
                    {composing ? 'Only Components V2 blocks are used in this format.' : 'Only the blocks in Content will be published in this V2 revision. Previous Classic revisions are unchanged.'}
                  </p>
                ) : null}
                {templateHasSentPubs ? (
                  <p className="text-xs text-muted-foreground">
                    Discord keeps Classic embeds and Components V2 permanent per posted message. Changing modes affects new sends; editing an earlier sent message across modes requires posting a new message.
                  </p>
                ) : null}

                {activeTemplate && <div className="grid gap-4 sm:grid-cols-2">
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor="tpl-cat-select">Category</Label>
                    <Select
                      value={category}
                      onValueChange={(v) => setCategory(v as EmbedTemplateCategory)}
                    >
                      <SelectTrigger className="max-w-full" id="tpl-cat-select">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="announcement">Announcement</SelectItem>
                        <SelectItem value="creator_activity">Creator Activity Alert</SelectItem>
                        <SelectItem value="custom">Custom</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor="tpl-desc-input">Description</Label>
                    <Input
                      id="tpl-desc-input"
                      placeholder="Optional internal note for moderators"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </div>
                </div>}

                <Separator />

                <Tabs defaultValue="builder" className="w-full">
                  <TabsList className="flex h-auto w-full flex-wrap">
                    <TabsTrigger value="builder">Content</TabsTrigger>
                    <TabsTrigger value="variables">Variables</TabsTrigger>
                    <TabsTrigger value="media">Guild Media</TabsTrigger>
                    {activeTemplate && <TabsTrigger value="revisions">
                      Revisions ({activeTemplate.revisions.length})
                    </TabsTrigger>}
                  </TabsList>

                  <TabsContent value="builder" className="mt-4 space-y-5">
                    {hasBrandableStudioDraft(draftPayload, messageMode) && <BrandKitApplyButton key={messageMode}
                      guildId={workspace.guild.id} surface="studio" target={activeTemplate?.id ?? 'default'} isFixture={isFixture}
                      disabled={mutating} onApply={style => setDraftPayload(draft => applyBrandToStudioDraft(draft, messageMode, style))} />}
                    {messageMode === 'classic' ? (
                      <>
                        <div className="min-w-0 space-y-1.5">
                          <Label htmlFor="classic-content-input">
                            Message content above embeds
                          </Label>
                          <Textarea
                            id="classic-content-input"
                            rows={2}
                            placeholder="Optional text or {{source.name}} is live!"
                            value={draftPayload.content}
                            onChange={(e) =>
                              setDraftPayload((prev) => ({
                                ...prev,
                                content: e.target.value,
                              }))
                            }
                          />
                        </div>

                        <div className="space-y-3">
                          <div className="flex items-center justify-between">
                            <p className="text-sm font-medium text-foreground">
                              Embeds ({draftPayload.embeds.length}/{DISCORD_LIMITS.EMBEDS_MAX})
                            </p>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={draftPayload.embeds.length >= DISCORD_LIMITS.EMBEDS_MAX}
                              onClick={() =>
                                setDraftPayload((prev) => ({
                                  ...prev,
                                  embeds: [...prev.embeds, makeBlankClassicEmbed()],
                                }))
                              }
                            >
                              <Plus className="size-3.5" aria-hidden="true" />
                              <span>Add embed</span>
                            </Button>
                          </div>

                          {draftPayload.embeds.map((embed, eIdx) => (
                            <div
                              key={embed.id}
                              className="space-y-3 rounded-md border border-border bg-muted/20 p-3.5"
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-sm font-medium">Embed #{eIdx + 1}</span>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() =>
                                    setDraftPayload((prev) => ({
                                      ...prev,
                                      embeds: prev.embeds.filter((_, i) => i !== eIdx),
                                    }))
                                  }
                                >
                                  <Trash2 className="size-3.5" aria-hidden="true" />
                                  <span>Remove</span>
                                </Button>
                              </div>

                              <div className="grid gap-3 sm:grid-cols-2">
                                <div className="space-y-1">
                                  <Label htmlFor={`emb-title-${eIdx}`}>Title</Label>
                                  <Input
                                    id={`emb-title-${eIdx}`}
                                    value={embed.title ?? ''}
                                    onChange={(e) =>
                                      updateEmbedAt(eIdx, { title: e.target.value })
                                    }
                                  />
                                </div>
                                <div className="space-y-1">
                                  <Label htmlFor={`emb-url-${eIdx}`}>Title URL</Label>
                                  <Input
                                    id={`emb-url-${eIdx}`}
                                    placeholder="{{event.url}}"
                                    value={embed.url ?? ''}
                                    onChange={(e) =>
                                      updateEmbedAt(eIdx, { url: e.target.value })
                                    }
                                  />
                                </div>
                                <div className="space-y-1">
                                  <Label htmlFor={`emb-author-${eIdx}`}>Author name</Label>
                                  <Input
                                    id={`emb-author-${eIdx}`}
                                    value={embed.authorName ?? ''}
                                    onChange={(e) =>
                                      updateEmbedAt(eIdx, { authorName: e.target.value })
                                    }
                                  />
                                </div>
                                <div className="space-y-1">
                                  <Label htmlFor={`emb-color-${eIdx}`}>
                                    Accent hex (#RRGGBB)
                                  </Label>
                                  <Input
                                    id={`emb-color-${eIdx}`}
                                    placeholder="#52525b"
                                    value={embed.colorHex ?? ''}
                                    onChange={(e) =>
                                      updateEmbedAt(eIdx, { colorHex: e.target.value })
                                    }
                                  />
                                  <PaletteLibrary guildId={workspace.guild.id} fixture={isFixture}
                                    onApply={colors => updateEmbedAt(eIdx, { colorHex: colors.accent })} />
                                </div>
                              </div>

                              <div className="space-y-1">
                                <Label htmlFor={`emb-desc-${eIdx}`}>Description</Label>
                                <Textarea
                                  id={`emb-desc-${eIdx}`}
                                  rows={3}
                                  value={embed.description ?? ''}
                                  onChange={(e) =>
                                    updateEmbedAt(eIdx, { description: e.target.value })
                                  }
                                />
                              </div>

                              <div className="grid gap-3 sm:grid-cols-2">
                                <div className="space-y-1">
                                  <Label htmlFor={`emb-thumb-${eIdx}`}>Thumbnail URL</Label>
                                  <Input
                                    id={`emb-thumb-${eIdx}`}
                                    placeholder="{{media.thumbnailUrl}} or https://..."
                                    value={embed.thumbnailUrl ?? ''}
                                    onChange={(e) =>
                                      updateEmbedAt(eIdx, { thumbnailUrl: e.target.value })
                                    }
                                  />
                                </div>
                                <div className="space-y-1">
                                  <Label htmlFor={`emb-img-${eIdx}`}>Main image URL</Label>
                                  <Input
                                    id={`emb-img-${eIdx}`}
                                    placeholder="{{media.imageUrl}} or https://..."
                                    value={embed.imageUrl ?? ''}
                                    onChange={(e) =>
                                      updateEmbedAt(eIdx, { imageUrl: e.target.value })
                                    }
                                  />
                                </div>
                                <div className="space-y-1">
                                  <Label htmlFor={`emb-footer-${eIdx}`}>Footer text</Label>
                                  <Input
                                    id={`emb-footer-${eIdx}`}
                                    value={embed.footerText ?? ''}
                                    onChange={(e) =>
                                      updateEmbedAt(eIdx, { footerText: e.target.value })
                                    }
                                  />
                                </div>
                                <div className="space-y-1">
                                  <Label htmlFor={`emb-ts-${eIdx}`}>Timestamp</Label>
                                  <Select
                                    value={embed.timestampMode ?? 'none'}
                                    onValueChange={(v) =>
                                      updateEmbedAt(eIdx, {
                                        timestampMode: v as ClassicEmbedSpec['timestampMode'],
                                      })
                                    }
                                  >
                                    <SelectTrigger className="max-w-full" id={`emb-ts-${eIdx}`}>
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="none">None</SelectItem>
                                      <SelectItem value="now">Publish time</SelectItem>
                                      <SelectItem value="event">Event timestamp</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </div>
                              </div>

                              <div className="space-y-2 pt-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-medium text-muted-foreground">
                                    Fields ({embed.fields.length}/25)
                                  </span>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => addEmbedField(eIdx)}
                                  >
                                    <Plus className="size-3.5" aria-hidden="true" />
                                    <span>Add field</span>
                                  </Button>
                                </div>

                                {embed.fields.map((fld, fIdx) => (
                                  <div
                                    key={fld.id}
                                    className="space-y-2 rounded border border-border bg-card p-2.5"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-xs font-medium">
                                        Field #{fIdx + 1}
                                      </span>
                                      <div className="flex items-center gap-1">
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="sm"
                                          aria-label={`Move field ${fld.name} up`}
                                          disabled={fIdx === 0}
                                          onClick={() => moveEmbedField(eIdx, fIdx, -1)}
                                        >
                                          <ArrowUp className="size-3.5" aria-hidden="true" />
                                        </Button>
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="sm"
                                          aria-label={`Move field ${fld.name} down`}
                                          disabled={fIdx === embed.fields.length - 1}
                                          onClick={() => moveEmbedField(eIdx, fIdx, 1)}
                                        >
                                          <ArrowDown className="size-3.5" aria-hidden="true" />
                                        </Button>
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="sm"
                                          aria-label={`Remove field ${fld.name}`}
                                          onClick={() => removeEmbedField(eIdx, fIdx)}
                                        >
                                          <Trash2 className="size-3.5" aria-hidden="true" />
                                        </Button>
                                      </div>
                                    </div>
                                    <div className="grid gap-2 sm:grid-cols-2">
                                      <Input
                                        aria-label={`Field ${fIdx + 1} name`}
                                        value={fld.name}
                                        onChange={(e) =>
                                          updateEmbedField(eIdx, fIdx, { name: e.target.value })
                                        }
                                      />
                                      <Input
                                        aria-label={`Field ${fIdx + 1} value`}
                                        value={fld.value}
                                        onChange={(e) =>
                                          updateEmbedField(eIdx, fIdx, { value: e.target.value })
                                        }
                                      />
                                    </div>
                                    <div className="flex flex-wrap items-center gap-3 text-xs">
                                      <label className="flex items-center gap-1.5 cursor-pointer">
                                        <Checkbox
                                          checked={fld.inline}
                                          onCheckedChange={(c) =>
                                            updateEmbedField(eIdx, fIdx, { inline: c === true })
                                          }
                                        />
                                        <span>Inline</span>
                                      </label>
                                      <Select
                                        value={fld.missingBehavior ?? 'hide_field'}
                                        onValueChange={(v) =>
                                          updateEmbedField(eIdx, fIdx, {
                                            missingBehavior: v as 'hide_field' | 'fallback',
                                          })
                                        }
                                      >
                                        <SelectTrigger className="h-7 w-44 text-xs">
                                          <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                          <SelectItem value="hide_field">
                                            Hide if variable empty
                                          </SelectItem>
                                          <SelectItem value="fallback">Use fallback text</SelectItem>
                                        </SelectContent>
                                      </Select>
                                      {fld.missingBehavior === 'fallback' ? (
                                        <Input
                                          className="h-7 w-40 text-xs"
                                          placeholder="Fallback text"
                                          value={fld.fallback ?? ''}
                                          onChange={(e) =>
                                            updateEmbedField(eIdx, fIdx, {
                                              fallback: e.target.value,
                                            })
                                          }
                                        />
                                      ) : null}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-medium">Link buttons ({draftPayload.linkButtons.length}/5)</span>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={draftPayload.linkButtons.length >= 5}
                              onClick={() =>
                                setDraftPayload((prev) => ({
                                  ...prev,
                                  linkButtons: [
                                    ...prev.linkButtons,
                                    { id: makeUid('btn'), label: 'Open link', url: '{{event.url}}' },
                                  ],
                                }))
                              }
                            >
                              <Plus className="size-3.5" aria-hidden="true" />
                              <span>Add link button</span>
                            </Button>
                          </div>
                          {draftPayload.linkButtons.map((btn, idx) => (
                            <div key={btn.id} className="flex flex-wrap items-center gap-2">
                              <Input
                                className="w-40"
                                placeholder="Label"
                                value={btn.label}
                                onChange={(e) =>
                                  setDraftPayload((prev) => ({
                                    ...prev,
                                    linkButtons: prev.linkButtons.map((b, i) =>
                                      i === idx ? { ...b, label: e.target.value } : b,
                                    ),
                                  }))
                                }
                              />
                              <Input
                                className="min-w-0 flex-1"
                                placeholder="https://... or {{event.url}}"
                                value={btn.url}
                                onChange={(e) =>
                                  setDraftPayload((prev) => ({
                                    ...prev,
                                    linkButtons: prev.linkButtons.map((b, i) =>
                                      i === idx ? { ...b, url: e.target.value } : b,
                                    ),
                                  }))
                                }
                              />
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  setDraftPayload((prev) => ({
                                    ...prev,
                                    linkButtons: prev.linkButtons.filter((_, i) => i !== idx),
                                  }))
                                }
                              >
                                <Trash2 className="size-3.5" aria-hidden="true" />
                              </Button>
                            </div>
                          ))}
                        </div>
                      </>
                    ) : (
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-medium">Components V2 blocks</p>
                          <div className="flex flex-wrap gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => addV2Block('text_display')}
                            >
                              + Text Display
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => addV2Block('section')}
                            >
                              + Section
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => addV2Block('container')}
                            >
                              + Container
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => addV2Block('media_gallery')}
                            >
                              + Media Gallery
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => addV2Block('separator')}
                            >
                              + Separator
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => addV2Block('action_row')}
                            >
                              + Buttons
                            </Button>
                          </div>
                        </div>

                        {draftPayload.componentsV2.map((blk, bIdx) => (
                          <div
                            key={blk.id}
                            className="space-y-2 rounded-md border border-border bg-muted/20 p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <Badge variant="outline" className="text-xs">
                                {blk.type.replace('_', ' ')}
                              </Badge>
                              <div className="flex items-center gap-1">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  aria-label={`Move block ${bIdx + 1} up`}
                                  disabled={bIdx === 0}
                                  onClick={() => moveV2Block(bIdx, -1)}
                                >
                                  <ArrowUp className="size-3.5" aria-hidden="true" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  aria-label={`Move block ${bIdx + 1} down`}
                                  disabled={bIdx === draftPayload.componentsV2.length - 1}
                                  onClick={() => moveV2Block(bIdx, 1)}
                                >
                                  <ArrowDown className="size-3.5" aria-hidden="true" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() =>
                                    setDraftPayload((prev) => ({
                                      ...prev,
                                      componentsV2: prev.componentsV2.filter((_, i) => i !== bIdx),
                                    }))
                                  }
                                >
                                  <Trash2 className="size-3.5" aria-hidden="true" />
                                </Button>
                              </div>
                            </div>

                            {blk.type === 'text_display' ? (
                              <Textarea
                                rows={2}
                                value={blk.content}
                                onChange={(e) =>
                                  setDraftPayload((prev) => ({
                                    ...prev,
                                    componentsV2: prev.componentsV2.map((item, i) =>
                                      i === bIdx && item.type === 'text_display'
                                        ? { ...item, content: e.target.value }
                                        : item,
                                    ),
                                  }))
                                }
                              />
                            ) : blk.type === 'container' ? (
                              <div className="space-y-2">
                                <div className="flex items-center gap-2">
                                  <Label className="text-xs">Accent hex</Label>
                                  <Input
                                    className="h-7 w-28 text-xs"
                                    value={blk.accentColorHex ?? ''}
                                    onChange={(e) =>
                                      setDraftPayload((prev) => ({
                                        ...prev,
                                        componentsV2: prev.componentsV2.map((item, i) =>
                                          i === bIdx && item.type === 'container'
                                            ? { ...item, accentColorHex: e.target.value }
                                            : item,
                                        ),
                                      }))
                                    }
                                  />
                                </div>
                                  <PaletteLibrary guildId={workspace.guild.id} fixture={isFixture}
                                    onApply={colors => setDraftPayload(prev => ({ ...prev,
                                      componentsV2: prev.componentsV2.map((item, i) => i === bIdx && item.type === 'container'
                                        ? { ...item, accentColorHex: colors.accent } : item),
                                    }))} />
                                <p className="text-xs text-muted-foreground">
                                  Container wraps {blk.blocks.length} nested block(s) (previewed cleanly to the right).
                                </p>
                              </div>
                            ) : blk.type === 'section' ? (
                              <Textarea
                                rows={2}
                                value={blk.texts.join('\n')}
                                onChange={(e) =>
                                  setDraftPayload((prev) => ({
                                    ...prev,
                                    componentsV2: prev.componentsV2.map((item, i) =>
                                      i === bIdx && item.type === 'section'
                                        ? { ...item, texts: e.target.value.split('\n').slice(0, 3) }
                                        : item,
                                    ),
                                  }))
                                }
                              />
                            ) : blk.type === 'media_gallery' ? (
                              <Input
                                placeholder="https://... or {{media.imageUrl}}"
                                value={blk.items[0]?.url ?? ''}
                                onChange={(e) =>
                                  setDraftPayload((prev) => ({
                                    ...prev,
                                    componentsV2: prev.componentsV2.map((item, i) =>
                                      i === bIdx && item.type === 'media_gallery'
                                        ? {
                                            ...item,
                                            items: [{ id: makeUid('img'), url: e.target.value }],
                                          }
                                        : item,
                                    ),
                                  }))
                                }
                              />
                            ) : blk.type === 'action_row' ? (
                              <div className="grid gap-2 sm:grid-cols-2">
                                <Input
                                  placeholder="Button label"
                                  value={blk.buttons[0]?.label ?? ''}
                                  onChange={(e) =>
                                    setDraftPayload((prev) => ({
                                      ...prev,
                                      componentsV2: prev.componentsV2.map((item, i) =>
                                        i === bIdx && item.type === 'action_row'
                                          ? {
                                              ...item,
                                              buttons: [
                                                {
                                                  id: item.buttons[0]?.id ?? makeUid('btn'),
                                                  label: e.target.value,
                                                  url: item.buttons[0]?.url ?? '{{event.url}}',
                                                },
                                              ],
                                            }
                                          : item,
                                      ),
                                    }))
                                  }
                                />
                                <Input
                                  placeholder="https://... or {{event.url}}"
                                  value={blk.buttons[0]?.url ?? ''}
                                  onChange={(e) =>
                                    setDraftPayload((prev) => ({
                                      ...prev,
                                      componentsV2: prev.componentsV2.map((item, i) =>
                                        i === bIdx && item.type === 'action_row'
                                          ? {
                                              ...item,
                                              buttons: [
                                                {
                                                  id: item.buttons[0]?.id ?? makeUid('btn'),
                                                  label: item.buttons[0]?.label ?? 'Open',
                                                  url: e.target.value,
                                                },
                                              ],
                                            }
                                          : item,
                                      ),
                                    }))
                                  }
                                />
                              </div>
                            ) : (
                              <p className="text-xs text-muted-foreground">Horizontal divider separator</p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Attachments */}
                    <div className="space-y-2 border-t border-border pt-3">
                      <p className="text-sm font-medium">Attachments from Guild Media</p>
                      <div className="flex flex-wrap gap-2">
                        {workspace.mediaAssets.map((asset) => {
                          const attached = draftPayload.attachments.some(
                            (a) => a.mediaAssetId === asset.id,
                          );
                          return (
                            <Button
                              key={asset.id}
                              type="button"
                              variant={attached ? 'secondary' : 'outline'}
                              size="sm"
                              onClick={() =>
                                setDraftPayload((prev) => ({
                                  ...prev,
                                  attachments: attached
                                    ? prev.attachments.filter((a) => a.mediaAssetId !== asset.id)
                                    : [
                                        ...prev.attachments,
                                        {
                                          mediaAssetId: asset.id,
                                          filename: `${asset.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.png`,
                                        },
                                      ],
                                }))
                              }
                            >
                              {attached ? <Check className="size-3.5" aria-hidden="true" /> : <Plus className="size-3.5" aria-hidden="true" />}
                              <span>{asset.name}</span>
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  </TabsContent>

                  <TabsContent value="variables" className="mt-4 space-y-4">
                    <p className="text-sm text-muted-foreground">
                      Insert typed placeholder tokens into any field and adjust sample values below to inspect the live preview. Untrusted alert text automatically escapes Discord mentions.
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {TEMPLATE_VARIABLE_CATALOG.map((spec) => (
                        <div key={spec.key} className="space-y-1">
                          <Label htmlFor={`var-${spec.key}`} className="text-xs">
                            <span>{spec.label}</span>{' '}
                            <span className="font-mono text-muted-foreground">{`{{${spec.key}}}`}</span>
                          </Label>
                          <Input
                            id={`var-${spec.key}`}
                            className="h-8 text-xs"
                            placeholder={spec.example}
                            value={sampleVars[spec.key] ?? ''}
                            onChange={(e) =>
                              setSampleVars((prev) => ({
                                ...prev,
                                [spec.key]: e.target.value,
                              }))
                            }
                          />
                        </div>
                      ))}
                    </div>
                  </TabsContent>

                  <TabsContent value="media" className="mt-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm text-muted-foreground">
                        Upload or link reusable images scoped to {workspace.guild.name}.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setBrandedModalOpen(true)}
                        >
                          <PhotoPlus className="size-3.5" aria-hidden="true" />
                          <span>Create branded card</span>
                        </Button>
                        <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 border border-border bg-card px-3 text-xs font-medium hover:bg-muted">
                          <Upload className="size-3.5" aria-hidden="true" />
                          <span>Upload PNG/JPG/WebP</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/gif"
                            className="sr-only"
                            onChange={handleFileUpload}
                          />
                        </label>
                      </div>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-4">
                      <Input
                        placeholder="Asset name"
                        value={mediaUrlName}
                        onChange={(e) => setMediaUrlName(e.target.value)}
                      />
                      <Input
                        className="sm:col-span-2"
                        placeholder="https://cdn.example.com/image.png"
                        value={mediaUrlInput}
                        onChange={(e) => setMediaUrlInput(e.target.value)}
                      />
                      <div className="flex gap-1.5">
                        <Select
                          value={mediaKind}
                          onValueChange={(v) => setMediaKind(v as GuildMediaAssetKind)}
                        >
                          <SelectTrigger className="h-9">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="thumbnail">Thumbnail</SelectItem>
                            <SelectItem value="logo">Logo</SelectItem>
                            <SelectItem value="banner">Banner</SelectItem>
                            <SelectItem value="attachment">Attachment</SelectItem>
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          size="sm"
                          disabled={!mediaUrlName.trim() || !mediaUrlInput.trim() || mutating}
                          onClick={async () => {
                            await onUploadMedia({
                              name: mediaUrlName.trim(),
                              kind: mediaKind,
                              sourceType: 'external_url',
                              externalUrl: mediaUrlInput.trim(),
                            });
                            setMediaUrlName('');
                            setMediaUrlInput('');
                          }}
                        >
                          Add
                        </Button>
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      {workspace.mediaAssets.map((asset) => (
                        <div
                          key={asset.id}
                          className="flex items-center justify-between gap-3 rounded-md border border-border bg-card p-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <img
                              src={asset.previewUrl}
                              alt={asset.name}
                              className="size-11 shrink-0 rounded border border-border object-cover"
                              referrerPolicy="no-referrer"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium">{asset.name}</p>
                              <p className="text-xs text-muted-foreground">
                                {asset.kind.replace('_', ' ')} · {asset.sourceType.replace('_', ' ')}
                              </p>
                            </div>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Delete media ${asset.name}`}
                            onClick={() => void onDeleteMedia(asset.id)}
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  </TabsContent>

                  {activeTemplate && <TabsContent value="revisions" className="mt-4 space-y-3">
                    {loadedRevisionVersion !== null && (
                      <p role="status" className="text-sm text-muted-foreground">
                        Revision v{loadedRevisionVersion} loaded into the editor. Nothing was saved or published.
                      </p>
                    )}
                    {activeTemplate.revisions.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        No published revisions yet. Publish revision #1 below before scheduling or automating alerts.
                      </p>
                    ) : (
                      activeTemplate.revisions.map((rev) => (
                        <div
                          key={rev.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card p-3"
                        >
                          <div>
                            <p className="text-sm font-medium tabular-nums">
                              Revision v{rev.version}{' '}
                              <span className="font-normal text-muted-foreground">
                                · {rev.messageMode === 'components_v2' ? 'Components V2' : 'Classic'}
                              </span>
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {rev.changeNote || 'No change note'} · {formatLocalTime(rev.createdAt)}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <Button type="button" variant="outline" size="sm"
                              aria-label={`Preview revision v${rev.version}`}
                              onClick={(event) => {
                                revisionPreviewTrigger.current = event.currentTarget;
                                setRevisionPreviewWidth(previewWidth);
                                setPreviewRevisionId(rev.id);
                              }}>
                              Preview
                            </Button>
                            <Button type="button" variant="outline" size="sm" onClick={(event) => requestRevisionDraft(rev, event.currentTarget)}>
                              Load into editor
                            </Button>
                            <Button type="button" variant="outline" size="sm" disabled={mutating}
                              aria-label={`Copy revision v${rev.version} as new draft`} onClick={(event) => openRevisionCopy(rev, event.currentTarget)}>
                              Copy as new draft
                            </Button>
                          </div>
                        </div>
                      ))
                    )}
                  </TabsContent>}
                </Tabs>

                <Separator />

                {activeTemplate ? <>
                <p role="status" className="text-xs text-muted-foreground">
                  {hasLocalEdits ? 'Unsaved changes. Switching templates keeps this draft while Studio stays open and the saved version stays the same.' : 'No unsaved changes.'}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Input
                    className="max-w-xs"
                    placeholder="Revision change note (optional)"
                    value={changeNote}
                    onChange={(e) => setChangeNote(e.target.value)}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={mutating}
                      onClick={() => void handleSaveDraft()}
                    >
                      Save draft
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={mutating || !previewValidation.valid}
                      onClick={() => void handlePublishRev()}
                    >
                      Publish revision v{activeTemplate.publishedVersion + 1}
                    </Button>
                  </div>
                </div>
                </> : <div className="flex flex-wrap items-center justify-between gap-2">
                  {hasLocalEdits && <section aria-label="Unsaved drafts" className="text-xs text-muted-foreground">Draft kept in this open Studio.</section>}
                  <Button type="button" variant="outline" size="sm" disabled={mutating || !previewValidation.valid}
                    onClick={event => openEditorCopy(event.currentTarget)}>Save as template</Button>
                </div>}
              </CardContent>
            </Card>
          </div>}

          {showDestination && <div className={scheduling ? 'min-w-0 xl:col-start-8 xl:col-span-5 xl:row-start-1' : 'min-w-0 space-y-6 xl:col-span-5'}>
            {(composing || editingTemplate) && <Card>
              <CardContent className="pt-6">
                <EmbedPreview
                  messageMode={messageMode}
                  validation={previewValidation}
                  senderName={effectiveSenderName}
                  senderAvatarUrl={effectiveSenderAvatar}
                  mediaAssets={workspace.mediaAssets}
                  previewWidth={previewWidth}
                  onPreviewWidthChange={onPreviewWidthChange}
                />
              </CardContent>
            </Card>}

            <Card>
              <CardHeader>
                <CardTitle className="text-[18px] font-semibold">
                  {scheduling ? 'Destination' : composing ? 'Send to Discord' : 'Publish to Discord'}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <DiscordChannelPicker label="Channel" id="pub-channel-select" value={selectedChannelId} onChange={setSelectedChannelId}
                  choices={primaryChannels.map(ch => ({ ...ch, detail: senderMode === 'bot' && !ch.botCanSend ? 'bot cannot send' : undefined }))}
                  unavailableLabel="Previously selected channel (unavailable)" />

                {threads.length > 0 ? (
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor="pub-thread-select">Optional active thread</Label>
                    <Select value={selectedThreadId} onValueChange={setSelectedThreadId}>
                      <SelectTrigger className="max-w-full" id="pub-thread-select">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Post directly to channel</SelectItem>
                        {threads.map((th) => (
                          <SelectItem key={th.id} value={th.id}>
                            Thread: {th.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}

                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="pub-sender-mode">Sender identity</Label>
                  <Select
                    value={senderMode}
                    onValueChange={(v) => setSenderMode(v as PublishSenderMode)}
                  >
                    <SelectTrigger className="max-w-full" id="pub-sender-mode">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="bot">Send as Intendant (bot)</SelectItem>
                      <SelectItem value="managed_webhook">Use / create managed webhook</SelectItem>
                      <SelectItem value="existing_webhook">Use verified existing webhook</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {senderMode !== 'bot' ? (
                  <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Label htmlFor="pub-webhook-select">Verified webhook</Label>
                      <div className="flex gap-1.5">
                        {senderMode === 'managed_webhook' ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setManagedHookOpen(true)}
                          >
                            <WebhookIcon className="size-3.5" aria-hidden="true" />
                            <span>Create managed</span>
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setExistingHookOpen(true)}
                          >
                            <WebhookIcon className="size-3.5" aria-hidden="true" />
                            <span>Verify webhook</span>
                          </Button>
                        )}
                      </div>
                    </div>
                    <Select value={selectedWebhookId} onValueChange={setSelectedWebhookId}>
                      <SelectTrigger className="max-w-full" id="pub-webhook-select">
                        <SelectValue placeholder="Choose webhook" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">None selected</SelectItem>
                        {workspace.webhooks.map((wh) => (
                          <SelectItem key={wh.id} value={wh.id}>
                            {wh.name} (#{wh.channelName})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <div className="space-y-1">
                      <Label htmlFor="pub-sender-profile">Saved sender profile</Label>
                      <Select
                        value={selectedSenderProfileId}
                        onValueChange={setSelectedSenderProfileId}
                      >
                        <SelectTrigger className="max-w-full" id="pub-sender-profile">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Webhook default</SelectItem>
                          {workspace.senderProfiles.map((sp) => (
                            <SelectItem key={sp.id} value={sp.id}>
                              {sp.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        placeholder="One-off sender name override"
                        value={senderNameOverride}
                        onChange={(e) => setSenderNameOverride(e.target.value)}
                      />
                      <Input
                        placeholder="One-off avatar HTTPS URL"
                        value={senderAvatarOverride}
                        onChange={(e) => setSenderAvatarOverride(e.target.value)}
                      />
                    </div>
                  </div>
                ) : null}

                {editingTemplate && activeTemplate && <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="pub-revision-select">Revision to send</Label>
                  <Select value={selectedRevisionId} onValueChange={setSelectedRevisionId}>
                    <SelectTrigger className="max-w-full" id="pub-revision-select">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="draft">
                        Latest published ({activeTemplate.publishedVersion > 0 ? `v${activeTemplate.publishedVersion}` : 'Publish first'})
                      </SelectItem>
                      {activeTemplate.revisions.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          Revision v{r.version} ({r.messageMode})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>}

                {workspace.roles.length > 0 ? (
                  <div className="min-w-0 space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground">
                      Allowed role pings (@everyone and @here are blocked)
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {workspace.roles.map((role) => {
                        const checked = allowedRoleIds.includes(role.id);
                        return (
                          <label
                            key={role.id}
                            className="inline-flex items-center gap-1.5 rounded border border-border px-2 py-1 text-xs cursor-pointer"
                          >
                            <Checkbox
                              checked={checked}
                              onCheckedChange={(c) =>
                                setAllowedRoleIds((prev) =>
                                  c === true
                                    ? [...prev, role.id]
                                    : prev.filter((id) => id !== role.id),
                                )
                              }
                            />
                            <span>@{role.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {(!composing || (selectedChannelId && destinationIssues.length > 0)) && !scheduling && <section aria-label="Destination preflight" className="space-y-1.5 rounded-md border border-border px-3 py-2">
                  <p role="status" className="text-sm font-medium">{destinationStatus}</p>
                  {destinationIssues.length > 0 && (
                    <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                      {destinationIssues.map(issue => <li key={issue}>{issue}</li>)}
                    </ul>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {isFixture ? 'Fixture data only. No Discord message will be sent.' : 'Based on the last loaded channel and webhook details. Discord is checked again if you send.'}
                  </p>
                </section>}

                {!scheduling && <>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={mutating || sendingTest || sendingLive || !currentLiveReview}
                    onClick={() => { if (currentLiveReview) void sendReviewed(currentLiveReview, true); }}
                  >
                    <Send className="size-3.5" aria-hidden="true" />
                    <span>{sendingTest ? 'Checking test…' : recheckingTest ? 'Resume test send' : 'Send test'}</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    ref={liveReviewButton}
                    disabled={mutating || sendingTest || sendingLive || !currentLiveReview}
                    onClick={() => setLiveReview(currentLiveReview)}
                  >
                    <Send className="size-3.5" aria-hidden="true" />
                    <span>{recheckingLive ? 'Resume send' : composing ? 'Review and send' : 'Publish to Discord'}</span>
                  </Button>
                </div>
                {sendSuccess && <div className="flex flex-wrap items-center gap-2">
                  <p role="status" className="text-sm">{sendSuccess.message}</p>
                  <Button type="button" variant="ghost" size="sm" onClick={() => onSectionChange(sendSuccess.next)}>
                    {sendSuccess.next === 'templates' ? 'View templates' : 'View sent'}
                  </Button>
                </div>}
                {sendFeedback && (
                  <Alert variant="destructive" role="alert" aria-label="Discord send result" className="min-w-0 break-words">
                    <AlertTitle>{sendDiagnostic.heading}</AlertTitle>
                    <AlertDescription className="space-y-1">
                      <p>{sendFeedback.isTest ? 'Test send' : 'Live publish'} · {sendFeedback.target}{sendFeedback.version !== null ? ` · Revision v${sendFeedback.version}` : ''}</p>
                      <p>{sendDiagnostic.next}</p>
                      {sendFeedback.error && <p>{sendFeedback.error}</p>}
                      {sendFeedback.code && <p className="font-mono text-xs">Code: {sendFeedback.code}</p>}
                    </AlertDescription>
                  </Alert>
                )}
                {!composing && !publishedSelection ? <p className="text-xs text-muted-foreground">Publish a revision before sending.</p> : null}
                {sendValidation && !sendValidation.valid && (!composing || Boolean(draftPayload.content.trim() || draftPayload.embeds.length || draftPayload.componentsV2.length)) ? <p role="alert" className="break-words text-xs text-destructive">{sendValidation.errors[0]?.message}</p> : null}
                </>}
              </CardContent>
            </Card>
          </div>}

          {scheduling && <div className="min-w-0 xl:col-span-7 xl:row-start-1"><Card role="region" aria-label="Schedule publication">
              <CardHeader>
                <CardTitle className="text-[17px] font-semibold">
                  {focusedSchedule ? 'Scheduled publication' : 'Schedule publication'}
                </CardTitle>
                {!scheduleDeliveryActive ? <CardDescription>Scheduled delivery is off. Saved schedules won’t send. Use Templates to send a message now.</CardDescription>
                  : isFixture ? <CardDescription>Fixture schedules are simulated. Nothing is sent to Discord.</CardDescription>
                    : activeTemplate && <CardDescription>Choose a published revision to pin to the schedule. This does not use unsaved edits or the separate Revision to send choice.</CardDescription>}
              </CardHeader>
              <CardContent className="space-y-3">
                {!focusedSchedule && scheduleDeliveryActive && activeTemplate && <>
                <div className="space-y-1.5">
                  <Label htmlFor="schedule-revision-select">Scheduled revision</Label>
                  <Select value={scheduleRevisionChoice} onValueChange={onScheduleRevisionChange} disabled={!availableScheduleRevisions.length || mutating}>
                    <SelectTrigger id="schedule-revision-select" aria-describedby="schedule-revision-note" className="max-w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="latest" disabled={!latestScheduleRevision}>
                        {latestScheduleRevision ? `Latest published (v${latestScheduleRevision.version})` : 'Latest published revision not loaded'}
                      </SelectItem>
                      {scheduleRevisionMissing && <SelectItem value={scheduleRevisionChoice} disabled>Previously selected revision not loaded</SelectItem>}
                      {availableScheduleRevisions.map(revision => <SelectItem key={revision.id} value={revision.id}>
                        Revision v{revision.version} ({revision.messageMode === 'classic' ? 'Classic' : 'Components V2'})
                      </SelectItem>)}
                    </SelectContent>
                  </Select>
                  <p id="schedule-revision-note" role="status" className="text-xs text-muted-foreground">
                    {scheduledRevision ? `This schedule will keep revision v${scheduledRevision.version} even after later revisions are published.`
                      : scheduleRevisionMissing ? 'The selected revision is not loaded. Choose another published revision or refresh Studio.'
                      : availableScheduleRevisions.length ? 'Latest published revision is not loaded. Choose a loaded revision or refresh Studio.'
                      : 'No published revision is loaded. Publish a revision or refresh Studio before scheduling.'}
                  </p>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <Select
                    value={schedRecurrence}
                    onValueChange={(v) =>
                      setSchedRecurrence(v as 'once' | 'daily' | 'weekly')
                    }
                  >
                    <SelectTrigger aria-label="Schedule recurrence">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="once">Run once</SelectItem>
                      <SelectItem value="daily">Daily</SelectItem>
                      <SelectItem value="weekly">Weekly</SelectItem>
                    </SelectContent>
                  </Select>
                  <div className="min-w-0 space-y-1">
                    <Label htmlFor="schedule-date">Run date</Label>
                    <Input id="schedule-date" ref={scheduleDateField} type="date" value={scheduleDate} aria-invalid={Boolean(scheduleTimeIssue)} aria-describedby="schedule-time-note"
                      onChange={(event) => { setScheduleDate(event.target.value); setScheduleOffsetChoice(''); setScheduleSubmitIssue(''); }} />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <Label htmlFor="schedule-clock">Run time</Label>
                    <Input id="schedule-clock" type="time" value={scheduleClock} aria-invalid={Boolean(scheduleTimeIssue)} aria-describedby="schedule-time-note"
                      onChange={(event) => { setScheduleClock(event.target.value); setScheduleOffsetChoice(''); setScheduleSubmitIssue(''); }} />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">Date and time use your browser timezone: {scheduleTimeZone}.</p>
                {localSchedule.kind === 'ambiguous' && <div className="max-w-xs space-y-1">
                  <Label htmlFor="schedule-offset">Clock change: UTC offset</Label>
                  <Select value={scheduleOffsetChoice} onValueChange={(choice) => { setScheduleOffsetChoice(choice); setScheduleSubmitIssue(''); }}>
                    <SelectTrigger id="schedule-offset" aria-describedby="schedule-time-note"><SelectValue placeholder="Choose an occurrence" /></SelectTrigger>
                    <SelectContent>
                      {availableTimes.map((time, index) => <SelectItem key={time.iso} value={time.iso}>
                        {index === 0 ? 'First occurrence' : index === 1 ? 'Second occurrence' : `Occurrence ${index + 1}`} ({time.offset})
                      </SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>}
                <p id="schedule-time-note" role="status" className={scheduleTimeIssue ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
                  {scheduleTimeIssue || (scheduleInstant?.ok ? `First run (UTC): ${scheduleInstant.iso}. Local offset: ${pickedTime?.offset}.`
                    : localSchedule.kind === 'ambiguous' ? 'This local time occurs twice. Choose which occurrence to use.'
                    : 'Choose a future date and time to schedule the first run.')}
                </p>
                <p className="text-xs text-muted-foreground">Daily and weekly repeats add 24 hours or 7 days; local time may shift when the clocks change.</p>
                {scheduleDestinationIssue && <p className="text-xs text-muted-foreground">{scheduleDestinationIssue}</p>}
                <Button ref={scheduleReviewButton} type="button" variant="outline" size="sm"
                  disabled={mutating || !currentScheduleReview || Boolean(scheduleSubmitIssue)} onClick={openScheduleReview}>
                  <CalendarTime className="size-3.5" aria-hidden="true" />
                  <span>Review schedule</span>
                </Button>
                </>}

                {focusedSchedule && <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={onClearScheduleFocus}>Show all schedules</Button>
                  {!scheduledJobs.length && <p role="status" className="text-sm">This schedule is not in the loaded list.</p>}
                </div>}
                {scheduledJobs.length > 0 ? (
                  <div className="space-y-2 pt-2">
                    {scheduledJobs.map((job) => {
                      const template = workspace.templates.find(item => item.id === job.templateId);
                      const revision = template?.revisions.find(item => item.id === job.revisionId);
                      const publication = workspace.publications.find(item => item.id === job.lastPublicationId && item.guildId === job.guildId);
                      const evidence = publication ? describePublication(publication, workspace.guild.id, isFixture) : null;
                      const loadedThread = threads.find(thread => thread.id === job.threadId && thread.parentId === job.channelId);
                      const threadLabel = loadedThread?.name.replace(job.channelName + ' / ', '') ?? 'Thread';
                      const destination = `#${job.channelName}${job.threadId ? ' / ' + threadLabel : ''}`;
                      const title = template?.name ?? 'Template not loaded';
                      const label = `${title} to ${destination}`;
                      const statusLabel = { scheduled: scheduleDeliveryActive ? 'Scheduled' : 'Inactive', paused:'Paused', completed:'Completed', failed:'Failed', cancelled:'Cancelled' }[job.status];
                      const statusTone: StatusTone = job.status === 'failed' ? 'danger' : 'unknown';
                      const canToggle = job.status === 'scheduled' || job.status === 'paused';
                      return (
                        <article key={job.id} aria-label={label} className="grid min-w-0 gap-2 rounded border border-border p-3 text-xs">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                              <p className="break-words text-sm font-medium">{title} to {destination}</p>
                              <p className="text-muted-foreground">{job.recurrence === 'once' ? 'Run once' : job.recurrence === 'daily' ? 'Daily' : 'Weekly'} · {revision ? `Pinned revision v${revision.version}` : 'Pinned revision not in loaded history'}</p>
                            </div>
                            <StatusBadge tone={statusTone} label={statusLabel} />
                          </div>
                          {canToggle && <p className="text-muted-foreground tabular-nums">
                            {job.status === 'paused' || !scheduleDeliveryActive ? 'Saved run time' : 'Next planned run'} (your local time): <time dateTime={job.nextRunAt}>{formatLocalTime(job.nextRunAt, isFixture)}</time>.
                            {' '}Timezone label: {job.timezone}.
                          </p>}
                          {job.lastRunAt ? <p className="text-muted-foreground tabular-nums">
                            Last run (your local time): <time dateTime={job.lastRunAt}>{formatLocalTime(job.lastRunAt, isFixture)}</time>.
                          </p> : <p className="text-muted-foreground">No run recorded.</p>}
                          {job.lastError && <p className="break-words text-[var(--status-danger-fg)]">Last run issue: {job.lastError}</p>}
                          {evidence ? <p className="flex flex-wrap gap-x-2 gap-y-1 text-muted-foreground">
                            <span>Last publication: {evidence.label}.</span>
                            {evidence.messageUrl && <a className="underline underline-offset-4" href={evidence.messageUrl} target="_blank" rel="noreferrer">View last Discord message</a>}
                            {evidence.reviewUrl && <a className="underline underline-offset-4" href={evidence.reviewUrl} target="_blank" rel="noreferrer">Check last Discord destination</a>}
                          </p> : (job.lastPublicationId || job.lastRunAt) && <p className="text-muted-foreground">No receipt for the last run in loaded publication history.</p>}
                          <div className="flex flex-wrap gap-1">
                            {canToggle && (job.status === 'scheduled' || scheduleDeliveryActive) && <Button type="button" variant="outline" size="sm" disabled={mutating} aria-label={`${job.status === 'paused' ? 'Resume' : 'Pause'} schedule for ${label}`}
                              onClick={() => void onToggleScheduledJob(job.id, job.status === 'paused' ? 'scheduled' : 'paused')}>
                              {job.status === 'paused' ? 'Resume' : 'Pause'}
                            </Button>}
                            <Button type="button" variant="ghost" size="sm" disabled={mutating} aria-label={`Remove schedule for ${label}`} onClick={() => void onDeleteScheduledJob(job.id)}>
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : !focusedSchedule && <p className="text-xs text-muted-foreground">No saved schedules.</p>}
              </CardContent>
            </Card></div>}

            {section === 'sent' && <Card role="region" aria-label="Publication history">
              <CardHeader>
                <CardTitle className="text-[17px] font-semibold">
                  Publication history
                </CardTitle>
                <CardDescription>{isFixture ? 'Fixture records only. These entries are not live Discord receipts.' : 'Recent test and live attempts from this server.'}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <StudioRecordLookup key={workspace.guild.id} guildId={workspace.guild.id} fixture={isFixture} loaded={workspace.publications} />
                {workspace.publications.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No publication attempts are loaded.
                  </p>
                ) : (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="studio-history-search">Search loaded records</Label>
                      <Input id="studio-history-search" type="search" maxLength={120}
                        placeholder="Channel, thread, template, message, or ID"
                        value={publicationHistory.search}
                        onChange={event => {
                          const search = event.target.value;
                          setPublicationHistory(prev => ({ ...prev, search, limit: PUBLICATION_BATCH_SIZE }));
                        }} />
                    </div>
                    <div role="group" aria-label="Filter publications by send type" className="flex flex-wrap gap-1.5">
                      {publicationKindFilters.map(({ value, label }) => <Button key={value} ref={value === 'all' ? allHistoryKinds : undefined}
                        type="button" size="sm" variant={publicationHistory.kind === value ? 'secondary' : 'outline'} aria-pressed={publicationHistory.kind === value}
                        onClick={() => setPublicationHistory(prev => ({ ...prev, kind: value, limit: PUBLICATION_BATCH_SIZE }))}>{label}</Button>)}
                    </div>
                    <div role="group" aria-label="Filter publications by outcome" className="flex flex-wrap gap-1.5">
                      {publicationOutcomeFilters.map(({ value, label }) => <Button key={value}
                        type="button" size="sm" variant={publicationHistory.outcome === value ? 'secondary' : 'outline'} aria-pressed={publicationHistory.outcome === value}
                        onClick={() => setPublicationHistory(prev => ({ ...prev, outcome: value, limit: PUBLICATION_BATCH_SIZE }))}>
                        {isFixture && value === 'receipt' ? 'With sample receipt' : label}
                      </Button>)}
                    </div>
                    <p ref={historyCount} role="status" tabIndex={-1} className="text-xs text-muted-foreground">
                      Showing {visiblePublications.length} of {matchingPublications.length} matches in {workspace.publications.length} loaded records.
                    </p>
                    {matchingPublications.length === 0 && <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm text-muted-foreground">No loaded publications match these filters.</p>
                      <Button type="button" size="sm" variant="outline" onClick={() => {
                        setPublicationHistory(defaultPublicationHistory);
                        allHistoryKinds.current?.focus();
                      }}>Clear filters</Button>
                    </div>}
                    {visiblePublications.map(({ pub, evidence }) => {
                    const compatibleRevision = workspace.templates.find((template) => template.id === pub.templateId)
                      ?.revisions.find((revision) => revision.messageMode === pub.messageMode);
                    return (
                    <div
                      key={pub.id}
                      className="space-y-2 rounded-md border border-border bg-card p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <StatusBadge tone={evidence.tone} label={evidence.label} />
                          <Badge variant="outline">{pub.isTest ? 'Test send' : 'Live publish'}</Badge>
                          <span className="min-w-0 break-words text-sm font-medium">
                            #{pub.channelName}{pub.threadId ? ` / ${pub.threadName || 'Thread'}` : ''}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {pub.revisionVersion === 0 ? 'One-time message' : `v${pub.revisionVersion}`} · {pub.senderNameSnapshot}
                          </span>
                        </div>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {formatLocalTime(pub.createdAt)}
                        </span>
                      </div>

                      <p className="text-xs text-muted-foreground">{pub.renderedSummary}</p>
                      {STUDIO_RECORD_ID.test(pub.id) && <details className="text-xs text-muted-foreground">
                        <summary className="cursor-pointer">Studio record ID</summary>
                        <code className="select-text break-all">{pub.id}</code>
                      </details>}

                      {pub.errorMessage ? (
                        <p className="text-xs text-[var(--status-danger-fg)]">
                          {pub.errorMessage}
                        </p>
                      ) : null}
                      {pub.actionableHint ? (
                        <p className="text-xs text-muted-foreground">
                          Hint: {pub.actionableHint}
                        </p>
                      ) : null}

                      {pub.errorCode && <p className="break-words font-mono text-xs text-muted-foreground">Code: {pub.errorCode}</p>}
                      {evidence.missingReceipt && <p className="text-xs text-muted-foreground">
                        Studio has no verifiable Discord message receipt for this record. A reconciled status alone does not confirm delivery.
                      </p>}
                      {pub.status === 'ambiguous' && <p className="text-xs text-muted-foreground">
                        Check the Discord destination before sending again. Only record it as reconciled if you found the message; this does not verify or resend it.
                      </p>}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {evidence.messageUrl ? (
                          <a
                            href={evidence.messageUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-foreground underline underline-offset-4"
                          >
                            <span>View message</span>
                            <ExternalLink className="size-3" aria-hidden="true" />
                          </a>
                        ) : null}
                        {evidence.reviewUrl && <a href={evidence.reviewUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-foreground underline underline-offset-4">
                          <span>Check Discord destination</span>
                          <ExternalLink className="size-3" aria-hidden="true" />
                        </a>}
                        {evidence.hasReceipt ? (
                          <>
                            {pub.revisionVersion !== 0 && <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={mutating || !compatibleRevision}
                              title={compatibleRevision ? undefined : "Publish a matching message format or send a new message."}
                              onClick={async () => {
                                if (!compatibleRevision) return;
                                const res = await onEditPublication(pub.id, compatibleRevision.id);
                                if (!res.ok && res.error) setLocalError(res.error);
                              }}
                            >
                              <EditIcon className="size-3.5" aria-hidden="true" />
                              <span>Edit in place</span>
                            </Button>}
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={mutating}
                              onClick={() => setConfirmDeletePubId(pub.id)}
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                              <span>Delete</span>
                            </Button>
                          </>
                        ) : null}
                        {pub.status === 'ambiguous' ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={mutating}
                            onClick={() => void onReconcilePublication(pub.id)}
                          >
                            Record as reconciled
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    );
                    })}
                    {morePublications > 0 && <Button type="button" size="sm" variant="outline" onClick={() => {
                      if (matchingPublications.length - visiblePublications.length <= PUBLICATION_BATCH_SIZE) historyCount.current?.focus();
                      setPublicationHistory(prev => ({ ...prev, limit: prev.limit + PUBLICATION_BATCH_SIZE }));
                    }}>Show {morePublications} more loaded records</Button>}
                  </>
                )}
              </CardContent>
            </Card>}
        </div>
      )}

      <Dialog open={Boolean(previewRevision && revisionPreviewValidation)} onOpenChange={(open) => { if (!open) setPreviewRevisionId(null); }}>
        {previewRevision && revisionPreviewValidation && (
          <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl"
            onCloseAutoFocus={(event) => {
              if (revisionPreviewTrigger.current?.isConnected) {
                event.preventDefault();
                revisionPreviewTrigger.current.focus();
              }
              setPreviewRevisionId(null);
            }}>
            <DialogHeader className="pr-8">
              <DialogTitle>Revision v{previewRevision.version} preview</DialogTitle>
              <DialogDescription>Uses this revision’s saved sample values and a sample bot sender.</DialogDescription>
            </DialogHeader>
            <EmbedPreview
              messageMode={previewRevision.messageMode}
              validation={revisionPreviewValidation}
              senderName="Intendant"
              mediaAssets={workspace.mediaAssets}
              previewWidth={revisionPreviewWidth}
              onPreviewWidthChange={setRevisionPreviewWidth}
            />
          </DialogContent>
        )}
      </Dialog>

      <Dialog open={draftCopySource !== null} onOpenChange={(open) => { if (!open && !copyingDraft) setDraftCopySource(null); }}>
        <DialogContent onCloseAutoFocus={(event) => {
          event.preventDefault();
          draftCopyTrigger.current?.focus();
        }}>
          <DialogHeader>
            <DialogTitle>{composing ? 'Save as template' : draftCopySource?.version == null ? 'Copy editor draft as new draft' : `Copy revision v${draftCopySource.version} as new draft`}</DialogTitle>
            <DialogDescription>{composing ? 'Saves a reusable, unpublished draft. No message is sent.' : draftCopySource?.version == null
              ? 'Creates a separate unpublished template from what is in the editor now, including unsaved edits. It does not change the source or copy destinations, senders, role mention settings, schedules, or publication history.'
              : 'Creates a separate unpublished template from this revision. It leaves the original and your edits unchanged, and does not copy schedules, publish a revision, or send a Discord message.'}</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" aria-busy={copyingDraft} onSubmit={(event) => { event.preventDefault(); void saveDraftCopy(); }}>
            <div className="space-y-1">
              <Label htmlFor="revision-copy-name">New draft name</Label>
              <Input id="revision-copy-name" value={draftCopyName} required maxLength={80} disabled={copyingDraft}
                onChange={(event) => setDraftCopyName(event.target.value)} />
            </div>
            {draftCopyError && <p role="alert" className="text-sm text-destructive">{draftCopyError}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={copyingDraft} onClick={() => setDraftCopySource(null)}>Cancel</Button>
              <Button type="submit" disabled={copyingDraft || mutating || !draftCopyName.trim()}>{copyingDraft ? 'Creating draft…' : 'Create draft copy'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* New template dialog */}
      <Dialog open={newTplOpen} onOpenChange={setNewTplOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New message template</DialogTitle>
            <DialogDescription>
              Start from a working starter layout or a blank Classic / Components V2 draft.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="new-tpl-name">Template name</Label>
              <Input
                id="new-tpl-name"
                placeholder="Patch Notes Dispatch"
                value={newTplName}
                onChange={(e) => setNewTplName(e.target.value)}
              />
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="new-tpl-starter">Starter layout</Label>
              <Select
                value={newTplStarter}
                onValueChange={(v) =>
                  setNewTplStarter(
                    v as
                      | 'blank_classic'
                      | 'blank_v2'
                      | 'starter_announcement'
                      | 'starter_creator',
                  )
                }
              >
                <SelectTrigger className="max-w-full" id="new-tpl-starter">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="starter_announcement">Server Announcement starter</SelectItem>
                  <SelectItem value="starter_creator">Creator Activity Alert starter</SelectItem>
                  <SelectItem value="blank_classic">Blank Classic Embed</SelectItem>
                  <SelectItem value="blank_v2">Blank Components V2</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewTplOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!newTplName.trim() || mutating}
              onClick={() => void handleCreateTemplateSubmit()}
            >
              Create template
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Import JSON dialog */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Import portable template JSON</DialogTitle>
            <DialogDescription>
              Credentials, webhook tokens, and server attachment IDs are stripped or rejected during import.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Textarea
              rows={8}
              placeholder='{"schemaVersion":1,"name":"My Template","messageMode":"classic","payload":...}'
              value={importJsonText}
              onChange={(e) => setImportJsonText(e.target.value)}
            />
            {importError ? (
              <p className="text-xs text-destructive">{importError}</p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setImportOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!importJsonText.trim() || mutating}
              onClick={() => void handleImportSubmit()}
            >
              Import template
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Export JSON dialog */}
      <Dialog open={exportOpen} onOpenChange={setExportOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Portable template JSON export</DialogTitle>
            <DialogDescription>
              Webhook secrets, guild IDs, and internal media bindings are omitted from portable exports.
            </DialogDescription>
          </DialogHeader>
          <Textarea readOnly rows={10} className="font-mono text-xs" value={exportedJson} />
          <DialogFooter>
            <a
              href={`data:application/json;charset=utf-8,${encodeURIComponent(exportedJson)}`}
              download={`${(activeTemplate?.name ?? 'template').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`}
              className="inline-flex h-9 items-center gap-1.5 border border-border bg-primary px-4 text-sm font-medium text-primary-foreground"
            >
              <Download className="size-3.5" aria-hidden="true" />
              <span>Download JSON</span>
            </a>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create managed webhook dialog */}
      <Dialog open={managedHookOpen} onOpenChange={setManagedHookOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Intendant-managed webhook</DialogTitle>
            <DialogDescription>
              Intendant creates this webhook directly via Discord REST and stores its credential encrypted on the Worker.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <DiscordChannelPicker id="mhook-channel" label="Target channel" value={managedHookChannelId}
              choices={primaryChannels.map(channel => ({ ...channel, detail: channel.botCanManageWebhooks ? undefined : 'cannot manage webhooks' }))}
              onChange={setManagedHookChannelId} />
            <div className="space-y-1">
              <Label htmlFor="mhook-name">Webhook name</Label>
              <Input
                id="mhook-name"
                value={managedHookName}
                onChange={(e) => setManagedHookName(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setManagedHookOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!managedHookChannelId || !managedHookName.trim() || mutating}
              onClick={async () => {
                await onCreateManagedWebhook({
                  channelId: managedHookChannelId,
                  name: managedHookName.trim(),
                });
                setManagedHookOpen(false);
              }}
            >
              Create webhook
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Verify existing webhook dialog */}
      <Dialog open={existingHookOpen} onOpenChange={setExistingHookOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Verify existing Discord webhook</DialogTitle>
            <DialogDescription>
              The Worker verifies that the webhook belongs to {workspace.guild.name} and a channel you can view before encrypting its token.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="ehook-url">Discord webhook URL</Label>
              <Input
                id="ehook-url"
                type="password"
                placeholder="https://discord.com/api/webhooks/..."
                value={existingHookUrl}
                onChange={(e) => setExistingHookUrl(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ehook-label">Display label</Label>
              <Input
                id="ehook-label"
                placeholder="Optional label"
                value={existingHookLabel}
                onChange={(e) => setExistingHookLabel(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setExistingHookOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!existingHookUrl.trim() || mutating}
              onClick={async () => {
                await onVerifyExistingWebhook({
                  webhookUrl: existingHookUrl.trim(),
                  label: existingHookLabel.trim() || undefined,
                });
                setExistingHookUrl('');
                setExistingHookLabel('');
                setExistingHookOpen(false);
              }}
            >
              Verify &amp; save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <BrandedCardModal
        open={brandedModalOpen}
        onOpenChange={setBrandedModalOpen}
        guildName={workspace.guild.name}
        mediaAssets={workspace.mediaAssets}
        saving={mutating}
        onSaveCard={async (card) => {
          await onUploadMedia({
            name: card.name,
            kind: 'branded_card',
            sourceType: 'generated_card',
            dataUri: card.dataUri,
            cardConfig: card.cardConfig,
          });
        }}
      />

      <AlertDialog open={pendingDraftRevision !== null} onOpenChange={(open) => { if (!open) setPendingDraftRevision(null); }}>
        <AlertDialogContent onCloseAutoFocus={(event) => {
          event.preventDefault();
          revisionLoadTrigger.current?.focus();
        }}>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace unsaved message edits?</AlertDialogTitle>
            <AlertDialogDescription>
              Loading revision v{pendingDraftRevision?.version} replaces the editor’s message, format, and sample variables.
              It does not save the draft or post to Discord.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (pendingDraftRevision) loadRevisionDraft(pendingDraftRevision); }}>
              Replace with revision
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={scheduleReview !== null} onOpenChange={(open) => { if (!open && !scheduleRequest.current) setScheduleReview(null); }}>
        <AlertDialogContent className="max-h-[90dvh] overflow-y-auto" onEscapeKeyDown={(event) => { if (scheduleRequest.current) event.preventDefault(); }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (scheduleReviewButton.current && !scheduleReviewButton.current.disabled) scheduleReviewButton.current.focus();
            else scheduleDateField.current?.focus();
          }}>
          <AlertDialogHeader>
            <AlertDialogTitle>Review schedule</AlertDialogTitle>
            <AlertDialogDescription>Confirming saves a scheduled Discord send. It does not send a message now.</AlertDialogDescription>
          </AlertDialogHeader>
          {scheduleReview && <>
            <dl className="grid min-w-0 gap-2 text-sm">
              <div><dt className="text-xs text-muted-foreground">Destination</dt><dd className="break-words">{scheduleReview.destination}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Sender</dt><dd className="break-words">{scheduleReview.sender}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Allowed role mentions</dt><dd className="break-words">
                {scheduleReview.roleMentions.length ? scheduleReview.roleMentions.join(', ') + ' (allowed, not guaranteed to ping).' : 'No role mentions allowed.'}
              </dd></div>
              <div><dt className="text-xs text-muted-foreground">Pinned revision</dt><dd className="break-words">{scheduleReview.template} · v{scheduleReview.revision}</dd></div>
              <div><dt className="text-xs text-muted-foreground">First run (local)</dt><dd>{scheduleReview.localStart}</dd></div>
              <div><dt className="text-xs text-muted-foreground">First run (UTC)</dt><dd><time dateTime={scheduleReview.input.nextRunAt}>{scheduleReview.input.nextRunAt}</time></dd></div>
              <div><dt className="text-xs text-muted-foreground">Recurrence</dt><dd>{scheduleReview.input.recurrence === 'once' ? 'Run once' : scheduleReview.input.recurrence === 'daily' ? 'Daily (every 24 hours)' : 'Weekly (every 7 days)'}</dd></div>
            </dl>
            {creatingSchedule ? <p ref={schedulePendingNotice} role="status" tabIndex={-1} className="text-sm text-muted-foreground">Saving schedule…</p>
              : (scheduleReviewError || scheduleReviewExpired || scheduleReviewChanged) && <p role="alert" className="text-sm text-destructive">
                {scheduleReviewError || (scheduleReviewExpired ? 'The first run time has passed. Go back and choose a future time.'
                  : 'The schedule details changed. Go back and review the current values.')}
              </p>}
          </>}
          <AlertDialogFooter>
            <AlertDialogCancel ref={scheduleBackButton} disabled={creatingSchedule}>Back to schedule</AlertDialogCancel>
            <Button type="button" disabled={creatingSchedule || mutating || scheduleReviewExpired || scheduleReviewChanged || Boolean(scheduleReviewError)}
              onClick={() => void confirmSchedule()}>Confirm schedule</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={liveReview !== null} onOpenChange={open => {
        if (!open && !liveSendRequest.current) setLiveReview(null);
      }}>
        <AlertDialogContent className="max-h-[90dvh] overflow-y-auto" onEscapeKeyDown={event => {
          if (liveSendRequest.current) event.preventDefault();
        }} onCloseAutoFocus={event => {
          const trigger = liveReviewButton.current;
          event.preventDefault();
          if (trigger?.isConnected && !trigger.disabled) trigger.focus();
          else document.getElementById('main-content')?.focus();
        }}>
          <AlertDialogHeader>
            <AlertDialogTitle>{recheckingLive ? 'Resume previous send?' : 'Publish message to Discord?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {recheckingLive ? 'Reuses the previous attempt. If it was never accepted, this can send the message to Discord. Check the channel first.' :
                composing ? 'Send this message without creating a template.' : 'This sends the selected published revision, not unsaved editor changes.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {liveReview && <>
            <dl className="grid min-w-0 gap-2 text-sm">
              <div><dt className="text-xs text-muted-foreground">Destination</dt><dd className="break-words">{liveReview.destination}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Sender</dt><dd className="break-words">{liveReview.sender}</dd></div>
              {liveReview.version !== null && <div><dt className="text-xs text-muted-foreground">Published revision</dt><dd className="break-words">{liveReview.template} / v{liveReview.version}</dd></div>}
              <div><dt className="text-xs text-muted-foreground">Allowed role mentions</dt><dd className="break-words">
                {liveReview.allowedMentions.length ? liveReview.allowedMentions.join(', ') + ' (allowed, not guaranteed to ping).' : 'No role mentions allowed.'}
              </dd></div>
            </dl>
            {sendingLive ? <p ref={livePendingNotice} role="status" tabIndex={-1} className="text-sm text-muted-foreground">Sending to Discord.</p>
              : liveReviewChanged && <p role="alert" className="text-sm text-destructive">
                {composing ? 'Send details changed. Close this review and check the current message and destination.' : 'Send details changed. Close this review and check the current destination and revision.'}
              </p>}
          </>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={sendingLive}>Cancel</AlertDialogCancel>
            <Button type="button" disabled={sendingLive || mutating || liveReviewChanged} onClick={() => void confirmLiveSend()}>
              {recheckingLive ? 'Resume' : composing ? 'Send now' : 'Publish now'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={Boolean(confirmDeletePubId)}
        onOpenChange={(open) => {
          if (!open) setConfirmDeletePubId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete message from Discord?</AlertDialogTitle>
            <AlertDialogDescription>
              Removes the published message from the Discord channel and marks this publication record deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const targetId = confirmDeletePubId;
                setConfirmDeletePubId(null);
                if (targetId) void onDeletePublication(targetId);
              }}
            >
              Delete message
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
