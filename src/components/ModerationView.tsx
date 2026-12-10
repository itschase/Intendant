import { useEffect, useId, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  IconAlertTriangle as AlertTriangle,
  IconGavel as Gavel,
  IconRefresh as RefreshCw,
  IconSearch as Search,
  IconShieldCheck as ShieldCheck,
} from '@tabler/icons-react';
import {
  formatModerationDuration,
  moderationActionLabel,
  normalizeModerationReason,
  type ModerationAction,
  type ModerationCaseRecord,
  type ModerationDmStatus,
  type ModerationWorkspaceResponse,
} from '../../shared/moderation';
import { DiscordChannelPicker } from '@/components/DiscordChannelPicker';
import { SearchableOptionPicker } from '@/components/DiscordRolePicker';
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
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { formatLocalTime } from '@/lib/audit-format';
import type { ModerationClient } from '@/lib/moderation-client';
import type { ModerationActionFilter } from '@/lib/routing';

interface ModerationViewProps {
  guildId: string;
  client: ModerationClient;
  initialActionFilter?: ModerationActionFilter;
  initialSearchQuery?: string;
  initialTargetUserId?: string;
  onFiltersChange?: (next: { action?: ModerationActionFilter; q?: string; target?: string }) => void;
}

const TIMEOUT_PRESETS = [
  { value: '5', label: '5 minutes' },
  { value: '15', label: '15 minutes' },
  { value: '60', label: '1 hour' },
  { value: '360', label: '6 hours' },
  { value: '1440', label: '24 hours' },
  { value: '10080', label: '7 days' },
] as const;

function actionTone(action: ModerationAction, active: boolean): StatusTone {
  if (!active && (action === 'warn' || action === 'timeout' || action === 'ban')) return 'unknown';
  switch (action) {
    case 'warn':
      return 'warning';
    case 'timeout':
    case 'kick':
    case 'ban':
      return 'danger';
    case 'untimeout':
    case 'unban':
      return 'success';
  }
}

function dmStatusText(status: ModerationDmStatus): string {
  switch (status) {
    case 'sent':
      return 'DM delivered';
    case 'dm_closed':
      return 'DM closed';
    case 'failed':
      return 'DM failed';
    case 'not_requested':
    default:
      return 'No DM';
  }
}

export function ModerationView(props: ModerationViewProps) {
  return <ModerationWorkspace key={props.guildId} {...props} />;
}

