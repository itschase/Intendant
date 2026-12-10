import { administratorRequiredCopy, hasServerAdministrator } from '../../shared/server-permission-lock';
import { workspaceTasks } from '@/lib/workspace-tasks';
import type { RouteQueryState } from '@/lib/routing';
import {
  IconArrowRight as ArrowRight,
  IconInbox as Inbox,
  IconPalette as Palette,
  IconPlus as Plus,
  IconRefresh as RefreshCw,
  IconUsers as Users,
} from '@tabler/icons-react';
import type { AuditRecord, GuildDetail, NavTab } from '../../shared/types';
import { GuildAvatar } from '@/components/GuildAvatar';
import { buildDiscordGuildBannerUrl } from '@/lib/discord-urls';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { AspectRatio } from '@/components/ui/aspect-ratio';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty';
import { Separator } from '@/components/ui/separator';
import { StatusBadge, type StatusTone } from '@/components/StatusBadge';
import {
  formatActionLabel,
  formatLocalTime,
  outcomeLabel,
  outcomeToTone,
} from '@/lib/audit-format';

interface OverviewViewProps {
  detail: GuildDetail;
  isFixture: boolean;
  isRefreshing: boolean;
  actionError: string | null;
  onRefreshDiagnostics: () => void;
  onNavigate: (tab: NavTab, query?: RouteQueryState) => void;
  onOpenIssue?: (issueId: string) => void;
  onSelectAudit: (record: AuditRecord) => void;
  onInviteBot?: () => void;
}

function installationBadge(
  status: GuildDetail['botAccess']['installationStatus'],
): { tone: StatusTone; label: string } {
  switch (status) {
    case 'installed':
      return { tone: 'success', label: 'Installed' };
    case 'not_installed':
      return { tone: 'danger', label: 'Not installed' };
    case 'unavailable':
      return { tone: 'unknown', label: 'Unavailable' };
    case 'unknown':
    default:
      return { tone: 'unknown', label: 'Unknown' };
  }
}

function authorityLabel(reason: GuildDetail['userAuthority']['reason']): string {
  switch (reason) {
    case 'owner':
      return 'Server Owner';
    case 'administrator':
      return 'Administrator';
    case 'manage_guild':
      return 'Manage Server';
    case 'revoked_or_missing':
      return 'Revoked or missing';
    case 'unavailable':
    default:
      return 'Unavailable';
  }
}

function severityBadge(
  severity: 'warning' | 'error' | 'unknown',
): { tone: StatusTone; label: string } {
  switch (severity) {
    case 'error':
      return { tone: 'danger', label: 'Action needed' };
    case 'warning':
      return { tone: 'warning', label: 'Needs attention' };
    case 'unknown':
    default:
      return { tone: 'unknown', label: 'Unverified' };
  }
}

