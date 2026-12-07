import { useState } from 'react';
import {
  IconAlertTriangle as AlertTriangle,
  IconBell as Bell,
  IconCheck as Check,
  IconChecks as CheckCheck,
  IconInbox as Inbox,
  IconRefresh as RefreshCw,
  IconRotate as RotateCcw,
  IconSend as Send,
  IconShieldExclamation as ShieldAlert,
} from '@tabler/icons-react';
import type {
  GuildRoleItem,
  IssueSeverity,
  NotificationCadence,
  NotificationDeliveryRecord,
  NotificationPreferences,
  NotificationsWorkspaceResponse,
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
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatLocalTime } from '@/lib/audit-format';
import type { NotificationsSubTab } from '@/lib/routing';

interface NotificationsViewProps {
  workspace: NotificationsWorkspaceResponse | null;
  loading: boolean;
  error: string | null;
  roles?: GuildRoleItem[];
  subTab: NotificationsSubTab;
  unreadOnly: boolean;
  isFixture: boolean;
  savingPrefs: boolean;
  sendingCategory: 'test' | 'digest' | null;
  actionError?: string | null;
  onSubTabChange: (tab: NotificationsSubTab) => void;
  onUnreadOnlyChange: (unread: boolean) => void;
  onRefresh: () => void;
  onMarkRead: (notificationId: string) => void;
  onUpdatePreferences: (patch: Partial<NotificationPreferences>) => Promise<void> | void;
  onSendNotification: (
    category: 'test' | 'digest',
    payload?: {
      channelId?: string;
      reconcileAction?: 'mark_confirmed' | 'retry_after_reconcile';
      reconcileDeliveryId?: string;
    },
  ) => Promise<void> | void;
  onOpenIssue?: (issueId: string) => void;
  onOpenAudit?: (auditId: string) => void;
}

const KNOWN_RULES: Array<{ key: string; label: string }> = [
  { key: 'missing-administrator', label: 'Administrator permission missing or unverified' },
  { key: 'bot-role-not-first', label: 'Roles positioned above Intendant' },
  { key: 'bot-role-unverified', label: 'Role hierarchy could not be inspected' },
  { key: 'diagnostics-disabled', label: 'Diagnostics module disabled' },
];

const SEVERITY_OPTIONS: Array<{ key: IssueSeverity; label: string; tone: StatusTone }> = [
  { key: 'error', label: 'Action needed (errors)', tone: 'danger' },
  { key: 'warning', label: 'Needs attention (warnings)', tone: 'warning' },
  { key: 'unknown', label: 'Unverified / unknown checks', tone: 'unknown' },
];

const CADENCE_OPTIONS: Array<{ value: NotificationCadence; label: string; description: string }> = [
  {
    value: 'realtime',
    label: 'Immediate urgent alerts + digests',
    description: 'Send urgent alerts when enabled and verified with Administrator, plus manual or scheduled digests.',
  },
  {
    value: 'daily',
    label: 'Daily digest cadence',
    description: 'Collect findings into a compact summary for staff review.',
  },
  {
    value: 'weekly',
    label: 'Weekly digest cadence',
    description: 'Summarize active and unresolved findings once per week.',
  },
  {
    value: 'disabled',
    label: 'Notifications paused',
    description: 'Stop automated urgent alerts while keeping in-app history intact.',
  },
];

function categoryLabel(cat: NotificationsWorkspaceResponse['inbox'][number]['category']): string {
  switch (cat) {
    case 'urgent_change':
      return 'Urgent change';
    case 'issue_finding':
      return 'Issue finding';
    case 'digest':
      return 'Digest';
    case 'system':
    default:
      return 'System';
  }
}

function severityMeta(sev: IssueSeverity): { tone: StatusTone; label: string } {
  switch (sev) {
    case 'error':
      return { tone: 'danger', label: 'Action needed' };
    case 'warning':
      return { tone: 'warning', label: 'Needs attention' };
    case 'unknown':
    default:
      return { tone: 'unknown', label: 'Unverified' };
  }
}

