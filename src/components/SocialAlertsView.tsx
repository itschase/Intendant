import type { YouTubeUploadList, YouTubeUploadSendInput, YouTubeUploadSendResult } from '../../shared/types';
import { AdapterError } from '@/lib/data-adapter';
import { useEffect, useId, useRef, useState } from 'react';
import {
  IconAlertTriangle as AlertTriangle,
  IconBroadcast as BroadcastIcon,
  IconPlayerPause as PauseIcon,
  IconPlayerPlay as PlayIcon,
  IconPlus as Plus,
  IconRefresh as RefreshCw,
  IconSend as Send,
  IconTrash as Trash2,
} from '@tabler/icons-react';
import { buildSocialAlertDraft, readSocialAlertMessage, socialAlertPreviewVars, socialMessagePreset, withYouTubeAlertThumbnail } from '../../shared/social-alert-message';
import { validateAndRenderEmbedDraft } from '../../shared/embed-validation';
import { EmbedPreview } from '@/components/EmbedPreview';
import { Textarea } from '@/components/ui/textarea';
import type {
  PublishSenderMode,
  SocialAlertMessage,
  SocialAlertDeliveryRecord,
  SocialAlertRuleRecord,
  SocialProviderId,
  SocialWorkspaceResponse,
} from '../../shared/types';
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
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatLocalTime } from '@/lib/audit-format';

interface SocialAlertsViewProps {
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
    }>,
  ) => Promise<void>;
  onDeleteRule: (ruleId: string) => Promise<void>;
  onTestRule: (ruleId: string) => Promise<void>;
  onLoadUploads?: (ruleId: string) => Promise<YouTubeUploadList>;
  onRemoveDeliveryMessage?: (deliveryId: string) => Promise<void>;
  onSendUpload?: (ruleId: string, input: YouTubeUploadSendInput) => Promise<YouTubeUploadSendResult>;
  onCheckRuleNow: (ruleId: string) => Promise<{ ok: boolean; message: string } | null>;
}