function ModerationWorkspace({
  guildId,
  client,
  initialActionFilter = 'all',
  initialSearchQuery = '',
  initialTargetUserId,
  onFiltersChange,
}: ModerationViewProps) {
  const uid = useId();
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState<{
    revision: number;
    data?: ModerationWorkspaceResponse;
    error?: string;
  } | null>(null);

  const current = loaded?.revision === revision ? loaded : null;
  const workspace = loaded?.data ?? null;
  const loading = current === null;
  const loadError = current?.error ?? null;

  const [actionFilter, setActionFilter] = useState<ModerationActionFilter>(initialActionFilter);
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);

  // Case composer state
  const [targetUserId, setTargetUserId] = useState(initialTargetUserId ?? '');
  const [action, setAction] = useState<ModerationAction>('warn');
  const [durationMinutes, setDurationMinutes] = useState('60');
  const [reason, setReason] = useState('');
  const [confirmDestructiveOpen, setConfirmDestructiveOpen] = useState(false);

  // Settings state (synced when workspace loads)
  const [logChannelId, setLogChannelId] = useState<string>('none');
  const [dmOnWarn, setDmOnWarn] = useState(true);
  const [dmOnTimeout, setDmOnTimeout] = useState(true);
  const [dmOnKick, setDmOnKick] = useState(false);
  const [dmOnBan, setDmOnBan] = useState(false);
  const [autoThreshold, setAutoThreshold] = useState('0');
  const [autoMinutes, setAutoMinutes] = useState('60');

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [revokeTarget, setRevokeTarget] = useState<ModerationCaseRecord | null>(null);
  const [revokeReason, setRevokeReason] = useState('');

  useEffect(() => {
    let active = true;
    void client
      .read(guildId)
      .then((data) => {
        if (!active) return;
        setLoaded({ revision, data });
        setLogChannelId(data.settings.logChannelId ?? 'none');
        setDmOnWarn(data.settings.dmOnWarn);
        setDmOnTimeout(data.settings.dmOnTimeout);
        setDmOnKick(data.settings.dmOnKick);
        setDmOnBan(data.settings.dmOnBan);
        setAutoThreshold(String(data.settings.warnAutoTimeoutThreshold));
        setAutoMinutes(String(data.settings.warnAutoTimeoutMinutes));
        setTargetUserId((prev) => {
          if (prev) return prev;
          const firstHuman = data.members.find((m) => !m.isBot);
          return firstHuman?.userId ?? '';
        });
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoaded({
          revision,
          error: err instanceof Error ? err.message : 'Could not load moderation workspace.',
        });
      });
    return () => {
      active = false;
    };
  }, [guildId, client, revision]);

  const filteredCases = useMemo(() => {
    const cases = workspace?.cases ?? [];
    const q = searchQuery.trim().toLowerCase();
    return cases.filter((c) => {
      if (actionFilter !== 'all' && c.action !== actionFilter) return false;
      if (initialTargetUserId && c.targetUserId !== initialTargetUserId) return false;
      if (!q) return true;
      return (
        c.targetUsername.toLowerCase().includes(q) ||
        c.targetUserId.includes(q) ||
        c.reason.toLowerCase().includes(q) ||
        c.actorLabel.toLowerCase().includes(q) ||
        String(c.caseNumber) === q.replace(/^#/, '')
      );
    });
  }, [workspace?.cases, actionFilter, searchQuery, initialTargetUserId]);

  const cleanReason = normalizeModerationReason(reason);
  const cleanTarget = targetUserId.trim();
  const parsedDuration = Number.parseInt(durationMinutes, 10);
  const canSubmitCase =
    Boolean(workspace?.botReady) &&
    /^\d{17,20}$/.test(cleanTarget) &&
    cleanReason !== null &&
    (action !== 'timeout' || (Number.isInteger(parsedDuration) && parsedDuration >= 1 && parsedDuration <= 40320)) &&
    busyAction === null;

  async function submitCase() {
    if (!canSubmitCase || !cleanReason) return;
    setBusyAction('case');
    setActionError(null);
    setStatusMessage(null);
    try {
      const targetMember = workspace?.members.find((m) => m.userId === cleanTarget);
      const res = await client.createCase(guildId, {
        action,
        targetUserId: cleanTarget,
        targetUsername: targetMember?.displayName,
        reason: cleanReason,
        durationMinutes: action === 'timeout' ? parsedDuration : undefined,
      });
      setReason('');
      setConfirmDestructiveOpen(false);
      const nextMsg = res.escalatedCase
        ? `Recorded Case #${res.caseRecord.caseNumber} and triggered automatic timeout Case #${res.escalatedCase.caseNumber}.`
        : `Recorded Case #${res.caseRecord.caseNumber} (${moderationActionLabel(res.caseRecord.action)}).`;
      setStatusMessage(nextMsg);
      toast.success(nextMsg);
      setRevision((r) => r + 1);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not complete moderation action.';
      setActionError(msg);
      toast.error(msg);
    } finally {
      setBusyAction(null);
    }
  }

  async function saveSettings() {
    setBusyAction('settings');
    setActionError(null);
    setStatusMessage(null);
    try {
      const threshold = Number.parseInt(autoThreshold, 10);
      const minutes = Number.parseInt(autoMinutes, 10);
      await client.updateSettings(guildId, {
        logChannelId: logChannelId === 'none' ? null : logChannelId,
        dmOnWarn,
        dmOnTimeout,
        dmOnKick,
        dmOnBan,
        warnAutoTimeoutThreshold: Number.isFinite(threshold) ? threshold : 0,
        warnAutoTimeoutMinutes: Number.isFinite(minutes) ? minutes : 60,
      });
      setStatusMessage('Moderation settings saved.');
      toast.success('Moderation settings saved.');
      setRevision((r) => r + 1);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save moderation settings.';
      setActionError(msg);
      toast.error(msg);
    } finally {
      setBusyAction(null);
    }
  }

  async function confirmRevoke() {
    if (!revokeTarget) return;
    setBusyAction('revoke');
    setActionError(null);
    setStatusMessage(null);
    try {
      const res = await client.revokeCase(
        guildId,
        revokeTarget.id,
        revokeReason.trim() || undefined,
      );
      const nextMsg = res.followUpCase
        ? `Resolved Case #${revokeTarget.caseNumber} and recorded Case #${res.followUpCase.caseNumber}.`
        : `Resolved Case #${revokeTarget.caseNumber}.`;
      setStatusMessage(nextMsg);
      toast.success(nextMsg);
      setRevokeTarget(null);
      setRevokeReason('');
      setRevision((r) => r + 1);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not update moderation case.';
      setActionError(msg);
      toast.error(msg);
    } finally {
      setBusyAction(null);
    }
  }

  if (loading && !workspace) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (loadError && !workspace) {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="size-4" aria-hidden="true" />
        <AlertTitle>Could not load Moderation</AlertTitle>
        <AlertDescription className="mt-2 space-y-2">
          <p>{loadError}</p>
          <Button variant="outline" size="sm" onClick={() => setRevision((r) => r + 1)}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span>Retry</span>
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  if (!workspace) return null;

  const selectedMemberWarnings = cleanTarget ? workspace.activeWarningsByUser[cleanTarget] ?? 0 : 0;

  return (
    <div className="min-w-0 space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="text-[28px] leading-tight font-semibold tracking-tight">Moderation</h1>
          <p className="text-sm text-muted-foreground">
            Issue member warnings, apply Discord timeouts, and maintain numbered moderation cases for {workspace.guildName}.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading || busyAction !== null}
          onClick={() => setRevision((r) => r + 1)}
        >
          <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh</span>
        </Button>
      </header>

      {!workspace.botReady ? (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" aria-hidden="true" />
          <AlertTitle>Moderation actions paused</AlertTitle>
          <AlertDescription>{workspace.botStatusReason}</AlertDescription>
        </Alert>
      ) : (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <ShieldCheck className="size-4 text-emerald-500" aria-hidden="true" />
          <span>{workspace.botStatusReason}</span>
        </div>
      )}

      {actionError ? (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" aria-hidden="true" />
          <AlertTitle>Action failed</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      ) : null}

      {statusMessage ? (
        <p role="status" className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
          {statusMessage}
        </p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg font-semibold">
              <Gavel className="size-4" aria-hidden="true" />
              <span>New moderation case</span>
            </CardTitle>
            <CardDescription>
              Warnings are stored in Intendant and can escalate automatically. Timeouts, kicks, and bans update Discord directly.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-1.5">
                {workspace.members.length > 0 ? (
                  <SearchableOptionPicker
                    id={`${uid}-member-select`}
                    label="Member"
                    placeholder="Choose member or paste ID"
                    searchPlaceholder="Search members by name or @handle..."
                    choices={[
                      ...workspace.members.map((m) => ({
                        id: m.userId,
                        name: `${m.displayName} (@${m.username})`,
                      })),
                      { id: 'custom', name: 'Enter Discord user ID manually' },
                    ]}
                    value={workspace.members.some((m) => m.userId === targetUserId) ? targetUserId : 'custom'}
                    onChange={(val) => {
                      if (val !== 'custom') setTargetUserId(val);
                    }}
                  />
                ) : (
                  <Label htmlFor={`${uid}-member-select`}>Member</Label>
                )}
                <Input
                  aria-label="Member Discord ID"
                  placeholder="Member Discord user ID (17-20 digits)"
                  value={targetUserId}
                  maxLength={20}
                  inputMode="numeric"
                  className="font-mono text-sm"
                  onChange={(e) => setTargetUserId(e.target.value.trim())}
                />
                {selectedMemberWarnings > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Active warnings on record: <span className="font-medium tabular-nums">{selectedMemberWarnings}</span>
                  </p>
                ) : null}
              </div>

              <div className="min-w-0 space-y-1.5">
                <Label htmlFor={`${uid}-action`}>Action</Label>
                <Select value={action} onValueChange={(v) => setAction(v as ModerationAction)}>
                  <SelectTrigger id={`${uid}-action`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="warn">Warn member</SelectItem>
                    <SelectItem value="timeout">Timeout member</SelectItem>
                    <SelectItem value="untimeout">Remove timeout</SelectItem>
                    <SelectItem value="kick">Kick member</SelectItem>
                    <SelectItem value="ban">Ban member</SelectItem>
                    <SelectItem value="unban">Unban user ID</SelectItem>
                  </SelectContent>
                </Select>

                {action === 'timeout' ? (
                  <div className="space-y-1.5 pt-1">
                    <Label htmlFor={`${uid}-duration`}>Timeout duration</Label>
                    <Select value={durationMinutes} onValueChange={setDurationMinutes}>
                      <SelectTrigger id={`${uid}-duration`} className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {TIMEOUT_PRESETS.map((p) => (
                          <SelectItem key={p.value} value={p.value}>
                            {p.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-reason`}>Reason</Label>
              <Textarea
                id={`${uid}-reason`}
                rows={3}
                maxLength={400}
                placeholder="Describe what happened for the moderation log and Discord audit trail"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Required (3–400 characters). Recorded in the case log and Discord audit log.
              </p>
            </div>

            <div className="flex justify-end">
              <Button
                type="button"
                variant={action === 'kick' || action === 'ban' ? 'destructive' : 'default'}
                disabled={!canSubmitCase}
                onClick={() => {
                  if (action === 'kick' || action === 'ban') {
                    setConfirmDestructiveOpen(true);
                  } else {
                    void submitCase();
                  }
                }}
              >
                {busyAction === 'case' ? 'Applying…' : `Record ${moderationActionLabel(action).toLowerCase()}`}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-lg font-semibold">Moderation settings</CardTitle>
            <CardDescription>
              Configure where moderation case logs post, when members receive a DM, and automatic timeout escalation.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <DiscordChannelPicker
              id={`${uid}-log-channel`}
              label="Moderation log channel"
              value={logChannelId}
              emptyOption={{ value: 'none', label: 'Do not post to a channel' }}
              choices={workspace.availableChannels}
              onChange={setLogChannelId}
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
                <span>DM on warning</span>
                <Switch checked={dmOnWarn} onCheckedChange={setDmOnWarn} aria-label="DM on warning" />
              </label>
              <label className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
                <span>DM on timeout</span>
                <Switch checked={dmOnTimeout} onCheckedChange={setDmOnTimeout} aria-label="DM on timeout" />
              </label>
              <label className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
                <span>DM on kick</span>
                <Switch checked={dmOnKick} onCheckedChange={setDmOnKick} aria-label="DM on kick" />
              </label>
              <label className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
                <span>DM on ban</span>
                <Switch checked={dmOnBan} onCheckedChange={setDmOnBan} aria-label="DM on ban" />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={`${uid}-auto-threshold`}>Auto-timeout threshold</Label>
                <Select value={autoThreshold} onValueChange={setAutoThreshold}>
                  <SelectTrigger id={`${uid}-auto-threshold`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">Off (manual timeouts only)</SelectItem>
                    <SelectItem value="2">2 active warnings</SelectItem>
                    <SelectItem value="3">3 active warnings</SelectItem>
                    <SelectItem value="4">4 active warnings</SelectItem>
                    <SelectItem value="5">5 active warnings</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${uid}-auto-duration`}>Auto-timeout length</Label>
                <Select
                  value={autoMinutes}
                  disabled={autoThreshold === '0'}
                  onValueChange={setAutoMinutes}
                >
                  <SelectTrigger id={`${uid}-auto-duration`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIMEOUT_PRESETS.map((p) => (
                      <SelectItem key={p.value} value={p.value}>
                        {p.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={busyAction !== null}
                onClick={() => void saveSettings()}
              >
                {busyAction === 'settings' ? 'Saving…' : 'Save settings'}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="min-w-0">
        <CardHeader className="gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-lg font-semibold">Case log</CardTitle>
            <CardDescription>
              {filteredCases.length} matching {filteredCases.length === 1 ? 'case' : 'cases'}
              {initialTargetUserId ? ` for user ${initialTargetUserId}` : ''}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1 sm:w-56">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden="true" />
              <Input
                aria-label="Search moderation cases"
                placeholder="Search #, member, or reason"
                className="pl-8"
                value={searchQuery}
                onChange={(e) => {
                  const next = e.target.value;
                  setSearchQuery(next);
                  onFiltersChange?.({ action: actionFilter, q: next || undefined, target: initialTargetUserId });
                }}
              />
            </div>
            <Select
              value={actionFilter}
              onValueChange={(next) => {
                const cast = next as ModerationActionFilter;
                setActionFilter(cast);
                onFiltersChange?.({ action: cast, q: searchQuery || undefined, target: initialTargetUserId });
              }}
            >
              <SelectTrigger aria-label="Filter by action" className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All actions</SelectItem>
                <SelectItem value="warn">Warnings</SelectItem>
                <SelectItem value="timeout">Timeouts</SelectItem>
                <SelectItem value="untimeout">Untimeouts</SelectItem>
                <SelectItem value="kick">Kicks</SelectItem>
                <SelectItem value="ban">Bans</SelectItem>
                <SelectItem value="unban">Unbans</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          {filteredCases.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No moderation cases match the current filters.
            </p>
          ) : (
            <div className="rounded-md border border-border">
              <Table className="max-md:block">
                <TableHeader className="max-md:sr-only">
                  <TableRow>
                    <TableHead>Case</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Member</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Moderator</TableHead>
                    <TableHead>When</TableHead>
                    <TableHead className="text-right">Manage</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="max-md:block max-md:divide-y max-md:divide-border">
                  {filteredCases.map((item) => {
                    const canRevoke = item.active && ['warn', 'timeout', 'ban'].includes(item.action);
                    const revokeLabel =
                      item.action === 'warn'
                        ? 'Clear warning'
                        : item.action === 'timeout'
                          ? 'Lift timeout'
                          : 'Unban';
                    return (
                      <TableRow key={item.id} className="max-md:block max-md:border-0 max-md:p-3">
                        <TableCell className="font-mono text-sm tabular-nums max-md:inline-block max-md:px-0 max-md:py-1 max-md:pr-2">
                          #{item.caseNumber}
                        </TableCell>
                        <TableCell className="max-md:inline-block max-md:px-0 max-md:py-1">
                          <div className="space-y-1">
                            <StatusBadge
                              tone={actionTone(item.action, item.active)}
                              label={moderationActionLabel(item.action)}
                            />
                            {!item.active && (item.action === 'warn' || item.action === 'timeout' || item.action === 'ban') ? (
                              <span className="block text-xs text-muted-foreground">Resolved</span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="min-w-[140px] whitespace-normal max-md:block max-md:min-w-0 max-md:px-0 max-md:py-1">
                          <p className="font-medium break-words">{item.targetUsername}</p>
                          <p className="font-mono text-xs text-muted-foreground tabular-nums">
                            {item.targetUserId}
                          </p>
                        </TableCell>
                        <TableCell className="min-w-[220px] whitespace-normal max-md:block max-md:min-w-0 max-md:px-0 max-md:py-1">
                          <p className="text-sm break-words">{item.reason}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {item.durationMinutes ? `${formatModerationDuration(item.durationMinutes)} · ` : ''}
                            {dmStatusText(item.dmStatus)}
                            {item.logMessageId ? ' · Logged' : ''}
                          </p>
                          {item.revokeReason ? (
                            <p className="mt-1 text-xs text-muted-foreground">
                              Resolution: {item.revokeReason}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-sm max-md:inline-block max-md:px-0 max-md:py-1 max-md:pr-2 max-md:text-xs max-md:text-muted-foreground">{item.actorLabel}</TableCell>
                        <TableCell className="text-sm tabular-nums whitespace-nowrap max-md:inline-block max-md:px-0 max-md:py-1 max-md:text-xs max-md:text-muted-foreground">
                          {formatLocalTime(item.createdAt)}
                        </TableCell>
                        <TableCell className="text-right max-md:block max-md:px-0 max-md:pt-2 max-md:pb-0 max-md:text-left">
                          {canRevoke ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busyAction !== null}
                              onClick={() => {
                                setRevokeTarget(item);
                                setRevokeReason('');
                              }}
                            >
                              {revokeLabel}
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground max-md:hidden">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={confirmDestructiveOpen} onOpenChange={setConfirmDestructiveOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Confirm {action === 'ban' ? 'ban' : 'kick'} in {workspace.guildName}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Intendant will immediately {action === 'ban' ? 'ban' : 'kick'} Discord user{' '}
              <span className="font-mono">{cleanTarget}</span> and record a permanent moderation case.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyAction === 'case'}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                void submitCase();
              }}
            >
              {busyAction === 'case' ? 'Applying…' : `Confirm ${action}`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={revokeTarget !== null}
        onOpenChange={(open) => {
          if (!open && busyAction !== 'revoke') {
            setRevokeTarget(null);
            setRevokeReason('');
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {revokeTarget?.action === 'warn'
                ? `Clear warning Case #${revokeTarget.caseNumber}`
                : revokeTarget?.action === 'timeout'
                  ? `Lift timeout Case #${revokeTarget.caseNumber}`
                  : `Unban user for Case #${revokeTarget?.caseNumber ?? ''}`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {revokeTarget?.action === 'warn'
                ? 'Marks this warning as resolved so it no longer counts toward auto-timeout thresholds.'
                : 'Updates Discord immediately and records the resolution on the case log.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-revoke-reason`}>Resolution note (optional)</Label>
            <Input
              id={`${uid}-revoke-reason`}
              maxLength={400}
              placeholder="Reason for clearing or lifting this case"
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyAction === 'revoke'}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                void confirmRevoke();
              }}
            >
              {busyAction === 'revoke' ? 'Updating…' : 'Confirm'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