function deliveryStatusMeta(status: NotificationDeliveryRecord['status']): {
  tone: StatusTone;
  label: string;
} {
  switch (status) {
    case 'sent':
      return { tone: 'success', label: 'Sent' };
    case 'ambiguous':
      return { tone: 'warning', label: 'Needs reconciliation' };
    case 'rate_limited':
      return { tone: 'warning', label: 'Rate limited' };
    case 'blocked_disabled':
      return { tone: 'unknown', label: 'Blocked (disabled)' };
    case 'blocked_permissions':
      return { tone: 'danger', label: 'Blocked (permissions)' };
    case 'failed':
      return { tone: 'danger', label: 'Failed' };
    case 'pending':
    default:
      return { tone: 'unknown', label: 'Pending' };
  }
}

export function NotificationsView(props: NotificationsViewProps) {
  const { workspace, loading, error, onRefresh } = props;

  if (loading && !workspace) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-10 w-80" />
        <Skeleton className="h-44 w-full" />
      </div>
    );
  }

  if (error && !workspace) {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="size-4" aria-hidden="true" />
        <AlertTitle>Could not load notifications</AlertTitle>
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

  const prefs = workspace.preferences;
  return (
    <NotificationsViewBody
      key={`${prefs.guildId}:${prefs.updatedAt}:${prefs.staffChannelId ?? ''}:${prefs.staffChannelEnabled}`}
      {...props}
      workspace={workspace}
    />
  );
}