function deliveryStatusTone(status: SocialAlertDeliveryRecord['status']): StatusTone {
  switch (status) {
    case 'sent':
    case 'edited':
      return 'success';
    case 'paused':
    case 'skipped_cooldown':
    case 'skipped_filter':
    case 'pending':
    case 'ambiguous':
    case 'rate_limited':
      return 'warning';
    case 'failed':
    case 'blocked_permissions':
    default:
      return 'danger';
  }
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
      key={`${workspace.guild.id}:${workspace.rules.length}`}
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
  onDeleteRule,
  onTestRule,
  onLoadUploads,
  onRemoveDeliveryMessage,
  onSendUpload,
  onCheckRuleNow,
}: SocialAlertsViewProps & { workspace: SocialWorkspaceResponse }) {
  const [createOpen, setCreateOpen] = useState(false);
  const [guide, setGuide] = useState<SocialProviderId | null>(null);
  const [uploadsRule, setUploadsRule] = useState<SocialAlertRuleRecord | null>(null);
  const providers = [...workspace.capabilities].sort((a, b) => Number(b.ready) - Number(a.ready));
  const initialProvider = providers.find((item) => item.ready)?.provider ?? ('youtube' as const);
  const [confirmDeleteRule, setConfirmDeleteRule] = useState<SocialAlertRuleRecord | null>(null);
  const [removeDelivery, setRemoveDelivery] = useState<SocialAlertDeliveryRecord | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const [deliveryRule, setDeliveryRule] = useState<SocialAlertRuleRecord | null>(null);
  const [editingRule, setEditingRule] = useState<SocialAlertRuleRecord | null>(null);
  const [editMessage, setEditMessage] = useState<SocialAlertMessage>(socialMessagePreset('youtube'));
  const [editError, setEditError] = useState<string | null>(null);
  const primaryChannels = workspace.availableChannels.filter((c) => !c.isThread);

  const [provider, setProvider] = useState<SocialProviderId>(initialProvider);
  const [sourceInput, setSourceInput] = useState('');
  const [ruleName, setRuleName] = useState('');
  const [channelId, setChannelId] = useState(primaryChannels[0]?.id ?? '');
  const [message, setMessage] = useState<SocialAlertMessage>(() => socialMessagePreset(initialProvider));
  const [senderMode, setSenderMode] = useState<PublishSenderMode>('bot');
  const [webhookId, setWebhookId] = useState(workspace.webhooks[0]?.id ?? 'none');
  const [senderProfileId, setSenderProfileId] = useState('none');
  const [authorFilter, setAuthorFilter] = useState('');
  const [keywordInput, setKeywordInput] = useState('');
  const [cooldownSeconds, setCooldownSeconds] = useState('300');
  const [offlineEditEnabled, setOfflineEditEnabled] = useState(true);
  const [allowRoleMentions, setAllowRoleMentions] = useState<string[]>([]);
  const [wizardError, setWizardError] = useState<string | null>(null);
  const [sourceError, setSourceError] = useState<string | null>(null);

  const selectedCapability = workspace.capabilities.find((c) => c.provider === provider);

  const filteredRules = providerFilter
    ? workspace.rules.filter((r) => r.provider === providerFilter)
    : workspace.rules;

  const filteredDeliveries = providerFilter
    ? workspace.deliveries.filter((d) => d.provider === providerFilter)
    : workspace.deliveries;

  const handleCreateSubmit = async () => {
    setWizardError(null);
    setSourceError(null);
    if (!sourceInput.trim()) {
      setSourceError(provider === 'youtube' ? 'Paste a YouTube channel link or @handle.' : 'Enter a creator handle, channel ID, or feed URL.');
      document.getElementById('rule-source')?.focus();
      return;
    }
    if (!channelId) {
      setWizardError('Select a Discord destination channel.');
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
        sourceInput: sourceInput.trim(),
        name: ruleName.trim() || undefined,
        channelId,
        channelName: ch?.name,
        message: normalized,
        senderMode,
        webhookId: senderMode === 'bot' || webhookId === 'none' ? null : webhookId,
        senderProfileId: senderProfileId === 'none' ? null : senderProfileId,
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
      if (created) onSelectRule(created.id);
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Could not create alert rule.';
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
              ? `Creator & feed alert rules for ${workspace.guild.name}, isolated per server (simulated).`
              : `Follow creators and feeds, then design and send automatic Discord alerts in ${workspace.guild.name}.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="size-3.5" aria-hidden="true" />
            <span>Create alert rule</span>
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

      {/* Active Server Rules */}
      <Card>
        <CardHeader>
          <CardTitle className="text-[18px] font-semibold">
            Server alert rules ({filteredRules.length})
          </CardTitle>
          <CardDescription className="text-sm">
            Each rule has its own message and destination in {workspace.guild.name}.
          </CardDescription>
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
              No alert rules configured for this filter yet.
            </p>
          ) : (
            filteredRules.map((rule) => {
              const isPollProvider =
                rule.provider === 'rss' ||
                rule.provider === 'github' ||
                rule.provider === 'bluesky';
              const selected = selectedRuleId === rule.id;

              return (
                <div
                  key={rule.id}
                  onClick={() => onSelectRule(rule.id)}
                  className={`space-y-3 rounded-md border p-4 transition-colors cursor-pointer ${
                    selected ? 'border-foreground bg-muted/40' : 'border-border bg-card'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <BroadcastIcon className="size-4 text-muted-foreground" aria-hidden="true" />
                        <span className="text-sm font-semibold text-foreground">{rule.name}</span>
                        <Badge variant="outline" className="text-xs">
                          {rule.provider}
                        </Badge>
                        <StatusBadge
                          tone={rule.enabled ? 'success' : 'warning'}
                          label={rule.enabled ? 'Active' : 'Paused'}
                        />
                        {rule.source.subscriptionStatus !== 'active' ? (
                          <StatusBadge
                            tone="warning"
                            label={rule.source.subscriptionStatus.replace('_', ' ')}
                          />
                        ) : null}
                      </div>
                      <p className="break-words text-xs text-muted-foreground">
                        Source: {rule.provider === 'youtube' && rule.source.canonicalUrl ? (
                          <a className="break-words font-medium text-foreground underline underline-offset-2"
                            href={rule.source.canonicalUrl} target="_blank" rel="noreferrer">{rule.source.displayName}</a>
                        ) : <span className="break-all font-mono">{rule.source.handle}</span>} · Channel:{' '}
                        <span className="font-medium text-foreground">#{rule.channelName}</span> ·
                        Message: {rule.message ? (rule.message.layout === 'card' ? 'Alert card' : 'Compact') : 'Existing layout'} · Sender:{' '}
                        {rule.senderMode.replace('_', ' ')}
                      </p>
                      {rule.provider === 'youtube' && rule.source.subscriptionStatus === 'pending' ? (
                        <a className="break-words text-xs text-muted-foreground underline underline-offset-2"
                          href={'https://www.youtube.com/xml/feeds/videos.xml?channel_id=' + encodeURIComponent(rule.source.externalId)}
                          target="_blank" rel="noreferrer">Open resolved YouTube feed URL</a>
                      ) : null}
                      <p className="text-xs text-muted-foreground tabular-nums">
                        Last received:{' '}
                        {rule.lastReceivedAt ? formatLocalTime(rule.lastReceivedAt) : 'None yet'} ·
                        Last delivered:{' '}
                        {rule.lastDeliveredAt ? formatLocalTime(rule.lastDeliveredAt) : 'None yet'}
                      </p>
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button type="button" variant="outline" size="sm" disabled={mutating}
                        onClick={() => {
                          setEditingRule(rule);
                          setEditMessage(rule.message ?? socialMessagePreset(rule.provider));
                          setEditError(null);
                        }}>
                        Edit message
                      </Button>
                      <Button type="button" variant="outline" size="sm" disabled={mutating} onClick={() => setDeliveryRule(rule)}>Edit delivery</Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={mutating}
                        onClick={() =>
                          void onUpdateRule(rule.id, { enabled: !rule.enabled })
                        }
                      >
                        {rule.enabled ? (
                          <>
                            <PauseIcon className="size-3.5" aria-hidden="true" />
                            <span>Pause</span>
                          </>
                        ) : (
                          <>
                            <PlayIcon className="size-3.5" aria-hidden="true" />
                            <span>Resume</span>
                          </>
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={mutating}
                        onClick={() => void onTestRule(rule.id)}
                      >
                        <Send className="size-3.5" aria-hidden="true" />
                        <span>Send test</span>
                      </Button>
                      {rule.provider === 'youtube' && onLoadUploads && onSendUpload ? (
                        <Button type="button" size="sm" variant="outline" onClick={() => setUploadsRule(rule)}>Recent uploads</Button>
                      ) : null}
                      {isPollProvider ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={mutating}
                          onClick={async () => {
                            const res = await onCheckRuleNow(rule.id);
                            if (res?.message) setStatusNotice(res.message);
                          }}
                        >
                          <RefreshCw className="size-3.5" aria-hidden="true" />
                          <span>Check now</span>
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Delete rule ${rule.name}`}
                        onClick={() => setConfirmDeleteRule(rule)}
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>

                  {rule.lastError ? (
                    <p className="text-xs text-[var(--status-danger-fg)]">{rule.lastError}</p>
                  ) : null}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* Delivery History */}
      <Card>
        <CardHeader>
          <CardTitle className="text-[18px] font-semibold">
            Alert delivery history
          </CardTitle>
          <CardDescription className="text-sm">
            Recent provider events evaluated for {workspace.guild.name}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {filteredDeliveries.length === 0 ? (
            <p className="text-sm text-muted-foreground">No alert deliveries recorded yet.</p>
          ) : (
            <Table className="table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-24 sm:w-32">Status</TableHead>
                  <TableHead className="hidden sm:table-cell">Rule</TableHead>
                  <TableHead>Event</TableHead>
                  <TableHead className="hidden w-36 sm:table-cell">Time</TableHead>
                  <TableHead className="w-12 text-right"><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredDeliveries.slice(0, 20).map((del) => (
                  <TableRow key={del.id}>
                    <TableCell>
                      <StatusBadge
                        tone={del.messageRemoved ? 'unknown' : deliveryStatusTone(del.status)}
                        label={del.messageRemoved ? 'Removed' : del.status.replaceAll('_', ' ')}
                      />
                      {del.isTest ? <p className="mt-1 text-xs text-muted-foreground">Test</p> : null}
                    </TableCell>
                    <TableCell className="hidden whitespace-normal break-words text-sm sm:table-cell">
                      <span className="font-medium">{del.ruleName}</span>{' '}
                      <span className="break-words text-xs text-muted-foreground">({del.provider})</span>
                    </TableCell>
                    <TableCell className="whitespace-normal break-words text-sm">
                      <p>{del.eventTitle}</p>
                      <p className="text-xs text-muted-foreground sm:hidden">{del.ruleName} · {formatLocalTime(del.createdAt)}</p>
                      {del.errorMessage ? (
                        <p className="break-words text-xs text-muted-foreground">{del.errorMessage}</p>
                      ) : null}
                    </TableCell>
                    <TableCell className="hidden text-xs text-muted-foreground tabular-nums sm:table-cell">
                      {formatLocalTime(del.createdAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      {onRemoveDeliveryMessage && del.discordMessageId && !del.messageRemoved && (del.status === 'sent' || del.status === 'edited') ? (
                        <Button size="icon-sm" variant="ghost" aria-label={'Remove Discord message: ' + del.eventTitle}
                          onClick={() => { setRemoveError(null); setRemoveDelivery(del); }}>
                          <Trash2 aria-hidden="true" />
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Provider readiness</CardTitle>
          <CardDescription>Setup status and instructions for each provider.</CardDescription>
        </CardHeader>
        <CardContent>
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
      </Card>

      <AlertDialog open={Boolean(removeDelivery)} onOpenChange={(open) => { if (!open && !removing) setRemoveDelivery(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this Discord message?</AlertDialogTitle>
            <AlertDialogDescription>
              “{removeDelivery?.eventTitle}” will be removed from Discord. The delivery record stays in Intendant.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {removeError ? <p role="alert" className="text-sm text-destructive">{removeError}</p> : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={removing} onClick={async (event) => {
              event.preventDefault();
              if (!removeDelivery || !onRemoveDeliveryMessage || removing) return;
              setRemoving(true);
              setRemoveError(null);
              try {
                await onRemoveDeliveryMessage(removeDelivery.id);
                setRemoveDelivery(null);
                setStatusNotice('Discord message removed.');
              } catch (err) {
                setRemoveError(err instanceof Error ? err.message : 'Could not remove the Discord message.');
              } finally {
                setRemoving(false);
              }
            }}>{removing ? 'Removing…' : 'Remove message'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {guide ? <ProviderHelp provider={guide} cap={providers.find((cap) => cap.provider === guide)} onClose={() => setGuide(null)} /> : null}
      {uploadsRule && onLoadUploads && onSendUpload ? (
        <RecentYouTubeUploads rule={uploadsRule} onClose={() => setUploadsRule(null)} onLoad={onLoadUploads} onSend={onSendUpload} />
      ) : null}

      {/* Create Alert Rule Wizard */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="min-w-0 overflow-y-auto p-4 sm:p-6" style={{ width: "min(42rem, calc(100vw - 2rem))", maxWidth: "calc(100vw - 2rem)", maxHeight: "calc(100dvh - 2rem)" }}>
          <DialogHeader>
            <DialogTitle>Create social alert rule</DialogTitle>
            <DialogDescription>
              Follow a creator or feed and publish matching updates to {workspace.guild.name}.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {wizardError ? (
              <p role="alert" className="text-sm text-destructive">
                {wizardError}
              </p>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-1">
                <Label htmlFor="rule-provider">Provider</Label>
                <Select
                  value={provider}
                  onValueChange={(v) => {
                    const next = v as SocialProviderId;
                    setProvider(next);
                    setMessage(socialMessagePreset(next));
                    setSourceError(null);
                  }}
                >
                  <SelectTrigger className="w-full" id="rule-provider">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {providers.map((c) => (
                      <SelectItem key={c.provider} value={c.provider} disabled={c.provider === 'kick' && !c.ready}>
                        {c.label} {!c.ready ? '(setup required)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="min-w-0 space-y-1">
                <Label htmlFor="rule-source">{provider === 'youtube' ? 'YouTube channel link or @handle' : 'Creator handle / ID / URL'}</Label>
                <Input
                  id="rule-source"
                  placeholder={selectedCapability?.sampleHandlePlaceholder}
                  value={sourceInput}
                  aria-invalid={Boolean(sourceError)}
                  aria-describedby={sourceError ? 'rule-source-error' : provider === 'youtube' ? 'rule-source-help' : undefined}
                  onChange={(e) => { setSourceInput(e.target.value); setSourceError(null); }}
                />
                {sourceError ? <p id="rule-source-error" role="alert" className="text-sm text-destructive">{sourceError}</p>
                  : provider === 'youtube' ? <p id="rule-source-help" className="text-xs text-muted-foreground">Intendant finds the channel ID for you.</p> : null}
              </div>
            </div>

            {selectedCapability ? (
              <p className="break-words text-xs text-muted-foreground">{selectedCapability.setupNote}</p>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-1">
                <Label htmlFor="rule-name">Rule label (optional)</Label>
                <Input
                  id="rule-name"
                  placeholder="Creator live announcement"
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                />
              </div>
              <div className="min-w-0 space-y-1">
                <Label htmlFor="rule-channel">Discord destination channel</Label>
                <Select value={channelId} onValueChange={setChannelId}>
                  <SelectTrigger className="w-full" id="rule-channel">
                    <SelectValue placeholder="Choose channel" />
                  </SelectTrigger>
                  <SelectContent>
                    {primaryChannels.map((ch) => (
                      <SelectItem key={ch.id} value={ch.id}>
                        #{ch.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <AlertMessageEditor provider={provider} value={message} onChange={setMessage} />
            <AlertRolePicker roles={workspace.roles} selected={allowRoleMentions} onChange={setAllowRoleMentions} />
            <details className="space-y-3 rounded-md border border-border p-3">
              <summary className="cursor-pointer text-sm font-medium">Advanced delivery settings</summary>
              <div className="min-w-0 space-y-1">
                <Label htmlFor="rule-sender-mode">Sender identity</Label>
                <Select
                  value={senderMode}
                  onValueChange={(v) => setSenderMode(v as PublishSenderMode)}
                >
                  <SelectTrigger className="w-full" id="rule-sender-mode">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="bot">Send as Intendant (bot)</SelectItem>
                    <SelectItem value="managed_webhook">Managed webhook</SelectItem>
                    <SelectItem value="existing_webhook">Verified webhook</SelectItem>
                  </SelectContent>
                </Select>
              </div>

            {senderMode !== 'bot' ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Select value={webhookId} onValueChange={setWebhookId}>
                  <SelectTrigger className="w-full" aria-label="Webhook">
                    <SelectValue placeholder="Select webhook" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Select webhook</SelectItem>
                    {workspace.webhooks.map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name} (#{w.channelName})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={senderProfileId} onValueChange={setSenderProfileId}>
                  <SelectTrigger className="w-full" aria-label="Sender profile">
                    <SelectValue placeholder="Default sender profile" />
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
            ) : null}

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
            <Button disabled={mutating} onClick={() => void handleCreateSubmit()}>
              {mutating && provider === 'youtube' ? 'Finding channel…' : 'Save alert rule'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {deliveryRule ? (
        <EditAlertDelivery rule={deliveryRule} workspace={workspace} mutating={mutating}
          onClose={() => setDeliveryRule(null)} onSave={onUpdateRule} />
      ) : null}

      <Dialog open={Boolean(editingRule)} onOpenChange={(open) => { if (!open) setEditingRule(null); }}>
        <DialogContent className="min-w-0 overflow-y-auto p-4 sm:p-6" style={{ width: "min(42rem, calc(100vw - 2rem))", maxWidth: "calc(100vw - 2rem)", maxHeight: "calc(100dvh - 2rem)" }}>
          <DialogHeader>
            <DialogTitle>Edit alert message</DialogTitle>
            <DialogDescription>
              Changes apply to future alerts for {editingRule?.name}. Nothing is posted when you save.
              {!editingRule?.message ? ' Saving will replace the older layout with the one shown below.' : ''}
            </DialogDescription>
          </DialogHeader>
          {editingRule ? <AlertMessageEditor provider={editingRule.provider} value={editMessage} onChange={setEditMessage} /> : null}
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
            <AlertDialogTitle>Delete alert rule?</AlertDialogTitle>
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
              Delete rule
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function AlertMessageEditor({ provider, value, onChange }: {
  provider: SocialProviderId;
  value: SocialAlertMessage;
  onChange: (next: SocialAlertMessage) => void;
}) {
  const editorId = useId();
  const [width, setWidth] = useState<'desktop' | 'mobile'>('desktop');
  const variables = socialAlertPreviewVars(provider);
  const draft = buildSocialAlertDraft(value);
  const validation = validateAndRenderEmbedDraft({
    messageMode: 'components_v2', draft: provider === 'youtube'
      ? withYouTubeAlertThumbnail(draft, variables['media.thumbnail_url'], variables['event.title']) : draft,
    variables,
  });
  const set = (patch: Partial<SocialAlertMessage>) => onChange({ ...value, ...patch });

  return (
    <fieldset className="min-w-0 space-y-3 rounded-md border border-border p-3">
      <legend className="px-1 text-sm font-medium">Alert message</legend>
      <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={editorId + '-layout'}>Layout preset</Label>
          <Select value={value.layout} onValueChange={(layout) => set({ layout: layout === 'compact' ? 'compact' : 'card' })}>
            <SelectTrigger id={editorId + '-layout'} className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent position="popper" align="start">
              <SelectItem value="card">Alert card</SelectItem>
              <SelectItem value="compact">Compact update</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button className="justify-self-start" type="button" variant="outline"
          onClick={() => onChange(socialMessagePreset(provider, value.layout))}>Reset to provider preset</Button>
      </div>
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor={editorId + '-heading'}>Heading</Label>
        <Input id={editorId + '-heading'} value={value.title} maxLength={250} onChange={(e) => set({ title: e.target.value })} />
      </div>
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor={editorId + '-body'}>Message text</Label>
        <Textarea id={editorId + '-body'} aria-describedby={editorId + '-variables'} value={value.body} maxLength={3000} rows={3}
          onChange={(e) => set({ body: e.target.value })} />
        <p id={editorId + '-variables'} className="break-words text-xs text-muted-foreground">
          {'Use {{author.name}}, {{source.name}}, or {{event.title}} to fill in each alert automatically.'}
        </p>
      </div>
      <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={editorId + '-link'}>Link button label (optional)</Label>
          <Input id={editorId + '-link'} maxLength={80} value={value.linkLabel} onChange={(e) => set({ linkLabel: e.target.value })} />
        </div>
        {value.layout === 'card' ? (
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor={editorId + '-accent'}>Card accent</Label>
            <Input id={editorId + '-accent'} type="color" className="block w-full cursor-pointer px-2 py-1" value={value.accentColor}
              onChange={(e) => set({ accentColor: e.target.value })} />
          </div>
        ) : null}
      </div>
      {provider === 'youtube' ? (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={value.showThumbnail ?? value.layout === 'card'} onCheckedChange={(checked) => set({ showThumbnail: checked === true })} />
          Show video thumbnail
        </label>
      ) : null}
      <EmbedPreview messageMode="components_v2" validation={validation} senderName="Intendant"
        previewWidth={width} onPreviewWidthChange={setWidth} />
    </fieldset>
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

function EditAlertDelivery({ rule, workspace, mutating, onClose, onSave }: {
  rule: SocialAlertRuleRecord;
  workspace: SocialWorkspaceResponse;
  mutating: boolean;
  onClose: () => void;
  onSave: SocialAlertsViewProps['onUpdateRule'];
}) {
  const [channelId, setChannelId] = useState(rule.channelId);
  const [roles, setRoles] = useState(rule.allowRoleMentions.slice(0, 10));
  const [sender, setSender] = useState(rule.senderMode === 'bot' ? 'bot' : rule.webhookId ?? 'bot');
  const [error, setError] = useState<string | null>(null);
  const channels = workspace.availableChannels.filter((channel) => !channel.isThread);
  const webhooks = workspace.webhooks.filter((hook) => hook.status === 'active' && hook.channelId === channelId);
  const selectedHook = webhooks.find((hook) => hook.id === sender);
  const selectedChannel = channels.find((channel) => channel.id === channelId);
  const currentMissing = !channels.some((channel) => channel.id === rule.channelId);
  const valid = (channelId === rule.channelId || !!selectedChannel) && (sender === 'bot' || !!selectedHook || (sender === rule.webhookId && channelId === rule.channelId));
  async function save() {
    if (!valid) return;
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
      await onSave(rule.id, patch);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save alert delivery.');
    }
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="min-w-0 overflow-y-auto" style={{ width: 'min(28rem, calc(100vw - 2rem))', maxWidth: 'calc(100vw - 2rem)', maxHeight: 'calc(100dvh - 2rem)' }}>
        <DialogHeader>
          <DialogTitle>Edit alert delivery</DialogTitle>
          <DialogDescription>Change where future alerts for {rule.name} go and who gets pinged. Already posted messages stay where they are.</DialogDescription>
        </DialogHeader>
        <div className="min-w-0 space-y-3">
          <div className="min-w-0 space-y-1">
            <Label htmlFor="edit-alert-channel">Discord destination channel</Label>
            <Select value={channelId} onValueChange={(next) => { setChannelId(next); setError(null); }}>
              <SelectTrigger className="w-full" id="edit-alert-channel"><SelectValue /></SelectTrigger>
              <SelectContent>
                {currentMissing ? <SelectItem value={rule.channelId}>#{rule.channelName} (current)</SelectItem> : null}
                {channels.map((channel) => <SelectItem key={channel.id} value={channel.id}>#{channel.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-0 space-y-1">
            <Label htmlFor="edit-alert-sender">Sender</Label>
            <Select value={sender} onValueChange={setSender}>
              <SelectTrigger className="w-full" id="edit-alert-sender"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="bot">Send as Intendant (bot)</SelectItem>
                {sender !== 'bot' && !selectedHook ? <SelectItem value={sender} disabled>Previous webhook</SelectItem> : null}
                {webhooks.map((hook) => <SelectItem key={hook.id} value={hook.id}>{hook.name}</SelectItem>)}
              </SelectContent>
            </Select>
            {sender !== 'bot' && !selectedHook && channelId !== rule.channelId ? (
              <p className="text-xs text-muted-foreground">Choose a webhook for this channel or send as Intendant.</p>
            ) : null}
            {sender !== 'bot' && roles.length ? (
              <p className="text-xs text-muted-foreground">For reliable pings to roles that aren’t mentionable by everyone, use Intendant as the sender.</p>
            ) : null}
          </div>
          <AlertRolePicker roles={workspace.roles} selected={roles} onChange={setRoles} />
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={mutating || !valid} onClick={() => void save()}>Save delivery</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const providerSteps: Record<SocialProviderId, string[]> = {
  youtube: [
    'In Cloudflare, add YOUTUBE_PUBSUB_SECRET as a runtime secret on Intendant. No YouTube API key or Google login is needed for this feed.',
    'Create a YouTube rule with the channel link or @handle, then choose a Discord channel. Save the rule before registering its feed.',
    'For automatic push alerts, open the Google PubSubHubbub hub. Use the feed URL shown on the saved rule as Topic URL, set Mode to Subscribe, and enter the same HMAC secret. Use the callback below.',
    'Use Subscriber Diagnostics in Google’s hub to confirm the subscription and check when it expires. Renew it before expiration.',
    'Recent uploads can be tested or manually posted from a saved rule without waiting for push setup. Tests do not ping roles.',
  ],
  twitch: [
    'Create a Confidential app in the Twitch Developer Console. Stream alerts do not use a Twitch login redirect.',
    'Add TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET, and TWITCH_EVENTSUB_SECRET to Intendant’s Worker. Create a rule for the broadcaster’s Twitch login.',
    'Register stream.online using Twitch EventSub with webhook transport and the same signing secret. Add stream.offline too if you want the live message updated when the stream ends.',
  ],
  rss: ['Paste the public RSS or Atom feed URL and choose a Discord channel. No credentials needed.', 'Save, then use Send test to verify Discord or Check now to look for feed items. Check now can post matching real items.'],
  github: ['Enter owner/repository or paste a public GitHub repository link. The rule watches published releases, not every commit.', 'Save and use Send test to check Discord. Check now can post matching releases.'],
  bluesky: ['Enter a public Bluesky handle, such as creator.bsky.social.', 'Save and use Send test to check Discord. Check now can post matching updates.'],
  kick: ['Kick does not currently deliver alerts in Intendant. It is disabled for new rules until webhook delivery is implemented.'],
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
              <SelectContent className="max-w-[min(30rem,calc(100vw-2rem))]">
                {list.videos.map((item) => <SelectItem key={item.id} value={item.id}>{item.title}{item.alreadyPosted ? ' (posted)' : ''}</SelectItem>)}
              </SelectContent>
            </Select>
            {video ? (
              <div className="flex flex-wrap items-start gap-3 rounded-md border border-border p-3">
                {video.thumbnailUrl ? <img className="h-16 w-28 rounded object-cover" src={video.thumbnailUrl} alt="" loading="lazy" /> : null}
                <div className="min-w-0 flex-1 text-sm">
                  <a href={video.url} target="_blank" rel="noreferrer" className="break-words font-medium underline">{video.title}</a>
                  <p className="text-xs text-muted-foreground">Published {formatLocalTime(video.publishedAt)}{video.alreadyPosted ? ' · Already posted for this rule' : ''}</p>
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