export function OverviewView({
  detail,
  isFixture,
  isRefreshing,
  actionError,
  onRefreshDiagnostics,
  onNavigate,
  onOpenIssue,
  onSelectAudit,
  onInviteBot,
}: OverviewViewProps) {
  const recoveryOnly = !hasServerAdministrator(detail.botAccess);
  const installInfo = installationBadge(detail.botAccess.installationStatus);
  const recentAudit = detail.auditEvents.filter(record => record.guildId === detail.guild.id).slice(0, 4);
  const openIssues = (detail.issues ?? []).filter(issue => issue.guildId === detail.guild.id &&
    (issue.status === 'open' || issue.status === 'reopened'));
  const priority = { error: 0, warning: 1, unknown: 2 };
  const primaryAttention = [...detail.attention].sort((a, b) => priority[a.severity] - priority[b.severity])[0] ?? null;
  const activePersistedIssue = primaryAttention
    ? openIssues.find(issue => issue.ruleKey === primaryAttention.id || issue.title === primaryAttention.title)
    : undefined;
  const installation = detail.botAccess.installationStatus;
  const isUnavailable = installation === 'unavailable' || installation === 'unknown';
  const lastVerifiedTimestamp = isUnavailable ? detail.botAccess.lastSuccessfulCheckAt : detail.botAccess.checkedAt;
  const accessVerified = installation === 'installed' && detail.botAccess.hasAdministratorGrant === true &&
    !!detail.botAccess.lastSuccessfulCheckAt && !isRefreshing && !actionError;
  const bannerUrl = buildDiscordGuildBannerUrl(detail.guild.id, detail.guild.bannerHash);

  return (
    <div className="space-y-6">
      {bannerUrl ? (
        <div className="overflow-hidden rounded-lg border border-border bg-card">
          <AspectRatio ratio={24 / 5}>
            <img
              src={bannerUrl}
              alt={`${detail.guild.name} Discord banner`}
              className="size-full object-cover"
              referrerPolicy="no-referrer"
            />
          </AspectRatio>
        </div>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-center gap-3.5">
          <GuildAvatar
            name={detail.guild.name}
            guildId={detail.guild.id}
            iconHash={detail.guild.iconHash}
            size="lg"
          />
          <div className="min-w-0 space-y-1">
            <h1 className="truncate text-[28px] sm:text-[30px] leading-[1.2] font-semibold text-foreground">
              {detail.guild.name}
            </h1>
            <p className="text-sm font-normal leading-relaxed text-muted-foreground">
              {isUnavailable ? 'Last successful check ' : 'Last checked '}
              <span className="tabular-nums text-foreground">
                {lastVerifiedTimestamp ? formatLocalTime(lastVerifiedTimestamp, isFixture)
                  : 'Not verified yet'}
              </span>
              {isUnavailable ? ' (latest attempt unavailable)' : null}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isFixture ? (
            <Button
              size="sm"
              disabled
              title="Live Discord checks are disabled in fixture preview"
            >
              Run a check (demo only)
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={onRefreshDiagnostics}
              disabled={isRefreshing}
            >
              <RefreshCw
                className={`size-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{isRefreshing ? 'Checking...' : 'Run a check'}</span>
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onNavigate('setup')}
          >
            <span>Setup</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {actionError ? (
        <Alert variant="destructive">
          <AlertTitle className="text-sm font-medium">Check failed</AlertTitle>
          <AlertDescription className="text-sm leading-relaxed">{actionError}</AlertDescription>
        </Alert>
      ) : null}

      {primaryAttention ? (
        <Alert className="bg-card">
          <AlertTitle className="flex flex-wrap items-center gap-2 text-[17px] leading-[1.35] font-semibold">
            <StatusBadge
              tone={severityBadge(primaryAttention.severity).tone}
              label={severityBadge(primaryAttention.severity).label}
            />
            <span>{primaryAttention.title}</span>
          </AlertTitle>
          <AlertDescription className="mt-2 space-y-1.5 text-sm font-normal leading-relaxed text-muted-foreground">
            <p>{primaryAttention.reason}</p>
            <p className="text-foreground">
              <span className="font-medium">Next step:</span>{' '}
              {primaryAttention.nextStep}
            </p>
            {primaryAttention.affectedTarget ? (
              <p className="text-[13px] text-muted-foreground">
                Target: <span className="font-mono">{primaryAttention.affectedTarget}</span>
              </p>
            ) : null}
            <div className="pt-1.5 flex flex-wrap items-center gap-2">
              {detail.botAccess.installationStatus === 'not_installed' && onInviteBot ? (
                <Button size="sm" onClick={onInviteBot}>
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>Invite bot</span>
                </Button>
              ) : null}
              {primaryAttention.id === 'bot-role-not-first' || detail.botAccess.installationStatus === 'not_installed' ? (
                <Button variant="outline" size="sm" onClick={() => onNavigate('setup')}>
                  Open Setup
                </Button>
              ) : null}
              {activePersistedIssue && onOpenIssue ? (
                <Button variant="outline" size="sm" onClick={() => onOpenIssue(activePersistedIssue.id)}>
                  Inspect issue
                </Button>
              ) : null}
              <Button variant="ghost" size="sm" onClick={() => onNavigate('issues')}>
                View all server issues
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : (
        <section aria-label="Current checks" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
          <div className="min-w-0">
            <p className="text-sm font-medium">{openIssues.length
              ? openIssues.length + (openIssues.length === 1 ? ' open finding' : ' open findings')
              : accessVerified ? 'Bot installed with Administrator' : 'Bot access not verified'}</p>
            <p className="text-sm text-muted-foreground">{openIssues.length
              ? 'Review the last recorded findings before changing settings.'
              : accessVerified ? 'Channel access and message delivery are checked separately.'
                : 'Open Setup to check installation and permissions.'}</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => onNavigate(openIssues.length ? 'issues' : 'setup')}>
            {openIssues.length ? 'Review findings' : 'Check setup'}
          </Button>
        </section>
      )}

      {recoveryOnly && installation === 'installed' && (
        <Alert className="bg-card">
          <AlertTitle>Features paused for this server</AlertTitle>
          <AlertDescription className="text-muted-foreground">
            {detail.botAccess.hasAdministratorGrant === false ? administratorRequiredCopy : 'Intendant could not verify Administrator. Recheck in Setup.'}
          </AlertDescription>
        </Alert>
      )}
      {!recoveryOnly && detail.userAuthority.authorized && <section aria-labelledby="overview-shortcuts" className="space-y-2">
        <h2 id="overview-shortcuts" className="text-base font-semibold">Quick actions</h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => onNavigate(workspaceTasks.compose.tab, workspaceTasks.compose.query)}>Build a message</Button>
          <Button variant="outline" size="sm" onClick={() => onNavigate(workspaceTasks.creatorPosts.tab, workspaceTasks.creatorPosts.query)}>Manage creator posts</Button>
          {detail.userAuthority.reason === 'owner' && <>
            <Button variant="outline" size="sm" onClick={() => onNavigate(workspaceTasks.announcements.tab, workspaceTasks.announcements.query)}>Edit welcome and goodbye</Button>
            <Button variant="outline" size="sm" onClick={() => onNavigate(workspaceTasks.network.tab, workspaceTasks.network.query)}>Connect servers</Button>
          </>}
        </div>
      </section>}
      <section aria-labelledby="server-status-heading" className="rounded-lg border border-border bg-card">
        <div className="px-5 py-3.5">
          <h2 id="server-status-heading" className="text-[17px] sm:text-[18px] leading-[1.35] font-semibold text-foreground">
            Server status
          </h2>
        </div>
        <Separator />
        <div className="divide-y divide-border">
          <div className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-medium text-foreground">Bot installation</p>
              <p className="text-sm font-normal leading-relaxed text-muted-foreground">
                {detail.botAccess.summary}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
              {detail.botAccess.installationStatus === 'not_installed' && onInviteBot ? (
                <Button size="sm" variant="outline" onClick={onInviteBot}>
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>Invite bot</span>
                </Button>
              ) : null}
              <StatusBadge tone={installInfo.tone} label={installInfo.label} />
            </div>
          </div>

          <div className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-medium text-foreground">Your access</p>
              <p className="text-sm font-normal leading-relaxed text-muted-foreground">
                Verified from your current Discord roles on this server.
              </p>
            </div>
            <StatusBadge
              tone={detail.userAuthority.authorized ? 'success' : 'danger'}
              label={authorityLabel(detail.userAuthority.reason)}
              className="self-start sm:self-center"
            />
          </div>

          <div className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-medium text-foreground">Diagnostics</p>
              <p className="text-sm font-normal leading-relaxed text-muted-foreground">
                {detail.module.description}
              </p>
            </div>
            <StatusBadge
              tone={detail.module.enabled ? 'success' : 'warning'}
              label={detail.module.enabled ? 'Enabled' : 'Disabled'}
              className="self-start sm:self-center"
            />
          </div>

          {!recoveryOnly && <div className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-medium text-foreground">Roles &amp; hierarchy</p>
              <p className="text-sm font-normal leading-relaxed text-muted-foreground">
                Inspect Discord role order, the bot’s role ceiling, and plain-language permissions.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onNavigate('roles')}
              className="self-start sm:self-center shrink-0"
            >
              <span>Inspect roles</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Button>
          </div>}
        </div>
      </section>

      {!recoveryOnly && <section aria-label="Manager workspaces" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => onNavigate('notifications')}
          className="flex flex-col items-start gap-1 rounded-lg border border-border bg-card p-4 text-left transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <div className="flex w-full items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm font-medium text-foreground">
              <Inbox className="size-4 text-muted-foreground" aria-hidden="true" />
              Notifications
            </span>
            {detail.unreadNotificationCount && detail.unreadNotificationCount > 0 ? (
              <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-[12px] tabular-nums text-foreground">
                {detail.unreadNotificationCount} unread
              </span>
            ) : null}
          </div>
          <p className="text-[13px] text-muted-foreground">
            Manage alert settings, quiet hours, and staff-channel digests.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('members')}
          className="flex flex-col items-start gap-1 rounded-lg border border-border bg-card p-4 text-left transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <span className="flex items-center gap-2 text-sm font-medium text-foreground">
            <Users className="size-4 text-muted-foreground" aria-hidden="true" />
            Members
          </span>
          <p className="text-[13px] text-muted-foreground">
            Browse roles, timeouts, avatars, and channel access explanations.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('appearance')}
          className="flex flex-col items-start gap-1 rounded-lg border border-border bg-card p-4 text-left transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <span className="flex items-center gap-2 text-sm font-medium text-foreground">
            <Palette className="size-4 text-muted-foreground" aria-hidden="true" />
            Appearance
          </span>
          <p className="text-[13px] text-muted-foreground">
            View server assets and style this workspace without altering Discord.
          </p>
        </button>
      </section>}

      {!recoveryOnly && <section aria-labelledby="recent-activity-heading" className="rounded-lg border border-border bg-card">
        <div className="flex items-center justify-between gap-4 px-5 py-3.5">
          <h2 id="recent-activity-heading" className="text-[17px] sm:text-[18px] leading-[1.35] font-semibold text-foreground">
            {isFixture ? 'Example recent activity' : 'Recent activity'}
          </h2>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onNavigate('activity')}
            className="text-sm"
          >
            View all
          </Button>
        </div>
        <Separator />
        {recentAudit.length === 0 ? (
          <Empty className="border-0 py-8">
            <EmptyHeader>
              <EmptyTitle>No activity recorded yet</EmptyTitle>
              <EmptyDescription>
                Run <code className="font-mono text-[13px]">/intendant check</code> in Discord or run a check above to record the first entry for {detail.guild.name}.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="divide-y divide-border">
            {recentAudit.map((record) => (
              <li key={record.id}>
                <button
                  type="button"
                  onClick={() => onSelectAudit(record)}
                  className="flex w-full flex-col gap-2 px-5 py-3.5 text-left transition-colors hover:bg-accent/70 focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="truncate text-sm font-medium text-foreground">
                      {formatActionLabel(record.action)}
                    </p>
                    <p className="truncate text-sm font-normal text-muted-foreground">
                      {record.actorLabel}
                      <span aria-hidden="true"> · </span>
                      <span className="tabular-nums">
                        {formatLocalTime(record.createdAt, isFixture)}
                      </span>
                    </p>
                  </div>
                  <StatusBadge
                    tone={outcomeToTone(record.outcome)}
                    label={outcomeLabel(record.outcome)}
                    className="self-start sm:self-center"
                  />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>}
    </div>
  );
}
