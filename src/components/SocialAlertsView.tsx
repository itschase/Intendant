import { socialPlatformColor } from '../../shared/social-platform-colors';
import { DiscordChannelPicker } from './DiscordChannelPicker';
import type { YouTubeUploadList, YouTubeUploadSendInput, YouTubeUploadSendResult } from '../../shared/types';
import { alertProviderForProfile, clearCreatorSourceDraft, readCreatorSourceDraft } from '@/lib/creator-sources';
import { buildDashboardPath } from '@/lib/routing';
import { AdapterError } from '@/lib/data-adapter';
import { useEffect, useRef, useState } from 'react';
import {
  IconAlertTriangle as AlertTriangle,
  IconBroadcast as BroadcastIcon,
  IconDots as MoreIcon,
  IconExternalLink as ExternalLink,
  IconPlayerPause as PauseIcon,
  IconPlayerPlay as PlayIcon,
  IconPlus as Plus,
  IconRefresh as RefreshCw,
  IconSend as Send,
  IconTrash as Trash2,
} from '@tabler/icons-react';
import { readSocialAlertMessage, socialMessagePreset } from '../../shared/social-alert-message';
import { SocialAlertComposer } from '@/components/SocialAlertComposer';
import type {
  GuildWebhookRecord,
  PublishSenderMode,
  SocialAlertMessage,
  SocialDeliveryMessageDetails,
  SocialDeliveryRefreshResult,
  SocialDeliveryPage,
  SocialDeliveryRemoveResult,
  SocialAlertRuleRecord,
  SocialProviderId,
  SocialWorkspaceResponse,
} from '../../shared/types';
import { StatusBadge } from '@/components/StatusBadge';
import { SocialDeliveryHistory } from '@/components/SocialDeliveryHistory';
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
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { formatLocalTime } from '@/lib/audit-format';

type YouTubeSenderName = NonNullable<SocialAlertRuleRecord['youtubeSenderName']>;

interface SocialAlertsViewProps {
  onBrowseSources?: () => void;
  workspace: SocialWorkspaceResponse | null;
  loading: boolean;
  error: string | null;
  actionError?: string | null;
  providerFilter?: SocialProviderId;
  selectedRuleId: string | null;
  isFixture: boolean;
  mutating: boolean;
  onProviderFilterChange: (provider: SocialProviderId | undefined) => void;
  onSelectRule: (ruleId: string | null) => void;
  onRefresh: () => void;
  onCreateRule: (input: {
    provider: SocialProviderId;
    sourceInput: string;
    name?: string;
    eventTypes?: string[];
    channelId: string;
    channelName?: string;
    threadId?: string | null;
    message: SocialAlertMessage;
    senderMode: PublishSenderMode;
    webhookId?: string | null;
    senderProfileId?: string | null;
    youtubeSenderName?: YouTubeSenderName;
    allowRoleMentions?: string[];
    authorFilter?: string | null;
    keywordFilters?: string[];
    cooldownSeconds?: number;
    offlineEditEnabled?: boolean;
  }) => Promise<SocialAlertRuleRecord | null>;
  onUpdateRule: (
    ruleId: string,
    patch: Partial<{
      name: string;
      enabled: boolean;
      message: SocialAlertMessage;
      channelId: string;
      channelName: string;
      allowRoleMentions: string[];
      senderMode: PublishSenderMode;
      webhookId: string | null;
      youtubeSenderName: YouTubeSenderName;
    }>,
  ) => Promise<void>;
  onCreateManagedSender?: (channelId: string) => Promise<GuildWebhookRecord>;
  onDeleteRule: (ruleId: string) => Promise<void>;
  onTestRule: (ruleId: string) => Promise<void>;
  onLoadUploads?: (ruleId: string) => Promise<YouTubeUploadList>;
  onLoadDeliveryMessage?: (deliveryId: string) => Promise<SocialDeliveryMessageDetails>;
  onRefreshDeliveryMessage?: (deliveryId: string) => Promise<SocialDeliveryRefreshResult>;
  onSaveDeliveryMessage?: (deliveryId: string, message: SocialAlertMessage) => Promise<SocialDeliveryMessageDetails>;
  onRemoveDeliveryMessage?: (deliveryId: string) => Promise<void>;
  onLoadDeliveries?: (page: number, provider?: SocialProviderId, includeRemoved?: boolean) => Promise<SocialDeliveryPage>;
  onRemoveDeliveryMessages?: (ids: string[]) => Promise<SocialDeliveryRemoveResult>;
  onSendUpload?: (ruleId: string, input: YouTubeUploadSendInput) => Promise<YouTubeUploadSendResult>;
  onCheckRuleNow: (ruleId: string) => Promise<{ ok: boolean; message: string } | null>;
}

function inferAlertSource(raw: string):
  { kind: 'alert'; provider: SocialProviderId; url: string } | { kind: 'hub-only'; label: string } | { kind: 'post-link' } | null {
  const input = raw.trim();
  if (!input || /\s/u.test(input)) return null;
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(input) ? input : 'https://' + input);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const host = url.hostname.replace(/^www\./, '');
    if (host === 'instagram.com' || host === 'tiktok.com') return { kind: 'hub-only', label: host === 'instagram.com' ? 'Instagram' : 'TikTok' };
    const provider = new Map<string, SocialProviderId>([
      ['twitch.tv', 'twitch'], ['youtube.com', 'youtube'], ['m.youtube.com', 'youtube'],
      ['kick.com', 'kick'], ['github.com', 'github'], ['bsky.app', 'bluesky'],
    ]).get(host);
    if (host === 'youtu.be' || host === 'clips.twitch.tv' ||
        (provider === 'youtube' && /^\/(?:watch|shorts|live)(?:\/|$)/.test(url.pathname)) ||
        (provider === 'twitch' && /^\/(?:videos|clips)(?:\/|$)/.test(url.pathname))) return { kind: 'post-link' };
    if (!provider) return null;
    // Do not rewrite paths; the server still validates and resolves the source.
    url.hash = '';
    return { kind: 'alert', provider, url: url.toString() };
  } catch { return null; }
}