function NotificationsViewBody({
  workspace,
  loading,
  roles,
  subTab,
  unreadOnly,
  isFixture,
  savingPrefs,
  sendingCategory,
  actionError,
  onSubTabChange,
  onUnreadOnlyChange,
  onRefresh,
  onMarkRead,
  onUpdatePreferences,
  onSendNotification,
  onOpenIssue,
  onOpenAudit,
}: NotificationsViewProps & { workspace: NotificationsWorkspaceResponse }) {
  const prefs = workspace.preferences;

  const [draftChannelId, setDraftChannelId] = useState<string>(prefs.staffChannelId ?? '');
  const [draftChannelEnabled, setDraftChannelEnabled] = useState<boolean>(prefs.staffChannelEnabled);
  const [draftAllowedRoles, setDraftAllowedRoles] = useState<string[]>(prefs.allowRoleMentions);
  const [draftSeverities, setDraftSeverities] = useState<IssueSeverity[]>(prefs.enabledSeverities);
  const [draftMutedRules, setDraftMutedRules] = useState<string[]>(prefs.mutedRules);
  const [draftCadence, setDraftCadence] = useState<NotificationCadence>(prefs.cadence);
  const [draftQuietStart, setDraftQuietStart] = useState<string>(prefs.quietHoursStart ?? '');
  const [draftQuietEnd, setDraftQuietEnd] = useState<string>(prefs.quietHoursEnd ?? '');
  const [draftUrgentAlerts, setDraftUrgentAlerts] = useState<boolean>(prefs.urgentAlertsEnabled);
  const [rollbackOpen, setRollbackOpen] = useState(false);

  const visibleInbox = unreadOnly
    ? workspace.inbox.filter((item) => item.readAt === null)
    : workspace.inbox;

  const selectedChannelOption = workspace.availableChannels.find(
    (c) => c.id === draftChannelId,
  );
  const selectableRoles = (roles ?? []).filter((r) => !r.isEveryone);
  const activeChannelBlocked =
    selectedChannelOption && !selectedChannelOption.botCanSend;

  const handleSaveChannelConfig = () => {
    const channelObj = workspace.availableChannels.find((c) => c.id === draftChannelId);
    void onUpdatePreferences({
      staffChannelId: draftChannelId || null,
      staffChannelName: channelObj?.name ?? (draftChannelId ? prefs.staffChannelName : null),
      staffChannelEnabled: draftChannelEnabled,
      allowRoleMentions: draftAllowedRoles,
    });
  };

  const handleSaveGeneralPrefs = () => {
    void onUpdatePreferences({
      enabledSeverities: draftSeverities,
      mutedRules: draftMutedRules,
      cadence: draftCadence,
      quietHoursStart: draftQuietStart.trim() || null,
      quietHoursEnd: draftQuietEnd.trim() || null,
      urgentAlertsEnabled: draftUrgentAlerts,
    });
  };

  const toggleSeverity = (sev: IssueSeverity, checked: boolean) => {
    setDraftSeverities((prev) =>
      checked
        ? Array.from(new Set([...prev, sev]))
        : prev.filter((item) => item !== sev),
    );
  };

  const toggleMutedRule = (ruleKey: string, muted: boolean) => {
    setDraftMutedRules((prev) =>
      muted
        ? Array.from(new Set([...prev, ruleKey]))
        : prev.filter((item) => item !== ruleKey),
    );
  };

  const toggleAllowedRole = (roleId: string, checked: boolean) => {
    setDraftAllowedRoles((prev) =>
      checked
        ? Array.from(new Set([...prev, roleId]))
        : prev.filter((id) => id !== roleId),
    );
  };

  const canAttemptSend =
    prefs.staffChannelEnabled &&
    Boolean(prefs.staffChannelId) &&
    sendingCategory === null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-[28px] leading-[1.2] font-semibold text-foreground sm:text-[32px]">
            Notifications
          </h1>
          <p className="text-sm font-normal leading-relaxed text-muted-foreground">
            {isFixture
              ? `Simulated inbox, staff-channel delivery controls, and alert preferences for ${workspace.guild.name}.`
              : `In-app manager alerts and opt-in Discord staff-channel delivery for ${workspace.guild.name}.`}
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCw
            className={`size-3.5 ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </Button>
      </div>

      {actionError ? (
        <Alert variant="destructive">
          <AlertTitle className="text-sm font-medium">Action failed</AlertTitle>
          <AlertDescription className="text-sm">{actionError}</AlertDescription>
        </Alert>
      ) : null}

      <Tabs
        value={subTab}
        onValueChange={(value) => onSubTabChange(value as NotificationsSubTab)}
      >
        <TabsList>
          <TabsTrigger value="inbox">
            Inbox {workspace.unreadCount > 0 ? `(${workspace.unreadCount})` : ''}
          </TabsTrigger>
          <TabsTrigger value="delivery">Delivery &amp; Channel</TabsTrigger>
          <TabsTrigger value="preferences">Preferences</TabsTrigger>
        </TabsList>

        <TabsContent value="inbox" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant={!unreadOnly ? 'secondary' : 'outline'}
                size="sm"
                onClick={() => onUnreadOnlyChange(false)}
              >
                All ({workspace.inbox.length})
              </Button>
              <Button
                type="button"
                variant={unreadOnly ? 'secondary' : 'outline'}
                size="sm"
                onClick={() => onUnreadOnlyChange(true)}
              >
                Unread ({workspace.unreadCount})
              </Button>
            </div>

            {workspace.unreadCount > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onMarkRead('all')}
              >
                <CheckCheck className="size-3.5" aria-hidden="true" />
                <span>Mark all read</span>
              </Button>
            ) : null}
          </div>

          {visibleInbox.length === 0 ? (
            <Empty className="border bg-card py-10">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Inbox aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>
                  {unreadOnly ? 'No unread notifications' : 'No manager notifications yet'}
                </EmptyTitle>
                <EmptyDescription>
                  {unreadOnly
                    ? 'Switch to All to review previously acknowledged items.'
                    : 'Findings, permission transitions, and diagnostic summaries appear here when checks run.'}
                </EmptyDescription>
              </EmptyHeader>
              {unreadOnly ? (
                <EmptyContent>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onUnreadOnlyChange(false)}
                  >
                    Show all notifications
                  </Button>
                </EmptyContent>
              ) : null}
            </Empty>
          ) : (
            <div className="space-y-3">
              {visibleInbox.map((item) => {
                const sev = severityMeta(item.severity);
                return (
                  <Card
                    key={item.id}
                    className={item.readAt === null ? 'border-border bg-card' : 'bg-card/70'}
                  >
                    <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge tone={sev.tone} label={sev.label} />
                          <Badge variant="outline" className="text-xs font-medium">
                            {categoryLabel(item.category)}
                          </Badge>
                          {item.readAt === null ? (
                            <Badge variant="secondary" className="text-xs font-medium">
                              Unread
                            </Badge>
                          ) : null}
                          <span className="text-[13px] text-muted-foreground tabular-nums">
                            {formatLocalTime(item.createdAt)}
                          </span>
                        </div>
                        <p className="text-sm font-medium text-foreground">{item.title}</p>
                        <p className="text-sm font-normal leading-relaxed text-muted-foreground">
                          {item.summary}
                        </p>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {item.issueId && onOpenIssue ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onOpenIssue(item.issueId!)}
                          >
                            Inspect issue
                          </Button>
                        ) : null}
                        {item.auditEventId && onOpenAudit ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onOpenAudit(item.auditEventId!)}
                          >
                            View audit
                          </Button>
                        ) : null}
                        {item.readAt === null ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => onMarkRead(item.id)}
                          >
                            <Check className="size-3.5" aria-hidden="true" />
                            <span>Mark read</span>
                          </Button>
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="delivery" className="mt-4 space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="text-[18px] leading-[1.35] font-semibold">
                Staff-channel delivery
              </CardTitle>
              <CardDescription className="text-sm">
                Delivery to Discord is strictly opt-in. Choose one staff text channel and optionally allow specific non-@everyone roles.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {workspace.channelsStatus !== 'available' ? (
                <Alert>
                  <AlertTitle className="text-sm font-medium">
                    Channel list {workspace.channelsStatus === 'not_installed' ? 'unavailable before install' : 'unavailable'}
                  </AlertTitle>
                  <AlertDescription className="text-sm text-muted-foreground">
                    {workspace.channelsNote}
                  </AlertDescription>
                </Alert>
              ) : null}

              <div className="flex items-start gap-3">
                <Checkbox
                  id="staff-channel-enabled"
                  checked={draftChannelEnabled}
                  onCheckedChange={(checked) => setDraftChannelEnabled(checked === true)}
                />
                <div className="space-y-0.5">
                  <label
                    htmlFor="staff-channel-enabled"
                    className="text-sm font-medium text-foreground cursor-pointer"
                  >
                    Enable Discord staff-channel delivery
                  </label>
                  <p className="text-sm text-muted-foreground">
                    When disabled, test sends, digests, and automated alerts are blocked server-side and recorded in the delivery log.
                  </p>
                </div>
              </div>

              <div className="space-y-2 max-w-md">
                <label
                  htmlFor="staff-channel-select"
                  className="text-sm font-medium text-foreground"
                >
                  Target staff channel
                </label>
                <Select
                  value={draftChannelId || '__none__'}
                  onValueChange={(value) =>
                    setDraftChannelId(value === '__none__' ? '' : value)
                  }
                >
                  <SelectTrigger id="staff-channel-select" className="w-full">
                    <SelectValue placeholder="Select a text channel" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">No channel selected</SelectItem>
                    {workspace.availableChannels.map((ch) => (
                      <SelectItem key={ch.id} value={ch.id}>
                        #{ch.name}
                        {!ch.botCanSend ? ' (missing send permission)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {activeChannelBlocked ? (
                  <p className="text-sm text-destructive">
                    Intendant does not currently have View Channel and Send Messages permissions in #{selectedChannelOption?.name}.
                  </p>
                ) : null}
              </div>

              <div className="space-y-2">
                <p className="text-sm font-medium text-foreground">
                  Allowed role pings (optional)
                </p>
                <p className="text-sm text-muted-foreground">
                  Broadcast mentions (<code className="font-mono text-[13px]">@everyone</code>, <code className="font-mono text-[13px]">@here</code>) and arbitrary user pings are always blocked via Discord <code className="font-mono text-[13px]">allowed_mentions</code>.
                </p>
                {selectableRoles.length > 0 ? (
                  <div className="grid gap-2 pt-1 sm:grid-cols-2">
                    {selectableRoles.map((role) => (
                      <label
                        key={role.id}
                        className="flex items-center gap-2 rounded-md border border-border bg-background/50 px-3 py-2 text-sm cursor-pointer"
                      >
                        <Checkbox
                          checked={draftAllowedRoles.includes(role.id)}
                          onCheckedChange={(checked) =>
                            toggleAllowedRole(role.id, checked === true)
                          }
                        />
                        <span className="truncate font-medium text-foreground">
                          {role.name}
                        </span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {draftAllowedRoles.length > 0
                      ? `${draftAllowedRoles.length} role(s) currently allowlisted.`
                      : 'No role mentions selected. Open Roles & Permissions to load server roles if needed.'}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  disabled={savingPrefs}
                  onClick={handleSaveChannelConfig}
                >
                  {savingPrefs ? 'Saving...' : 'Save delivery settings'}
                </Button>
                {prefs.staffChannelEnabled ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={savingPrefs}
                    onClick={() => setRollbackOpen(true)}
                  >
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    <span>Rollback &amp; disable delivery</span>
                  </Button>
                ) : null}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-[18px] leading-[1.35] font-semibold">
                Digest preview &amp; manual sends
              </CardTitle>
              <CardDescription className="text-sm">
                Preview the message payload sent to Discord and trigger a test or digest message.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-md border border-border bg-muted/40 p-3.5 space-y-1.5">
                <p className="text-sm font-medium text-foreground">
                  {workspace.digestPreview.headline}
                </p>
                {workspace.digestPreview.bodyLines.map((line, index) => (
                  <p key={index} className="text-sm text-muted-foreground">
                    {line}
                  </p>
                ))}
                <p className="font-mono text-[13px] text-muted-foreground break-all pt-1">
                  {workspace.digestPreview.linkUrl}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!canAttemptSend}
                  onClick={() =>
                    void onSendNotification('test', {
                      channelId: prefs.staffChannelId ?? undefined,
                    })
                  }
                >
                  <Send className="size-3.5" aria-hidden="true" />
                  <span>
                    {sendingCategory === 'test' ? 'Sending test...' : 'Send test notification'}
                  </span>
                </Button>

                <Button
                  type="button"
                  size="sm"
                  disabled={!canAttemptSend}
                  onClick={() =>
                    void onSendNotification('digest', {
                      channelId: prefs.staffChannelId ?? undefined,
                    })
                  }
                >
                  <Bell className="size-3.5" aria-hidden="true" />
                  <span>
                    {sendingCategory === 'digest' ? 'Sending digest...' : 'Send digest now'}
                  </span>
                </Button>
              </div>

              {!prefs.staffChannelEnabled || !prefs.staffChannelId ? (
                <p className="text-sm text-muted-foreground">
                  Enable staff-channel delivery and save a target channel above before sending to Discord.
                </p>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-[18px] leading-[1.35] font-semibold">
                Delivery log
              </CardTitle>
              <CardDescription className="text-sm">
                Server-recorded delivery attempts, rate limits, and any ambiguous outcomes requiring reconciliation.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {workspace.deliveries.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No delivery attempts recorded for this server yet.
                </p>
              ) : (
                <div className="rounded-md border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Time</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Destination</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Details</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {workspace.deliveries.map((del) => {
                        const meta = deliveryStatusMeta(del.status);
                        return (
                          <TableRow key={del.id}>
                            <TableCell className="whitespace-nowrap text-sm tabular-nums text-muted-foreground">
                              {formatLocalTime(del.createdAt)}
                            </TableCell>
                            <TableCell className="text-sm font-medium capitalize">
                              {del.category.replace('_', ' ')}
                            </TableCell>
                            <TableCell className="text-sm text-muted-foreground">
                              {del.destinationLabel}
                            </TableCell>
                            <TableCell>
                              <StatusBadge tone={meta.tone} label={meta.label} />
                            </TableCell>
                            <TableCell className="space-y-1.5 text-sm">
                              <p className="text-muted-foreground">
                                {del.errorMessage ?? del.payloadSummary}
                              </p>
                              {del.providerMessageId ? (
                                <p className="font-mono text-[13px] text-muted-foreground">
                                  Message {del.providerMessageId}
                                </p>
                              ) : null}
                              {del.status === 'ambiguous' ? (
                                <div className="flex flex-wrap gap-2 pt-1">
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={sendingCategory !== null}
                                    onClick={() =>
                                      void onSendNotification('test', {
                                        reconcileAction: 'mark_confirmed',
                                        reconcileDeliveryId: del.id,
                                      })
                                    }
                                  >
                                    Mark confirmed
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={sendingCategory !== null}
                                    onClick={() =>
                                      void onSendNotification('test', {
                                        reconcileAction: 'retry_after_reconcile',
                                        reconcileDeliveryId: del.id,
                                      })
                                    }
                                  >
                                    Retry after reconcile
                                  </Button>
                                </div>
                              ) : null}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}

              <Separator className="my-4" />
              <div className="flex items-start gap-2.5 text-sm text-muted-foreground">
                <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <p>{workspace.dmSupportNote}</p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="preferences" className="mt-4 space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="text-[18px] leading-[1.35] font-semibold">
                Severity &amp; check filtering
              </CardTitle>
              <CardDescription className="text-sm">
                Choose which diagnostic severities and checks generate manager notifications for this server.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="space-y-2.5">
                <p className="text-sm font-medium text-foreground">Enabled severities</p>
                <div className="space-y-2">
                  {SEVERITY_OPTIONS.map((opt) => (
                    <label
                      key={opt.key}
                      className="flex items-center gap-2.5 text-sm cursor-pointer"
                    >
                      <Checkbox
                        checked={draftSeverities.includes(opt.key)}
                        onCheckedChange={(checked) =>
                          toggleSeverity(opt.key, checked === true)
                        }
                      />
                      <span className="text-foreground">{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <Separator />

              <div className="space-y-2.5">
                <p className="text-sm font-medium text-foreground">Muted checks</p>
                <div className="space-y-2">
                  {KNOWN_RULES.map((rule) => (
                    <label
                      key={rule.key}
                      className="flex items-center gap-2.5 text-sm cursor-pointer"
                    >
                      <Checkbox
                        checked={draftMutedRules.includes(rule.key)}
                        onCheckedChange={(checked) =>
                          toggleMutedRule(rule.key, checked === true)
                        }
                      />
                      <span className="text-foreground">{rule.label}</span>
                      <span className="font-mono text-[13px] text-muted-foreground">
                        ({rule.key})
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-[18px] leading-[1.35] font-semibold">
                Cadence &amp; quiet hours
              </CardTitle>
              <CardDescription className="text-sm">
                Control alert frequency and UTC quiet hours when automated staff-channel sends are suppressed.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <RadioGroup
                value={draftCadence}
                onValueChange={(value) => setDraftCadence(value as NotificationCadence)}
              >
                {CADENCE_OPTIONS.map((opt) => (
                  <label
                    key={opt.value}
                    className="flex items-start gap-3 rounded-md border border-border p-3 cursor-pointer"
                  >
                    <RadioGroupItem value={opt.value} className="mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="text-sm font-medium text-foreground">{opt.label}</p>
                      <p className="text-sm text-muted-foreground">{opt.description}</p>
                    </div>
                  </label>
                ))}
              </RadioGroup>

              <div className="grid gap-4 sm:grid-cols-2 max-w-md">
                <div className="space-y-1.5">
                  <label htmlFor="quiet-hours-start" className="text-sm font-medium">
                    Quiet hours start (UTC)
                  </label>
                  <Input
                    id="quiet-hours-start"
                    placeholder="22:00"
                    value={draftQuietStart}
                    onChange={(e) => setDraftQuietStart(e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="quiet-hours-end" className="text-sm font-medium">
                    Quiet hours end (UTC)
                  </label>
                  <Input
                    id="quiet-hours-end"
                    placeholder="07:00"
                    value={draftQuietEnd}
                    onChange={(e) => setDraftQuietEnd(e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-sm cursor-pointer">
                <Checkbox
                  checked={draftUrgentAlerts}
                  onCheckedChange={(checked) => setDraftUrgentAlerts(checked === true)}
                />
                <div className="space-y-0.5">
                  <span className="font-medium text-foreground">
                    Allow urgent alerts for critical permission changes
                  </span>
                  <p className="text-muted-foreground">
                    Only triggers during verified state transitions when staff-channel delivery is enabled and outside quiet hours.
                  </p>
                </div>
              </label>

              <div className="flex items-center gap-3">
                <Button
                  type="button"
                  size="sm"
                  disabled={savingPrefs}
                  onClick={handleSaveGeneralPrefs}
                >
                  {savingPrefs ? 'Saving preferences...' : 'Save preferences'}
                </Button>
                <span className="text-sm text-muted-foreground tabular-nums">
                  Last saved {formatLocalTime(prefs.updatedAt)}
                </span>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <AlertDialog open={rollbackOpen} onOpenChange={setRollbackOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disable Discord staff-channel delivery?</AlertDialogTitle>
            <AlertDialogDescription>
              Intendant will immediately stop sending messages to Discord for {workspace.guild.name}. In-app notifications and delivery history are preserved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setRollbackOpen(false);
                void onUpdatePreferences({ staffChannelEnabled: false });
              }}
            >
              Disable delivery
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