export function SocialAlertsView(props: SocialAlertsViewProps) {
  const { workspace, loading, error, onRefresh } = props;

  if (loading && !workspace) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (error && !workspace) {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="size-4" aria-hidden="true" />
        <AlertTitle>Could not load Social Alerts</AlertTitle>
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

  return (
    <SocialAlertsBody
      key={workspace.guild.id}
      {...props}
      workspace={workspace}
    />
  );
}

function SocialAlertsBody({
  workspace,
  actionError,
  providerFilter,
  selectedRuleId,
  isFixture,
  mutating,
  onProviderFilterChange,
  onSelectRule,
  onRefresh,
  onCreateRule,
  onUpdateRule,
  onCreateManagedSender,
  onDeleteRule,
  onTestRule,
  onLoadUploads,
  onLoadDeliveryMessage,
  onRefreshDeliveryMessage,
  onSaveDeliveryMessage,
  onRemoveDeliveryMessage,
  onRemoveDeliveryMessages,
  onLoadDeliveries,
  onSendUpload,
  onCheckRuleNow,
  onBrowseSources,
}: SocialAlertsViewProps & { workspace: SocialWorkspaceResponse }) {
  const [sourceDraft] = useState(() => readCreatorSourceDraft(workspace.guild.id, 'social'));
  const [createOpen, setCreateOpen] = useState(Boolean(sourceDraft));
  useEffect(() => { clearCreatorSourceDraft(workspace.guild.id, 'social', sourceDraft); }, [workspace.guild.id, sourceDraft]);
  const [guide, setGuide] = useState<SocialProviderId | null>(null);
  const [uploadsRule, setUploadsRule] = useState<SocialAlertRuleRecord | null>(null);
  const providers = [...workspace.capabilities].sort((a, b) => Number(b.ready) - Number(a.ready));
  const initialProvider = (sourceDraft && alertProviderForProfile(sourceDraft.url)) ?? providers.find((item) => item.ready)?.provider ?? ('youtube' as const);
  const [confirmDeleteRule, setConfirmDeleteRule] = useState<SocialAlertRuleRecord | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const [deliveryRule, setDeliveryRule] = useState<SocialAlertRuleRecord | null>(null);
  const [editingRule, setEditingRule] = useState<SocialAlertRuleRecord | null>(null);
  const [editMessage, setEditMessage] = useState<SocialAlertMessage>(socialMessagePreset('youtube'));
  const [editError, setEditError] = useState<string | null>(null);
  const primaryChannels = workspace.availableChannels.filter((c) => !c.isThread);

  const [provider, setProvider] = useState<SocialProviderId>(initialProvider);
  const [sourceInput, setSourceInput] = useState(sourceDraft?.url ?? '');
  const [ruleName, setRuleName] = useState('');
  const [channelId, setChannelId] = useState('');
  const [message, setMessage] = useState<SocialAlertMessage>(() => socialMessagePreset(initialProvider));
  const [webhookId, setWebhookId] = useState('bot');
  const [senderProfileId, setSenderProfileId] = useState('none');
  const [youtubeSenderName, setYouTubeSenderName] = useState<YouTubeSenderName>('webhook');
  const [authorFilter, setAuthorFilter] = useState('');
  const [keywordInput, setKeywordInput] = useState('');
  const [cooldownSeconds, setCooldownSeconds] = useState('300');
  const [offlineEditEnabled, setOfflineEditEnabled] = useState(true);
  const [allowRoleMentions, setAllowRoleMentions] = useState<string[]>([]);
  const [wizardError, setWizardError] = useState<string | null>(null);
  const [sourceError, setSourceError] = useState<string | null>(null);

  const inferredSource = inferAlertSource(sourceInput);
  const selectedCapability = workspace.capabilities.find((c) => c.provider === provider);
  const wizardWebhooks = workspace.webhooks.filter((hook) => hook.status === 'active' && hook.channelId === channelId);
  const wizardWebhook = wizardWebhooks.find((hook) => hook.id === webhookId);
  const wizardSenderMode: PublishSenderMode = wizardWebhook ? wizardWebhook.managedByIntendant ? 'managed_webhook' : 'existing_webhook' : 'bot';
  const selectedWizardChannel = primaryChannels.find(channel => channel.id === channelId);
  const wizardBotBlocked = wizardSenderMode === 'bot' && selectedWizardChannel?.botCanSend === false;

  const filteredRules = providerFilter
    ? workspace.rules.filter((r) => r.provider === providerFilter)
    : workspace.rules;

  function chooseProvider(next: SocialProviderId) {
    if (next === provider) return;
    if (JSON.stringify(message) === JSON.stringify(socialMessagePreset(provider))) setMessage(socialMessagePreset(next));
    else if (message.accentColor.toUpperCase() === socialPlatformColor(provider)) {
      setMessage({ ...message, accentColor: socialPlatformColor(next) });
    }
    setProvider(next);
    setSourceError(null);
  }

  const handleCreateSubmit = async () => {
    setWizardError(null);
    setSourceError(null);
    if (!sourceInput.trim()) {
      setSourceError(provider === 'youtube' ? 'Paste a YouTube channel link or @handle.' : 'Enter a creator handle, channel ID, or feed URL.');
      document.getElementById('rule-source')?.focus();
      return;
    }
    if ((inferredSource?.kind === 'hub-only' || inferredSource?.kind === 'post-link') || !selectedCapability?.ready) {
      setSourceError('This source is not available for automatic alerts.');
      return;
    }
    if (!selectedWizardChannel) {
      setWizardError('Select a Discord destination channel.');
      return;
    }
    if(wizardBotBlocked){
      setWizardError('Intendant cannot send to this channel. Choose another channel or a configured webhook.');
      return;
    }
    const normalized = readSocialAlertMessage(message);
    if (!normalized) {
      setWizardError('Enter a message title and a valid accent color.');
      return;
    }
    try {
      const ch = workspace.availableChannels.find((c) => c.id === channelId);
      const created = await onCreateRule({
        provider,
        sourceInput: inferredSource?.kind === 'alert' ? inferredSource.url : sourceInput.trim(),
        name: ruleName.trim() || undefined,
        channelId,
        channelName: ch?.name,
        message: normalized,
        senderMode: wizardSenderMode,
        webhookId: wizardWebhook?.id ?? null,
        senderProfileId: !wizardWebhook || senderProfileId === 'none' || (provider === 'youtube' && youtubeSenderName !== 'webhook') ? null : senderProfileId,
        youtubeSenderName: provider === 'youtube' && wizardWebhook ? youtubeSenderName : undefined,
        allowRoleMentions,
        authorFilter: authorFilter.trim() || null,
        keywordFilters: keywordInput
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        cooldownSeconds: Math.max(0, Number.parseInt(cooldownSeconds, 10) || 60),
        offlineEditEnabled: provider === 'twitch' ? offlineEditEnabled : false,
      });
      setCreateOpen(false);
      setSourceInput('');
      setRuleName('');
      setChannelId('');
      setWebhookId('bot');
      if (created) onSelectRule(created.id);
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Could not create alert.';
      if (err instanceof AdapterError && ['INVALID_SOCIAL_SOURCE', 'SOCIAL_LOOKUP_UNAVAILABLE'].includes(err.code)) {
        setSourceError(error);
        document.getElementById('rule-source')?.focus();
      } else {
        setWizardError(error);
      }
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="text-[28px] leading-[1.2] font-semibold text-foreground sm:text-[32px]">
            Social Alerts
          </h1>
          <p className="text-sm font-normal leading-relaxed text-muted-foreground">
            {isFixture
              ? `Creator & feed alerts for ${workspace.guild.name}, isolated per server (simulated).`
              : `Send a separate Discord message when a creator posts or goes live in ${workspace.guild.name}.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="size-3.5" aria-hidden="true" />
            <span>Create alert</span>
          </Button>
          <Button variant="outline" size="sm" onClick={onRefresh}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {actionError ? (
        <Alert variant="destructive">
          <AlertTitle className="text-sm font-medium">Action failed</AlertTitle>
          <AlertDescription className="text-sm">{actionError}</AlertDescription>
        </Alert>
      ) : null}

      {statusNotice ? (
        <Alert className="bg-card">
          <AlertTitle className="text-sm font-medium">Check complete</AlertTitle>
          <AlertDescription className="text-sm text-muted-foreground">{statusNotice}</AlertDescription>
        </Alert>
      ) : null}

      {/* Active Server Alerts */}
      <Card>
        <CardHeader className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <CardTitle className="text-lg font-semibold">Server alerts ({filteredRules.length})</CardTitle>
            <CardDescription>Each alert has its own message and destination in {workspace.guild.name}.</CardDescription>
          </div>
          <Select value={providerFilter ?? 'all'} onValueChange={(v) => onProviderFilterChange(v === 'all' ? undefined : v as SocialProviderId)}>
            <SelectTrigger aria-label="Filter by provider" className="max-w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All providers</SelectItem>
              {providers.map((cap) => <SelectItem key={cap.provider} value={cap.provider}>{cap.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </CardHeader>
        <CardContent className="space-y-3">
          {filteredRules.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No alerts configured for this filter yet.
            </p>
          ) : (
            filteredRules.map((rule) => {
              const isPollProvider = rule.provider === 'rss' || rule.provider === 'github' || rule.provider === 'bluesky';
              const selected = selectedRuleId === rule.id;
              const sourceName = rule.source.displayName || rule.source.handle || rule.name;
              const providerName = providers.find((cap) => cap.provider === rule.provider)?.label ?? rule.provider;
              const showUploads = rule.provider === 'youtube' && onLoadUploads && onSendUpload;
              const feedUrl = rule.provider === 'youtube'
                ? 'https://www.youtube.com/xml/feeds/videos.xml?channel_id=' + encodeURIComponent(rule.source.externalId) : null;
              const sender = senderForPreview(workspace, rule.senderMode, rule.webhookId, rule.senderProfileId,
                rule.senderNameOverride, rule.senderAvatarOverride, rule.provider === 'youtube' ? rule.youtubeSenderName : undefined,
                sourceName, rule.source.avatarUrl).senderName;
              const layout = rule.message?.layout === 'card' ? 'Alert card' : rule.message?.layout === 'compact' ? 'Compact update' : 'Saved layout';
              const subscription = rule.source.subscriptionStatus;

              return (
                <article
                  key={rule.id}
                  aria-label={rule.name}
                  className={selected ? 'min-w-0 rounded-md border border-ring bg-muted/20' : 'min-w-0 rounded-md border border-border bg-card'}
                >
                  <div className="space-y-4 px-3 py-3 sm:px-4">
                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2.5">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <Avatar size="lg" aria-hidden="true">
                          {rule.source.avatarUrl ? <AvatarImage src={rule.source.avatarUrl} alt="" referrerPolicy="no-referrer" /> : null}
                          <AvatarFallback>
                            {rule.provider === 'youtube' ? sourceName.trim().slice(0, 2).toUpperCase() : <BroadcastIcon className="size-4" />}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 space-y-0.5">
                          <h3 className="text-pretty text-sm leading-5 font-semibold text-foreground">
                            <button type="button" aria-pressed={selected} onClick={() => onSelectRule(rule.id)}
                              className="break-words rounded-sm text-left select-none hover:underline hover:underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                              {rule.name}
                            </button>
                          </h3>
                          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                            <span className="select-none">{providerName}</span>
                            {sourceName !== rule.name || (rule.provider === 'youtube' && rule.source.canonicalUrl) ? (
                              <>
                                <span aria-hidden="true">·</span>
                                {rule.provider === 'youtube' && rule.source.canonicalUrl ? (
                                  <a className="min-w-0 break-words underline-offset-2 hover:text-foreground hover:underline"
                                    href={rule.source.canonicalUrl} target="_blank" rel="noreferrer">
                                    {sourceName}<ExternalLink className="ml-1 inline size-3 align-text-bottom" aria-hidden="true" />
                                  </a>
                                ) : <span className="min-w-0 break-words">{sourceName}</span>}
                              </>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <div className="flex max-w-full basis-full flex-wrap items-center gap-1.5 pl-13 sm:shrink-0 sm:basis-auto sm:pl-0">
                        <StatusBadge tone={rule.enabled ? 'success' : 'warning'} label={rule.enabled ? 'Active' : 'Paused'} />
                        {subscription !== 'active' ? (
                          <StatusBadge tone={subscription === 'revoked' || subscription === 'disconnected' ? 'danger' : 'warning'}
                            label={subscription === 'pending' ? (isPollProvider ? 'First check pending' : 'Subscription pending') : ({
                              setup_required: 'Setup required', degraded: 'Connection issue', revoked: 'Access revoked',
                              disconnected: 'Disconnected', rate_limited: 'Rate limited',
                            } as const)[subscription]} />
                        ) : null}
                      </div>
                    </div>

                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs sm:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)]">
                      <div className="col-span-2 min-w-0 sm:col-span-1">
                        <dt className="mb-0.5 text-muted-foreground select-none">Discord destination</dt>
                        <dd className="min-w-0 break-words font-medium">#{rule.channelName}</dd>
                        <dd className="mt-0.5 break-words text-muted-foreground">{layout} · {sender}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="mb-0.5 text-muted-foreground select-none">Last received</dt>
                        <dd className="break-words tabular-nums">{rule.lastReceivedAt ? formatLocalTime(rule.lastReceivedAt) : 'Not yet'}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="mb-0.5 text-muted-foreground select-none">Last delivered</dt>
                        <dd className="break-words tabular-nums">{rule.lastDeliveredAt ? formatLocalTime(rule.lastDeliveredAt) : 'Not yet'}</dd>
                      </div>
                    </dl>

                    {rule.lastError ? <p className="break-words text-xs text-[var(--status-danger-fg)]">{rule.lastError}</p> : null}
                  </div>

                  <div className="grid grid-cols-2 items-center gap-2 border-t border-border px-3 py-2.5 sm:flex sm:flex-wrap sm:justify-between sm:px-4">
                    <div className="contents sm:flex sm:min-w-0 sm:flex-wrap sm:items-center sm:gap-2">
                      <Button type="button" variant="outline" size="sm" className="max-sm:px-1.5 max-sm:text-xs" disabled={mutating}
                        onClick={() => {
                          setEditingRule(rule);
                          setEditMessage(rule.message ?? socialMessagePreset(rule.provider));
                          setEditError(null);
                        }}>Edit message</Button>
                      <Button type="button" variant="outline" size="sm" className="max-sm:px-1.5 max-sm:text-xs" disabled={mutating} onClick={() => setDeliveryRule(rule)}>Edit delivery</Button>
                      {showUploads ? (
                        <Button type="button" size="sm" variant="outline" className="max-sm:px-1.5 max-sm:text-xs" onClick={() => setUploadsRule(rule)}>Recent uploads</Button>
                      ) : null}
                    </div>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button type="button" variant="ghost" size="sm" className="shrink-0 select-none max-sm:px-1.5 max-sm:text-xs" aria-label={'More actions for ' + rule.name}>
                          <MoreIcon className="size-4" aria-hidden="true" />
                          More actions
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        <DropdownMenuItem disabled={mutating} onSelect={() => { void onTestRule(rule.id); }}>
                          <Send aria-hidden="true" /> Send test
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={mutating} onSelect={() => { void onUpdateRule(rule.id, { enabled: !rule.enabled }); }}>
                          {rule.enabled ? <PauseIcon aria-hidden="true" /> : <PlayIcon aria-hidden="true" />}
                          {rule.enabled ? 'Pause alert' : 'Resume alert'}
                        </DropdownMenuItem>
                        {isPollProvider ? (
                          <DropdownMenuItem disabled={mutating} onSelect={() => {
                            void onCheckRuleNow(rule.id).then((res) => { if (res?.message) setStatusNotice(res.message); });
                          }}>
                            <RefreshCw aria-hidden="true" /> Check now
                          </DropdownMenuItem>
                        ) : null}
                        {feedUrl ? (
                          <DropdownMenuItem asChild>
                            <a href={feedUrl} target="_blank" rel="noreferrer"><ExternalLink aria-hidden="true" /> Open YouTube feed</a>
                          </DropdownMenuItem>
                        ) : null}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" disabled={mutating} onSelect={() => setConfirmDeleteRule(rule)}>
                          <Trash2 aria-hidden="true" /> Delete alert
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </article>
              );
            })
          )}
        </CardContent>
      </Card>

      <SocialDeliveryHistory guildName={workspace.guild.name} latest={workspace.deliveries} provider={providerFilter}
        onLoadPage={onLoadDeliveries} onRemove={onRemoveDeliveryMessages} onRemoveOne={onRemoveDeliveryMessage}
        onLoadMessage={onLoadDeliveryMessage} onSaveMessage={onSaveDeliveryMessage} onRefreshMessage={onRefreshDeliveryMessage} />

      <Card>
        <details className="group">
          <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-1 px-5 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="text-sm font-medium">Provider readiness</span>
            <span className="text-sm text-muted-foreground">{providers.filter(cap => cap.ready).length} of {providers.length} ready</span>
          </summary>
          <CardContent className="pt-2">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {providers.map((cap) => (
              <div key={cap.provider} className="min-w-0 space-y-2 rounded-md border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{cap.label}</span>
                  <StatusBadge tone={cap.ready ? 'success' : 'warning'} label={cap.ready ? 'Ready' : cap.provider === 'kick' ? 'Not available' : 'Setup required'} />
                </div>
                <p className="break-words text-xs text-muted-foreground">{cap.freshnessNote}</p>
                <Button variant="outline" size="sm" onClick={() => setGuide(cap.provider)}>Setup guide</Button>
              </div>
            ))}
          </div>
          </CardContent>
        </details>
      </Card>

      {guide ? <ProviderHelp provider={guide} cap={providers.find((cap) => cap.provider === guide)} onClose={() => setGuide(null)} /> : null}
      {uploadsRule && onLoadUploads && onSendUpload ? (
        <RecentYouTubeUploads rule={uploadsRule} onClose={() => setUploadsRule(null)} onLoad={onLoadUploads} onSend={onSendUpload} />
      ) : null}

      {/* Create Alert Wizard */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="min-w-0 overflow-y-auto p-4 sm:p-6" style={{ width: "min(65rem, calc(100vw - 2rem))", maxWidth: "calc(100vw - 2rem)", maxHeight: "calc(100dvh - 2rem)" }}>
          <DialogHeader>
            <DialogTitle>Create social alert</DialogTitle>
            <DialogDescription>
              Sends new notifications to {workspace.guild.name}. To keep one message updated instead, open{' '}
              <a className="underline" href={buildDashboardPath({ guildId: workspace.guild.id, tab: 'creator-hub' })}>Creator Hub</a>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {wizardError ? (
              <p role="alert" className="text-sm text-destructive">
                {wizardError}
              </p>
            ) : null}

            <fieldset className="space-y-3 rounded-md border border-border p-3">
              <legend className="px-1 text-sm font-medium">1. Source</legend>
              {!sourceInput && !channelId && !ruleName && JSON.stringify(message) === JSON.stringify(socialMessagePreset(provider)) &&
                <Button size="sm" variant="outline" asChild><a href={buildDashboardPath({ guildId: workspace.guild.id, tab: 'creator-sources' })} onClick={event => {
                  if (onBrowseSources && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                    event.preventDefault(); onBrowseSources();
                  }
                }}>Browse Creator Sources</a></Button>}
              <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <div className="min-w-0 space-y-1">
                  <Label htmlFor="rule-source">Profile or feed URL</Label>
                  <Input id="rule-source" placeholder="https://twitch.tv/creator" value={sourceInput} maxLength={500}
                    aria-invalid={Boolean(sourceError || inferredSource?.kind === 'hub-only' || inferredSource?.kind === 'post-link')}
                    aria-describedby={sourceError ? 'rule-source-error' : 'rule-source-help'}
                    onChange={(event) => {
                      const value = event.target.value;
                      setSourceInput(value);
                      setSourceError(null);
                      const detected = inferAlertSource(value);
                      if (detected?.kind === 'alert') chooseProvider(detected.provider);
                    }} />
                  {sourceError ? <p id="rule-source-error" role="alert" className="text-sm text-destructive">{sourceError}</p>
                    : <p id="rule-source-help" className="text-xs text-muted-foreground">Paste a link to detect the provider. A handle also works when you choose its provider.</p>}
                </div>
                <div className="min-w-0 space-y-1">
                  <Label htmlFor="rule-provider">Provider</Label>
                  <Select value={provider} disabled={inferredSource?.kind === 'alert'} onValueChange={(value) => chooseProvider(value as SocialProviderId)}>
                    <SelectTrigger className="w-full" id="rule-provider"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {providers.map((item) => <SelectItem key={item.provider} value={item.provider}>
                        {item.label}{!item.ready ? ' (unavailable)' : ''}
                      </SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {inferredSource?.kind === 'hub-only' ? <p role="status" className="text-sm text-muted-foreground">
                {inferredSource.label} does not support automatic alerts here. Add its profile in{' '}
                <a className="underline" href={buildDashboardPath({ guildId: workspace.guild.id, tab: 'creator-hub' })}>Creator Hub</a> instead.
              </p> : inferredSource?.kind === 'post-link' ? <p role="status" className="text-sm text-muted-foreground">
                Paste the creator's channel URL, not an individual video or clip.
              </p> : selectedCapability && !selectedCapability.ready ? <div className="flex flex-wrap items-center gap-2">
                <p role="status" className="text-sm text-muted-foreground">{selectedCapability.label} alerts are not ready on this server.</p>
                <Button variant="outline" size="sm" onClick={() => setGuide(selectedCapability.provider)}>View setup</Button>
              </div> : null}
            </fieldset>

            <fieldset className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-2">
              <legend className="px-1 text-sm font-medium">2. Destination</legend>
              <div className="min-w-0 space-y-1">
                <Label htmlFor="rule-name">Alert label (optional)</Label>
                <Input
                  id="rule-name"
                  placeholder="Creator live announcement"
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                />
              </div>
              <DiscordChannelPicker id="rule-channel" label="Discord destination channel" value={channelId}
                choices={primaryChannels.map(channel=>({...channel,detail:channel.botCanSend?undefined:'Bot cannot send'}))}
                onChange={(next) => { setChannelId(next); setWebhookId('bot'); }} />
              {wizardBotBlocked && <div className="space-y-1 text-xs text-muted-foreground"><p role="status">Choose another channel or a webhook for this channel. Intendant cannot post here directly.</p>
                <a className="underline underline-offset-4" target="_blank" rel="noreferrer" href={buildDashboardPath({guildId:workspace.guild.id,tab:'channel-directory',query:{channelTarget:channelId}})}>Check channel permissions (new tab)</a>
              </div>}
            </fieldset>

            <fieldset className="space-y-3 rounded-md border border-border p-3">
              <legend className="px-1 text-sm font-medium">Discord sender</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="rule-sender">Sender identity</Label>
                  <Select value={wizardWebhook?.id ?? 'bot'} onValueChange={setWebhookId}>
                    <SelectTrigger className="w-full" id="rule-sender"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="bot">Intendant bot</SelectItem>
                      {wizardWebhooks.map((hook) => <SelectItem key={hook.id} value={hook.id}>{hook.name} (webhook)</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {provider === 'youtube' && !wizardWebhooks.length ? (
                    <p className="text-xs text-muted-foreground text-pretty">Add a webhook for this channel in Embed Studio to use YouTube branding.</p>
                  ) : null}
                </div>
                {provider === 'youtube' && wizardWebhook ? (
                  <YouTubeSenderPicker id="rule-youtube-sender" value={youtubeSenderName} onChange={setYouTubeSenderName} />
                ) : null}
                {wizardWebhook && (provider !== 'youtube' || youtubeSenderName === 'webhook') && workspace.senderProfiles.length ? (
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor="rule-sender-profile">Sender profile</Label>
                    <Select value={senderProfileId} onValueChange={setSenderProfileId}>
                      <SelectTrigger className="w-full" id="rule-sender-profile"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Webhook default</SelectItem>
                        {workspace.senderProfiles.map((profile) => <SelectItem key={profile.id} value={profile.id}>{profile.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
              </div>
            </fieldset>
            <AlertRolePicker roles={workspace.roles} selected={allowRoleMentions} onChange={setAllowRoleMentions} />
            <SocialAlertComposer key={provider} provider={provider} value={message} onChange={setMessage} paletteScope={{ guildId: workspace.guild.id, fixture: isFixture }}
              previewRoles={workspace.roles.filter((role) => allowRoleMentions.includes(role.id))}
              {...senderForPreview(workspace, wizardSenderMode, wizardWebhook?.id ?? null, senderProfileId,
                undefined, undefined, provider === 'youtube' ? youtubeSenderName : undefined)} />
            <details className="space-y-3 rounded-md border border-border p-3">
              <summary className="cursor-pointer text-sm font-medium select-none">Advanced delivery settings</summary>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="min-w-0 space-y-1">
                <Label htmlFor="rule-author-filter">Author filter</Label>
                <Input
                  id="rule-author-filter"
                  placeholder="Optional author match"
                  value={authorFilter}
                  onChange={(e) => setAuthorFilter(e.target.value)}
                />
              </div>
              <div className="min-w-0 space-y-1">
                <Label htmlFor="rule-keywords">Keyword filters</Label>
                <Input
                  id="rule-keywords"
                  placeholder="release, urgent"
                  value={keywordInput}
                  onChange={(e) => setKeywordInput(e.target.value)}
                />
              </div>
              <div className="min-w-0 space-y-1">
                <Label htmlFor="rule-cooldown">Cooldown (sec)</Label>
                <Input
                  id="rule-cooldown"
                  type="number"
                  min={0}
                  value={cooldownSeconds}
                  onChange={(e) => setCooldownSeconds(e.target.value)}
                />
              </div>
            </div>

            {provider === 'twitch' ? (
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox
                  checked={offlineEditEnabled}
                  onCheckedChange={(c) => setOfflineEditEnabled(c === true)}
                />
                <span>Edit the live message when stream goes offline</span>
              </label>
            ) : null}

            </details>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button disabled={mutating || wizardBotBlocked || (inferredSource?.kind === 'hub-only' || inferredSource?.kind === 'post-link') || !selectedCapability?.ready} onClick={() => void handleCreateSubmit()}>
              {mutating && provider === 'youtube' ? 'Finding channel…' : 'Save alert'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {deliveryRule ? (
        <EditAlertDelivery rule={deliveryRule} workspace={workspace} mutating={mutating}
          onClose={() => setDeliveryRule(null)} onSave={onUpdateRule} onCreateManagedSender={onCreateManagedSender} />
      ) : null}

      <Dialog open={Boolean(editingRule)} onOpenChange={(open) => { if (!open) setEditingRule(null); }}>
        <DialogContent className="min-w-0 overflow-y-auto p-4 sm:p-6" style={{ width: "min(65rem, calc(100vw - 2rem))", maxWidth: "calc(100vw - 2rem)", maxHeight: "calc(100dvh - 2rem)" }}>
          <DialogHeader>
            <DialogTitle>Edit alert message</DialogTitle>
            <DialogDescription>
              Changes apply to future alerts for {editingRule?.name}. Nothing is posted when you save.
              {!editingRule?.message ? ' Saving will replace the older layout with the one shown below.' : ''}
            </DialogDescription>
          </DialogHeader>
          {editingRule ? <SocialAlertComposer key={editingRule.id} provider={editingRule.provider} value={editMessage} onChange={setEditMessage} paletteScope={{ guildId: workspace.guild.id, fixture: isFixture }}
            ruleId={editingRule.id} sourceName={editingRule.source.displayName} sourceHandle={editingRule.source.handle}
            sourceAvatarUrl={editingRule.source.avatarUrl} onLoadUploads={onLoadUploads}
            previewRoles={workspace.roles.filter((role) => editingRule.allowRoleMentions.includes(role.id))}
            {...senderForPreview(workspace, editingRule.senderMode, editingRule.webhookId, editingRule.senderProfileId,
              editingRule.senderNameOverride, editingRule.senderAvatarOverride,
              editingRule.provider === 'youtube' ? editingRule.youtubeSenderName : undefined,
              editingRule.source.displayName, editingRule.source.avatarUrl)} /> : null}
          {editError ? <p role="alert" className="text-sm text-destructive">{editError}</p> : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingRule(null)}>Cancel</Button>
            <Button disabled={mutating || !readSocialAlertMessage(editMessage)} onClick={async () => {
              const normalized = readSocialAlertMessage(editMessage);
              if (!editingRule || !normalized) return;
              setEditError(null);
              try {
                await onUpdateRule(editingRule.id, { message: normalized });
                setEditingRule(null);
              } catch (err) {
                setEditError(err instanceof Error ? err.message : 'Could not save the alert message.');
              }
            }}>Save message</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(confirmDeleteRule)}
        onOpenChange={(open) => {
          if (!open) setConfirmDeleteRule(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete alert?</AlertDialogTitle>
            <AlertDialogDescription>
              Stops delivering alerts for {confirmDeleteRule?.name} in {workspace.guild.name}. Other servers following the same creator are unaffected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = confirmDeleteRule;
                setConfirmDeleteRule(null);
                if (target) void onDeleteRule(target.id);
              }}
            >
              Delete alert
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function AlertRolePicker({ roles, selected, onChange }: {
  roles: SocialWorkspaceResponse['roles']; selected: string[]; onChange: (ids: string[]) => void;
}) {
  if (!roles.length) return null;
  return (
    <fieldset className="min-w-0 space-y-2 rounded-md border border-border p-3">
      <legend className="px-1 text-sm font-medium">Roles to ping</legend>
      <p className="text-xs text-muted-foreground">Selected roles are mentioned above the card on live alerts. Tests do not ping. Up to 10 roles.</p>
      <div className="flex flex-wrap gap-2">
        {roles.map((role) => (
          <label key={role.id} className="inline-flex max-w-full items-center gap-2 rounded border border-border px-2 py-1 text-xs">
            <Checkbox checked={selected.includes(role.id)}
              disabled={selected.length >= 10 && !selected.includes(role.id)}
              onCheckedChange={(checked) => onChange(checked === true ? [...selected, role.id] : selected.filter((id) => id !== role.id))} />
            <span className="min-w-0 break-words">@{role.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function senderForPreview(
  workspace: SocialWorkspaceResponse, mode: PublishSenderMode, webhookId: string | null, profileId: string | null,
  name?: string | null, avatar?: string | null, youtube?: YouTubeSenderName, creatorName?: string, creatorAvatar?: string | null,
) {
  if (mode === 'bot') return { senderName: 'Intendant', senderAvatarUrl: null };
  const webhook = workspace.webhooks.find((item) => item.id === webhookId);
  const profile = workspace.senderProfiles.find((item) => item.id === profileId);
  const defaultAvatar = avatar || (profile ? profile.avatarUrl : webhook?.avatarUrl) || null;
  if (youtube === 'channel' || youtube === 'provider') return {
    senderName: youtube === 'provider' ? 'YouTube' : creatorName || 'YouTube channel',
    senderAvatarUrl: creatorAvatar || defaultAvatar,
  };
  return { senderName: name || profile?.name || webhook?.name || 'Webhook', senderAvatarUrl: defaultAvatar };
}

function YouTubeSenderPicker({ id, value, onChange }: {
  id: string;
  value: YouTubeSenderName;
  onChange: (name: YouTubeSenderName) => void;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>YouTube webhook branding</Label>
      <Select value={value} onValueChange={(next) => onChange(next as YouTubeSenderName)}>
        <SelectTrigger id={id} className="w-full" aria-describedby={id + '-hint'}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="webhook">Webhook default</SelectItem>
          <SelectItem value="provider">YouTube</SelectItem>
          <SelectItem value="channel">YouTube channel name</SelectItem>
        </SelectContent>
      </Select>
      <p id={id + '-hint'} className="text-xs text-muted-foreground text-pretty">
        {value === 'webhook' ? 'Use the saved webhook identity.' : 'Use the YouTube channel avatar when available.'}
      </p>
    </div>
  );
}

function EditAlertDelivery({ rule, workspace, mutating, onClose, onSave, onCreateManagedSender }: {
  rule: SocialAlertRuleRecord;
  workspace: SocialWorkspaceResponse;
  mutating: boolean;
  onClose: () => void;
  onSave: SocialAlertsViewProps['onUpdateRule'];
  onCreateManagedSender?: SocialAlertsViewProps['onCreateManagedSender'];
}) {
  const [channelId, setChannelId] = useState(rule.channelId);
  const [roles, setRoles] = useState(rule.allowRoleMentions.slice(0, 10));
  const [sender, setSender] = useState(rule.senderMode === 'bot' ? 'bot' : rule.webhookId ?? 'bot');
  const [youtubeSenderName, setYouTubeSenderName] = useState<YouTubeSenderName>(rule.youtubeSenderName ?? 'webhook');
  const [error, setError] = useState<string | null>(null);
  const [creatingWebhook, setCreatingWebhook] = useState(false);
  const [localWebhook, setLocalWebhook] = useState<GuildWebhookRecord | null>(null);
  const channels = workspace.availableChannels.filter((channel) => !channel.isThread);
  const allWebhooks = localWebhook && !workspace.webhooks.some((hook) => hook.id === localWebhook.id)
    ? [...workspace.webhooks, localWebhook] : workspace.webhooks;
  const webhooks = allWebhooks.filter((hook) => hook.status === 'active' && hook.channelId === channelId);
  const selectedHook = webhooks.find((hook) => hook.id === sender);
  const previewSender = senderForPreview({ ...workspace, webhooks: allWebhooks }, sender === 'bot' ? 'bot' : selectedHook?.managedByIntendant ? 'managed_webhook' : 'existing_webhook',
    sender === 'bot' ? null : sender, rule.senderProfileId, rule.senderNameOverride, rule.senderAvatarOverride,
    rule.provider === 'youtube' ? youtubeSenderName : undefined, rule.source.displayName, rule.source.avatarUrl);
  const selectedChannel = channels.find((channel) => channel.id === channelId);
  const currentMissing = !channels.some((channel) => channel.id === rule.channelId);
  const changesBotDestination = channelId !== rule.channelId || rule.senderMode !== 'bot';
  const botDestinationBlocked = changesBotDestination && sender === 'bot' && selectedChannel?.botCanSend === false;
  const valid = !botDestinationBlocked && (channelId === rule.channelId || !!selectedChannel) && (sender === 'bot' || !!selectedHook || (sender === rule.webhookId && channelId === rule.channelId));
  const channelOptions = channels.map(channel=>({...channel,detail:channel.botCanSend?undefined:'Bot cannot send'}));
  async function createWebhook() {
    if (!selectedChannel || !onCreateManagedSender || creatingWebhook || mutating) return;
    setError(null);
    setCreatingWebhook(true);
    try {
      const created = await onCreateManagedSender(selectedChannel.id);
      setLocalWebhook(created);
      if (sender === 'bot') setYouTubeSenderName('provider');
      setSender(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create this channel webhook.');
    } finally {
      setCreatingWebhook(false);
    }
  }
  async function save() {
    if (!valid || creatingWebhook) return;
    setError(null);
    try {
      const patch: Parameters<SocialAlertsViewProps['onUpdateRule']>[1] = { allowRoleMentions: roles };
      if (channelId !== rule.channelId && selectedChannel) {
        patch.channelId = selectedChannel.id;
        patch.channelName = selectedChannel.name;
      }
      if (sender !== rule.webhookId && (sender !== 'bot' || rule.senderMode !== 'bot')) {
        patch.senderMode = sender === 'bot' ? 'bot' : selectedHook?.managedByIntendant ? 'managed_webhook' : 'existing_webhook';
        patch.webhookId = sender === 'bot' ? null : sender;
      }
      if (rule.provider === 'youtube' && sender !== 'bot') patch.youtubeSenderName = youtubeSenderName;
      await onSave(rule.id, patch);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save alert delivery.');
    }
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !creatingWebhook) onClose(); }}>
      <DialogContent className="min-w-0 overflow-y-auto" style={{ width: 'min(28rem, calc(100vw - 2rem))', maxWidth: 'calc(100vw - 2rem)', maxHeight: 'calc(100dvh - 2rem)' }}>
        <DialogHeader>
          <DialogTitle>Edit alert delivery</DialogTitle>
          <DialogDescription>Change where future alerts for {rule.name} go and who gets pinged. Already posted messages stay where they are.</DialogDescription>
        </DialogHeader>
        <div className="min-w-0 space-y-3">
          <DiscordChannelPicker id="edit-alert-channel" label="Discord destination channel" value={channelId}
            disabled={creatingWebhook} choices={currentMissing
              ? [{ id: rule.channelId, name: rule.channelName, detail: 'Current channel unavailable' }, ...channelOptions] : channelOptions}
            onChange={(next) => { setChannelId(next); setError(null); }} />
          <div className="min-w-0 space-y-1">
            <Label htmlFor="edit-alert-sender">Sender</Label>
            <Select value={sender} disabled={creatingWebhook} onValueChange={setSender}>
              <SelectTrigger className="w-full" id="edit-alert-sender"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="bot">Send as Intendant (bot)</SelectItem>
                {sender !== 'bot' && !selectedHook ? <SelectItem value={sender} disabled>Previous webhook</SelectItem> : null}
                {webhooks.map((hook) => <SelectItem key={hook.id} value={hook.id}>{hook.name}</SelectItem>)}
              </SelectContent>
            </Select>
            {botDestinationBlocked && <div className="space-y-1 text-xs text-muted-foreground"><p role="status">Choose another channel or a webhook for this channel. Intendant cannot post here directly.</p>
              <a className="underline underline-offset-4" target="_blank" rel="noreferrer" href={buildDashboardPath({guildId:workspace.guild.id,tab:'channel-directory',query:{channelTarget:channelId}})}>Check channel permissions (new tab)</a>
            </div>}
            {sender !== 'bot' && !selectedHook && channelId !== rule.channelId ? (
              <p className="text-xs text-muted-foreground">Choose a webhook for this channel or send as Intendant.</p>
            ) : null}
            {sender !== 'bot' && roles.length ? (
              <p className="text-xs text-muted-foreground">For reliable pings to roles that aren’t mentionable by everyone, use Intendant as the sender.</p>
            ) : null}
          </div>
          {rule.provider === 'youtube' && onCreateManagedSender && selectedChannel && !webhooks.length ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2.5">
              <p className="flex-1 basis-32 text-xs text-muted-foreground text-pretty">Create a webhook in #{selectedChannel.name} to show YouTube branding on alerts.</p>
              <Button type="button" variant="outline" size="sm" disabled={creatingWebhook || mutating} onClick={() => void createWebhook()}>
                {creatingWebhook ? 'Creating webhook…' : 'Create webhook'}
              </Button>
            </div>
          ) : null}
          {rule.provider === 'youtube' && sender !== 'bot' ? (
            <YouTubeSenderPicker id="edit-alert-youtube-sender" value={youtubeSenderName} onChange={setYouTubeSenderName} />
          ) : null}
          <div className="flex min-w-0 items-center gap-2.5 rounded-md border border-border p-2.5">
            <Avatar aria-hidden="true">
              {previewSender.senderAvatarUrl ? <AvatarImage src={previewSender.senderAvatarUrl} alt="" referrerPolicy="no-referrer" /> : null}
              <AvatarFallback>{previewSender.senderName.slice(0, 2)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Discord sender preview</p>
              <p className="break-words text-sm font-medium">{previewSender.senderName}</p>
            </div>
          </div>
          <AlertRolePicker roles={workspace.roles} selected={roles} onChange={setRoles} />
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={creatingWebhook} onClick={onClose}>Cancel</Button>
          <Button disabled={creatingWebhook || mutating || !valid} onClick={() => void save()}>Save delivery</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const providerSteps: Record<SocialProviderId, string[]> = {
  youtube: [
    'In Cloudflare, add YOUTUBE_PUBSUB_SECRET as a runtime secret on Intendant. No YouTube API key or Google login is needed for this feed.',
    'Create a YouTube alert with the channel link or @handle, then choose a Discord channel. Save the alert before registering its feed.',
    'For automatic push alerts, open the Google PubSubHubbub hub. On the saved alert, use More actions → Open YouTube feed to get the Topic URL, set Mode to Subscribe, and enter the same HMAC secret. Use the callback below.',
    'Use Subscriber Diagnostics in Google’s hub to confirm the subscription and check when it expires. Renew it before expiration.',
    'Recent uploads can be tested or manually posted from a saved alert without waiting for push setup. Tests do not ping roles.',
  ],
  twitch: [
    'Create a Confidential app in the Twitch Developer Console. Stream alerts do not use a Twitch login redirect.',
    'Add TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET, and TWITCH_EVENTSUB_SECRET to Intendant’s Worker. Create an alert for the broadcaster’s Twitch login.',
    'Register stream.online using Twitch EventSub with webhook transport and the same signing secret. Add stream.offline too if you want the live message updated when the stream ends.',
  ],
  rss: ['Paste the public RSS or Atom feed URL and choose a Discord channel. No credentials needed.', 'Save, then use Send test to verify Discord or Check now to look for feed items. Check now can post matching real items.'],
  github: ['Enter owner/repository or paste a public GitHub repository link. This alert watches published releases, not every commit.', 'Save and use Send test to check Discord. Check now can post matching releases.'],
  bluesky: ['Enter a public Bluesky handle, such as creator.bsky.social.', 'Save and use Send test to check Discord. Check now can post matching updates.'],
  kick: ['Kick does not currently deliver alerts in Intendant. It is disabled for new alerts until webhook delivery is implemented.'],
};

function ProviderHelp({ provider, cap, onClose }: {
  provider: SocialProviderId;
  cap?: SocialWorkspaceResponse['capabilities'][number];
  onClose: () => void;
}) {
  const callback = provider === 'youtube' || provider === 'twitch'
    ? 'https://intendant.itschase.workers.dev/api/webhooks/' + provider : null;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="min-w-0 overflow-y-auto sm:max-w-xl" style={{ maxHeight: 'calc(100dvh - 2rem)' }}>
        <DialogHeader>
          <DialogTitle>{cap?.label ?? provider} setup and usage</DialogTitle>
          <DialogDescription>{cap?.setupNote}</DialogDescription>
        </DialogHeader>
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          {providerSteps[provider].map((step) => <li key={step}>{step}</li>)}
        </ol>
        {callback ? <p className="break-all text-sm"><span className="font-medium">Webhook callback: </span><code>{callback}</code></p> : null}
        {provider === 'youtube' ? (
          <a className="text-sm underline underline-offset-2" href="https://pubsubhubbub.appspot.com/subscribe" target="_blank" rel="noreferrer">Open Google subscription hub</a>
        ) : provider === 'twitch' ? (
          <a className="text-sm underline underline-offset-2" href="https://dev.twitch.tv/docs/eventsub/manage-subscriptions/" target="_blank" rel="noreferrer">Open Twitch EventSub instructions</a>
        ) : null}
        <DialogFooter><Button onClick={onClose}>Done</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RecentYouTubeUploads({ rule, onClose, onLoad, onSend }: {
  rule: SocialAlertRuleRecord;
  onClose: () => void;
  onLoad: NonNullable<SocialAlertsViewProps['onLoadUploads']>;
  onSend: NonNullable<SocialAlertsViewProps['onSendUpload']>;
}) {
  const [list, setList] = useState<YouTubeUploadList | null>(null);
  const [selected, setSelected] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmPost, setConfirmPost] = useState(false);
  const [ping, setPing] = useState(false);
  const [replacePrevious, setReplacePrevious] = useState(false);
  const resendAttempt = useRef<string | undefined>(undefined);
  const [generation, setGeneration] = useState(0);
  // Keep callbacks stable across delivery-history refreshes.
  const loader = useRef(onLoad);
  useEffect(() => {
    let active = true;
    void loader.current(rule.id).then((data) => {
      if (!active) return;
      setList(data);
      setSelected(data.videos[0]?.id ?? '');
    }).catch((err: unknown) => {
      if (active) setError(err instanceof Error ? err.message : 'Could not load recent uploads.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [rule.id, generation]);
  const video = list?.videos.find((item) => item.id === selected);
  async function send(mode: YouTubeUploadSendInput['mode']) {
    if (!video || !list || busy) return;
    if (mode === 'post' && video.alreadyPosted) resendAttempt.current ??= crypto.randomUUID();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await onSend(rule.id, {
        videoId: video.id, mode, expectedChannelId: list.channelId, pingRoles: mode === 'post' && ping,
        resendId: mode === 'post' && video.alreadyPosted ? resendAttempt.current : undefined,
        replacePrevious,
      });
      if (!result.ok) throw new Error('The alert was not sent. Check delivery history.');
      const sentNotice = mode === 'test' ? 'Test sent without role pings.'
        : result.alreadyPosted ? 'This send was already recorded.'
        : (video.alreadyPosted ? 'Video resent to #' : 'Video posted to #') + list.channelName + '.';
      setNotice([sentNotice, result.cleanupNotice].filter(Boolean).join(' '));
      resendAttempt.current = undefined;
      setConfirmPost(false);
      setPing(false);
      setReplacePrevious(false);
      if (mode === 'post') {
        setList((previous) => previous ? { ...previous, videos: previous.videos.map((item) => item.id === video.id ? { ...item, alreadyPosted: true } : item) } : previous);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send this video.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="min-w-0 overflow-y-auto sm:max-w-xl" style={{ maxHeight: 'calc(100dvh - 2rem)' }}>
        <DialogHeader>
          <DialogTitle>Recent YouTube uploads</DialogTitle>
          <DialogDescription>Choose a public upload from {rule.source.displayName}. The alert uses your saved layout and goes to #{list?.channelName ?? rule.channelName}.</DialogDescription>
        </DialogHeader>
        {loading ? <p role="status">Loading the channel’s public feed…</p> : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        {notice ? <p role="status" className="text-sm">{notice}</p> : null}
        {!loading && !list ? <Button variant="outline" onClick={() => { setLoading(true); setError(''); setGeneration((n) => n + 1); }}>Try again</Button> : null}
        {list?.videos.length === 0 ? <p className="text-sm text-muted-foreground">No public uploads are available in the channel’s recent feed.</p> : null}
        {list && list.videos.length > 0 ? (
          <div className="min-w-0 space-y-3">
            <Label htmlFor="recent-youtube-video">Video</Label>
            <Select value={selected} disabled={busy || confirmPost} onValueChange={(id) => { setSelected(id); setPing(false); setReplacePrevious(false); resendAttempt.current = undefined; setNotice(''); setError(''); }}>
              <SelectTrigger id="recent-youtube-video" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent position="popper" align="start" className="max-w-[calc(100vw-3rem)]">
                {list.videos.map((item) => <SelectItem key={item.id} value={item.id} className="whitespace-normal break-words">{item.title}</SelectItem>)}
              </SelectContent>
            </Select>
            {video ? (
              <div className="flex flex-wrap items-start gap-3 rounded-md border border-border p-3">
                {video.thumbnailUrl ? <img className="h-16 w-28 rounded object-cover" src={video.thumbnailUrl} alt="" loading="lazy" /> : null}
                <div className="min-w-0 flex-1 text-sm">
                  <a href={video.url} target="_blank" rel="noreferrer" className="break-words font-medium underline">{video.title}</a>
                  <p className="text-xs text-muted-foreground">Published {formatLocalTime(video.publishedAt)}{video.alreadyPosted ? ' · Already posted for this alert' : ''}</p>
                </div>
              </div>
            ) : null}
            {confirmPost ? (
              <div className="space-y-2 rounded-md border border-border p-3 text-sm">
                <p>{video?.alreadyPosted ? 'Resend' : 'Post'} this video in <strong>#{list.channelName}</strong> now?</p>
                {list.roleCount > 0 ? <label className="flex items-center gap-2"><Checkbox disabled={busy} checked={ping} onCheckedChange={(checked) => setPing(checked === true)} />Ping the roles configured on this alert</label> : null}
                {video?.alreadyPosted ? <label className="flex items-center gap-2"><Checkbox disabled={busy} checked={replacePrevious} onCheckedChange={(checked) => setReplacePrevious(checked === true)} />Remove the previous post in this channel after sending</label> : null}
              </div>
            ) : (
              <div className="space-y-2 text-sm">
                <label className="flex items-center gap-2"><Checkbox disabled={busy} checked={replacePrevious} onCheckedChange={(checked) => setReplacePrevious(checked === true)} />Remove the previous test for this video in this channel</label>
                <p className="text-xs text-muted-foreground">Tests never ping roles. Manual posts don’t ping unless you choose to.</p>
              </div>
            )}
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => {
            if (!confirmPost) return onClose();
            setConfirmPost(false); setPing(false); setReplacePrevious(false); setError('');
          }}>{confirmPost ? 'Back' : 'Close'}</Button>
          {confirmPost ? <Button disabled={!video || busy} onClick={() => void send('post')}>{busy ? 'Sending…' : video?.alreadyPosted ? 'Confirm resend' : 'Confirm post'}</Button> : (
            <>
              <Button variant="outline" disabled={!video || busy} onClick={() => void send('test')}>Send test with video</Button>
              <Button disabled={!video || busy} onClick={() => { setReplacePrevious(false); setConfirmPost(true); }}>{video?.alreadyPosted ? 'Resend video' : 'Post video'}</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
