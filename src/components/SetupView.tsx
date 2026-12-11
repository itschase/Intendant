import { hasServerAdministrator } from '../../shared/server-permission-lock';
import { useId, useRef, useState } from 'react';
import {
  IconCircleCheck as CheckCircle2,
  IconExternalLink as ExternalLink,
  IconRefresh as RefreshCw,
  IconShieldExclamation as ShieldAlert,
} from '@tabler/icons-react';
import type {
  GuildDetail,
  InstallPermissionMode,
  PermissionCheckStatus,
} from '../../shared/types';
import { isSafeDiscordAuthorizeUrl } from '@/lib/discord-urls';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { createSetupProgress, readSetupProgress, setupGoalItems, setupProgressKey, writeSetupProgress } from '@/lib/setup-progress';
import { canManageSetupGoal, setupGoals, type SetupPlanEvidence } from '@/lib/setup-plan';
import { SetupPlan } from '@/components/SetupPlan';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { StatusBadge, type StatusTone } from '@/components/StatusBadge';
import { formatLocalTime } from '@/lib/audit-format';
import { buildDashboardPath } from '@/lib/routing';

interface SetupViewProps {
  detail: GuildDetail;
  isFixture: boolean;
  accountId?: string;
  isRefreshing: boolean;
  isToggling: boolean;
  actionError: string | null;
  refreshFeedback: string | null;
  actionFeedback: string | null;
  onRefreshDiagnostics: () => void;
  onToggleDiagnostics: (nextEnabled: boolean) => void;
  onInviteOpened?: (mode: InstallPermissionMode, guildId: string) => void;
  onRoleSetupOpened: () => void;
}

function permissionTone(status: PermissionCheckStatus): {
  tone: StatusTone;
  label: string;
} {
  switch (status) {
    case 'granted':
      return { tone: 'success', label: 'Granted' };
    case 'missing':
      return { tone: 'warning', label: 'Missing' };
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
      return 'Not authorized';
    case 'unavailable':
    default:
      return 'Unavailable';
  }
}

export function SetupView({
  detail,
  isFixture,
  accountId,
  isRefreshing,
  isToggling,
  actionError,
  refreshFeedback,
  actionFeedback,
  onRefreshDiagnostics,
  onToggleDiagnostics,
  onInviteOpened,
  onRoleSetupOpened,
}: SetupViewProps) {
  const [inviteOpenedGuildId, setInviteOpenedGuildId] = useState<string | null>(
    null,
  );
  const [requestedFrom, setRequestedFrom] = useState<{ scope: string; checkedAt: string | null } | null>(null);
  const checkScope = JSON.stringify([detail.guild.id, accountId, isFixture]);
  const safeAdminInviteUrl =
    detail.installSupport.canGenerateInvite &&
    isSafeDiscordAuthorizeUrl(detail.installSupport.adminInviteUrl)
      ? detail.installSupport.adminInviteUrl
      : null;
  const awaitingInstallRecheck =
    inviteOpenedGuildId === detail.guild.id &&
    detail.botAccess.hasAdministratorGrant !== true;

  const isUnavailable = detail.botAccess.installationStatus === 'unavailable';
  const lastSuccessfulCheck = detail.botAccess.lastSuccessfulCheckAt;
  // A failed manual check can leave detail unchanged. Do not show the old
  // success as current until the adapter produces a new check result.
  const awaitingNewSnapshot = requestedFrom?.scope === checkScope &&
    requestedFrom.checkedAt === detail.botAccess.checkedAt && !refreshFeedback;
  const isCheckStale = isRefreshing || awaitingNewSnapshot || isUnavailable ||
    detail.botAccess.installationStatus === 'unknown' ||
    (detail.botAccess.installationStatus === 'installed' && lastSuccessfulCheck === null) ||
    (lastSuccessfulCheck !== null && lastSuccessfulCheck !== detail.botAccess.checkedAt);
  const botCheckNextStep = detail.attention.find((notice) =>
    notice.id === 'discord-unavailable' || notice.id === 'bot-token-unconfigured',
  )?.nextStep ?? 'Run a check again before relying on current bot access.';
  const isNotInstalled = !isCheckStale && detail.botAccess.installationStatus === 'not_installed';
  const isInstalled = !isCheckStale && detail.botAccess.installationStatus === 'installed';
  const isPermissionsHealthy =
    isInstalled && detail.botAccess.hasAdministratorGrant === true;
  const isMissingPermissions =
    isInstalled && detail.botAccess.hasAdministratorGrant === false;
  const hierarchy = isInstalled ? detail.botAccess.roleHierarchy : undefined;
  const rolesAboveBot = hierarchy?.rolesAboveBot;
  const authorityUnavailable = detail.userAuthority.reason === 'unavailable';
  const hasAuthority = !authorityUnavailable && detail.userAuthority.authorized;
  const cannotEnableDiagnostics = !detail.module.enabled && !isPermissionsHealthy;

  function requestCheck() {
    setRequestedFrom({ scope: checkScope, checkedAt: detail.botAccess.checkedAt });
    onRefreshDiagnostics();
  }

  function jumpTo(id: string) {
    const target = document.getElementById(id);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: 'center' });
  }

  const recovery = !hasAuthority ? {
    title: 'Confirm your server access',
    detail: authorityUnavailable ? 'Discord did not verify your access. Refresh your server list before relying on this check.'
      : 'Ask the server owner for Administrator or Manage Server, then refresh your server list.',
    target: 'setup-step-authority', action: 'Review account access',
  } : isRefreshing ? {
    title: 'Checking Discord',
    detail: 'Wait for the new check. The last verified time above is a previous result.',
  } : isCheckStale ? {
    title: isUnavailable ? 'Latest Discord check was unavailable' : 'Current bot access is not verified',
    detail: botCheckNextStep,
  } : isNotInstalled ? {
    title: awaitingInstallRecheck ? 'Confirm the installation' : 'Install Intendant',
    detail: awaitingInstallRecheck ? 'Opening the invite does not confirm that the bot was installed.'
      : safeAdminInviteUrl ? 'Use the Discord invite, then come back to check the installation.'
        : 'An invite is not available here. Review the install options before trying again.',
    target: safeAdminInviteUrl && !isFixture ? 'setup-install-action' : 'setup-step-install', action: awaitingInstallRecheck ? 'Review installation' : 'See install options',
  } : isMissingPermissions ? {
    title: 'Restore Administrator',
    detail: 'Discord confirmed the bot is installed, but it does not have Administrator.',
    target: safeAdminInviteUrl && !isFixture ? 'setup-install-action' : 'setup-step-admin', action: 'Review Administrator access',
  } : !isPermissionsHealthy ? {
    title: 'Administrator is not verified',
    detail: 'Run another check before treating the bot grant as current.',
  } : (rolesAboveBot ?? 0) > 0 ? {
    title: 'Review role order',
    detail: 'Intendant cannot manage roles at or above its highest role. Other setup goals can continue.',
    target: 'setup-step-hierarchy', action: 'Review role hierarchy',
  } : {
    title: 'Continue a setup goal',
    detail: 'Installation and Administrator are confirmed. Channel access and delivery are checked in their own workspaces.',
    target: 'setup-goals-heading', action: 'Go to setup goals',
  };

  const recoveryTarget = recovery.target;
  return (
    <div className="space-y-6">
      <div className="min-w-0 space-y-1.5">
        <h1 className="text-[28px] sm:text-[30px] leading-[1.2] font-semibold text-foreground">
          Setup
        </h1>
        <p className="text-sm font-normal leading-relaxed text-muted-foreground">
          Readiness checklist and bot permissions for{' '}
          <span className="font-medium text-foreground">{detail.guild.name}</span>.
        </p>
        <p className="text-sm font-normal text-muted-foreground">
          Last verified bot check:{' '}
          <span className="tabular-nums text-foreground">
            {lastSuccessfulCheck
              ? formatLocalTime(lastSuccessfulCheck, isFixture)
              : 'None recorded yet'}
          </span>
        </p>
      </div>

      {actionError ? (
        <Alert variant="destructive">
          <AlertTitle className="text-sm font-medium">Check failed</AlertTitle>
          <AlertDescription className="text-sm leading-relaxed">{actionError}</AlertDescription>
        </Alert>
      ) : null}

      <section aria-labelledby="setup-next-heading" className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2 id="setup-next-heading" tabIndex={-1} className="rounded-sm text-balance text-[17px] font-semibold focus-visible:ring-2 focus-visible:ring-ring">Next setup step</h2>
            <div className="space-y-1" aria-live="polite">
              <p className="text-sm font-medium">{recovery.title}</p>
              <p className="text-pretty text-sm text-muted-foreground">{recovery.detail}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {recoveryTarget && <Button size="sm" variant="outline" type="button" onClick={() => jumpTo(recoveryTarget)}>
              {recovery.action}
            </Button>}
            {isFixture ? (
              <Button size="sm" disabled title="Live Discord checks are disabled in fixture preview">
                Run a check (demo only)
              </Button>
            ) : (
              <Button size="sm" type="button" onClick={requestCheck} disabled={isRefreshing || isToggling}>
                <RefreshCw className={'size-3.5 ' + (isRefreshing ? 'motion-safe:animate-spin' : '')} aria-hidden="true" />
                {isRefreshing ? 'Checking...' : 'Run a check'}
              </Button>
            )}
          </div>
        </div>
        {refreshFeedback && !isRefreshing ? <p role="status" className="mt-2 text-sm text-muted-foreground">{refreshFeedback}</p> : null}
      </section>

      <SetupGoalChecklist
        key={[isFixture, accountId, detail.guild.id, hasAuthority, detail.userAuthority.reason].join(':')}
        guildId={detail.guild.id}
        storageKey={hasAuthority ? setupProgressKey(detail.guild.id, accountId, isFixture) : null}
        hasAuthority={hasAuthority}
        authorityUnavailable={authorityUnavailable}
        isInstalled={isInstalled}
        planEvidence={{
          isOwner: hasAuthority && detail.userAuthority.reason === 'owner',
          isAdministrator: hasAuthority && detail.userAuthority.reason === 'administrator',
          installation: isInstalled ? 'installed' : isNotInstalled ? 'not_installed' : 'unverified',
          administrator: isInstalled ? detail.botAccess.hasAdministratorGrant : null,
          rolesAboveBot,
        }}
        onReviewPrerequisite={jumpTo}
      />

      <section
        aria-labelledby="setup-checklist-heading"
        className="rounded-lg border border-border bg-card"
      >
        <div className="px-5 py-3.5 space-y-1">
          <h2
            id="setup-checklist-heading"
            className="text-[17px] sm:text-[18px] leading-[1.35] font-semibold text-foreground"
          >
            What needs doing
          </h2>
          <p className="text-sm font-normal leading-relaxed text-muted-foreground">
            Check account and bot access first. Role order applies to role management; Diagnostics is optional.
          </p>
        </div>
        <Separator />

        <ol className="divide-y divide-border">
          {/* 1. Account authority */}
          <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span id="setup-step-authority" tabIndex={-1} className="rounded-sm text-sm font-medium text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                  1. Account can manage this server
                </span>
                <StatusBadge
                  tone={hasAuthority ? 'success' : authorityUnavailable ? 'unknown' : 'danger'}
                  label={
                    hasAuthority || authorityUnavailable
                      ? authorityLabel(detail.userAuthority.reason)
                      : 'Not authorized'
                  }
                />
              </div>
              <p className="text-sm font-normal leading-relaxed text-muted-foreground">
                {hasAuthority
                  ? `Verified directly with Discord (${authorityLabel(detail.userAuthority.reason)}).`
                  : authorityUnavailable
                    ? 'Discord did not confirm your current access. Refresh servers to check again.'
                    : 'Next step: ask a Server Owner to grant you Administrator or Manage Server in Discord, then click Refresh servers.'}
              </p>
            </div>
            {hasAuthority ? (
              <CheckCircle2
                className="hidden size-4 shrink-0 text-[var(--status-success-fg)] sm:block sm:mt-0.5"
                aria-hidden="true"
              />
            ) : null}
          </li>

          {/* 2. Bot installation */}
          <li className="flex flex-col gap-3 px-5 py-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span id="setup-step-install" tabIndex={-1} className="rounded-sm text-sm font-medium text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                    2. Intendant bot installed
                  </span>
                  <StatusBadge
                    tone={
                      isInstalled
                        ? 'success'
                        : isNotInstalled
                          ? 'danger'
                          : 'unknown'
                    }
                    label={
                      isInstalled
                        ? 'Installed'
                        : isNotInstalled
                          ? 'Not installed'
                          : isUnavailable
                            ? 'Unavailable'
                            : 'Unknown'
                    }
                  />
                </div>
                <p className="text-sm font-normal leading-relaxed text-muted-foreground">
                  {isInstalled
                    ? (
                        <>
                          Confirmed in {detail.guild.name} at{' '}
                          <span className="tabular-nums">
                            {formatLocalTime(detail.botAccess.checkedAt, isFixture)}
                          </span>
                          .
                        </>
                      )
                    : isNotInstalled
                      ? `Next step: invite Intendant to ${detail.guild.name} with Administrator, then return here to confirm installation.`
                      : 'Next step: run a check once Discord responds to verify whether Intendant is installed.'}
                </p>
              </div>
              {isInstalled ? (
                <CheckCircle2
                  className="hidden size-4 shrink-0 text-[var(--status-success-fg)] sm:block sm:mt-0.5"
                  aria-hidden="true"
                />
              ) : null}
            </div>

            {hasAuthority && (isNotInstalled || isMissingPermissions) ? (
              <div className="flex flex-col gap-3 rounded-md border border-border bg-muted/30 p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  {safeAdminInviteUrl ? (
                    <Button asChild size="sm">
                      <a
                        id="setup-install-action"
                        href={safeAdminInviteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          setInviteOpenedGuildId(detail.guild.id);
                          onInviteOpened?.('admin', detail.guild.id);
                        }}
                      >
                        <span>{isMissingPermissions ? 'Restore Administrator' : 'Add to Discord'}</span>
                        <ExternalLink className="size-3.5" aria-hidden="true" />
                      </a>
                    </Button>
                  ) : (
                    <Button size="sm" disabled>
                      {isMissingPermissions ? 'Restore Administrator' : 'Add to Discord'}
                    </Button>
                  )}

                  {!isFixture ? (
                    <Button
                      variant={awaitingInstallRecheck ? 'default' : 'outline'}
                      size="sm"
                      disabled={isRefreshing || isToggling}
                      onClick={requestCheck}
                    >
                      <RefreshCw
                        className={`size-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>
                        {awaitingInstallRecheck
                          ? 'Recheck installation'
                          : 'Verify installation'}
                      </span>
                    </Button>
                  ) : null}
                </div>

                <div className="space-y-1.5 text-sm font-normal leading-relaxed text-muted-foreground">
                  <p>
                    <span className="font-medium text-foreground">Administrator</span> grants broad access to {detail.guild.name}, though Discord’s role hierarchy still applies above Intendant’s highest role.
                  </p>
                  <p>
                    {awaitingInstallRecheck
                      ? 'Discord invite opened in a new tab. Opening or canceling the link does not confirm installation — Intendant rechecks automatically when you return, or you can click "Recheck installation".'
                      : detail.installSupport.note}
                  </p>
                </div>
              </div>
            ) : null}
          </li>

          {/* 3. Bot permissions */}
          <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span id="setup-step-admin" tabIndex={-1} className="rounded-sm text-sm font-medium text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                  3. Administrator verified
                </span>
                <StatusBadge
                  tone={
                    isPermissionsHealthy
                      ? 'success'
                      : isMissingPermissions
                        ? 'warning'
                        : 'unknown'
                  }
                  label={
                    isPermissionsHealthy
                      ? 'Verified'
                      : isMissingPermissions
                        ? 'Administrator required'
                        : isNotInstalled
                          ? 'Blocked'
                          : 'Unknown'
                  }
                />
              </div>
              <p className="text-sm font-normal leading-relaxed text-muted-foreground">
                {isPermissionsHealthy
                  ? 'Discord confirmed that Intendant has Administrator.'
                  : isMissingPermissions
                    ? 'In Discord, open Server Settings → Roles → Intendant, enable Administrator, then recheck permissions.'
                    : isNotInstalled
                      ? 'Next step: complete step 2 to install Intendant before permissions can be checked.'
                      : 'Next step: click Run a check when Discord is reachable to verify Administrator.'}
              </p>
            </div>
            {isPermissionsHealthy ? (
              <CheckCircle2
                className="hidden size-4 shrink-0 text-[var(--status-success-fg)] sm:block sm:mt-0.5"
                aria-hidden="true"
              />
            ) : null}
          </li>

          <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span id="setup-step-hierarchy" tabIndex={-1} className="rounded-sm text-sm font-medium text-foreground focus-visible:ring-2 focus-visible:ring-ring">4. Intendant role at the top</span>
                <StatusBadge
                  tone={rolesAboveBot === 0 ? 'success' : rolesAboveBot ? 'warning' : 'unknown'}
                  label={rolesAboveBot === 0 ? 'Verified' : rolesAboveBot ? 'Needs attention' : 'Unknown'}
                />
              </div>
              {hierarchy && rolesAboveBot === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {hierarchy.highestBotRoleName} is the highest server role.
                </p>
              ) : hierarchy ? (
                <p className="text-sm leading-relaxed text-muted-foreground">
                  In Discord, open Server Settings → Roles. Intendant cannot manage roles at or above {hierarchy.highestBotRoleName}. If it needs to manage those roles, ask the server owner to move {hierarchy.highestBotRoleName} above {hierarchy.highestServerRoleName} and save. Intendant will check again when you return.
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {isNotInstalled ? 'Install Intendant before checking its role position.' : 'Discord has not verified the bot’s role position yet.'}
                </p>
              )}
            </div>
            {hasAuthority && !isFixture && hierarchy && hierarchy.rolesAboveBot > 0 ? (
              <Button variant="outline" size="sm" className="w-fit shrink-0" asChild>
                <a
                  href={`https://discord.com/channels/${detail.guild.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onRoleSetupOpened}
                >
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                  Open server in Discord
                  <span className="sr-only"> (new tab)</span>
                </a>
              </Button>
            ) : null}
          </li>

          {/* 5. Diagnostics toggle */}
          <li className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <label
                  id="diagnostics-control-heading"
                  htmlFor="diagnostics-toggle"
                  className="text-sm font-medium text-foreground"
                >
                  5. Enable Diagnostics
                </label>
                <StatusBadge
                  tone={detail.module.enabled ? 'success' : 'warning'}
                  label={detail.module.enabled ? 'Enabled' : 'Disabled'}
                />
              </div>
              <p id="diagnostics-toggle-description" className="text-sm font-normal leading-relaxed text-muted-foreground">
                {!hasAuthority ? 'Confirm your Discord server access to change this setting.' : detail.module.enabled
                  ? (
                      <>
                        Active: <code className="font-mono text-[13px]">/intendant check</code> and dashboard checks inspect bot permissions.
                      </>
                    )
                  : cannotEnableDiagnostics ? 'Verify Administrator before enabling Diagnostics.' : (
                      <>
                        Next step: turn on Enable Diagnostics if you want{' '}
                        <code className="font-mono text-[13px]">/intendant check</code> to inspect bot permissions.
                      </>
                    )}
              </p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {actionFeedback ? (
                <span
                  role="status"
                  aria-live="polite"
                  className="text-sm text-muted-foreground"
                >
                  {actionFeedback}
                </span>
              ) : isFixture ? (
                <span className="text-sm text-muted-foreground">
                  Read-only in demo
                </span>
              ) : null}
              <Switch
                id="diagnostics-toggle"
                aria-describedby="diagnostics-toggle-description"
                checked={detail.module.enabled}
                disabled={isToggling || isRefreshing || isFixture || !hasAuthority || !hasServerAdministrator(detail.botAccess) || cannotEnableDiagnostics}
                onCheckedChange={(checked) => onToggleDiagnostics(checked)}
              />
            </div>
          </li>
        </ol>
      </section>

      {hasAuthority && hasServerAdministrator(detail.botAccess) && detail.userAuthority.reason === 'owner' ? (
        <section
          aria-labelledby="announcement-delivery-heading"
          className="flex flex-col gap-3 rounded-lg border border-border bg-card px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="space-y-1">
            <h2 id="announcement-delivery-heading" className="text-[17px] font-semibold">
              Announcement delivery
            </h2>
            <p className="text-sm text-muted-foreground">
              Check why a welcome, goodbye, boost, or ban message didn’t post.
            </p>
          </div>
          <Button variant="outline" size="sm" className="w-fit shrink-0" asChild>
            <a href={buildDashboardPath({ guildId: detail.guild.id, tab: 'issues' }) + '#announcement-delivery'}>
              View delivery issues
            </a>
          </Button>
        </section>
      ) : null}

      <section
        aria-labelledby="bot-permissions-heading"
        className="rounded-lg border border-border bg-card"
      >
        <div className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1">
            <h2
              id="bot-permissions-heading"
              className="text-[17px] sm:text-[18px] leading-[1.35] font-semibold text-foreground"
            >
              Bot permissions breakdown
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Setup checks the bot’s server-level permissions. It does not verify channel overwrites or confirm that the bot can post in a particular channel.
            </p>
            {hasAuthority && isInstalled && hasServerAdministrator(detail.botAccess) ? (
              <p className="text-sm leading-relaxed text-muted-foreground">
                Roles &amp; Permissions shows role overwrites only for channels you can view. It does not determine a specific member’s effective access.
              </p>
            ) : null}
          </div>
          {hasAuthority && isInstalled && hasServerAdministrator(detail.botAccess) ? (
            <Button variant="outline" size="sm" className="w-fit shrink-0" asChild>
              <a href={buildDashboardPath({ guildId: detail.guild.id, tab: 'roles' })}>
                Open Roles &amp; Permissions
              </a>
            </Button>
          ) : null}
        </div>
        <Separator />

        {isCheckStale || detail.botAccess.permissions.length === 0 ? (
          <div className="px-5 py-6 text-sm font-normal leading-relaxed text-muted-foreground">
            {isCheckStale ? 'No current permission results are available.' : detail.botAccess.summary}
          </div>
        ) : (
          <>
            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Capability</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="pr-5">Details</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.botAccess.permissions.map((perm) => {
                    const badge = permissionTone(perm.status);
                    return (
                      <TableRow key={perm.key}>
                        <TableCell className="pl-5 align-top whitespace-normal">
                          <div className="font-medium text-foreground">{perm.label}</div>
                          <span className="text-[13px] font-normal text-muted-foreground">
                            {perm.requiredForPhase0
                              ? 'Required for /intendant check'
                              : 'Baseline / informational'}
                          </span>
                        </TableCell>
                        <TableCell className="align-top">
                          <StatusBadge tone={badge.tone} label={badge.label} />
                        </TableCell>
                        <TableCell className="pr-5 text-sm font-normal leading-relaxed text-muted-foreground align-top whitespace-normal">
                          {perm.explanation}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            <div className="divide-y divide-border md:hidden">
              {detail.botAccess.permissions.map((perm) => {
                const badge = permissionTone(perm.status);
                return (
                  <div key={perm.key} className="space-y-1.5 px-5 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium text-foreground">
                        {perm.label}
                      </span>
                      <StatusBadge tone={badge.tone} label={badge.label} />
                    </div>
                    <p className="text-sm font-normal leading-relaxed text-muted-foreground">
                      {perm.explanation}
                    </p>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      <Alert className="bg-card">
        <ShieldAlert className="size-4" aria-hidden="true" />
        <AlertTitle className="text-[17px] leading-[1.35] font-semibold">
          About Discord Administrator permission
        </AlertTitle>
        <AlertDescription className="mt-1 text-sm font-normal leading-relaxed text-muted-foreground">
          Intendant requires Administrator. Discord’s role hierarchy and the dashboard’s own access checks still apply.
        </AlertDescription>
      </Alert>
    </div>
  );
}

function SetupGoalChecklist({
  guildId, storageKey, hasAuthority, authorityUnavailable, isInstalled, planEvidence, onReviewPrerequisite,
}: {
  guildId: string;
  storageKey: string | null;
  hasAuthority: boolean;
  authorityUnavailable: boolean;
  isInstalled: boolean;
  planEvidence: SetupPlanEvidence;
  onReviewPrerequisite: (target: string) => void;
}) {
  const prefix = useId();
  const defaultGoal = useRef<HTMLButtonElement>(null);
  const clearConfirmed = useRef(false);
  const [progress, setProgress] = useState(() => readSetupProgress(storageKey));
  const [storageError, setStorageError] = useState(false);
  const goal = setupGoals.find(item => item.key === progress.selected) ?? setupGoals[0];
  const canOpenGoal = hasAuthority && canManageSetupGoal(goal, planEvidence);
  const items = setupGoalItems[goal.key];
  const checked = progress.checked[goal.key] ?? [];
  const dirty = progress.selected !== 'announcements' || Object.values(progress.checked).some(entry => entry.length > 0);
  const goalPrerequisite = !hasAuthority
    ? authorityUnavailable ? 'Confirm your access before opening this setup.' : 'You need permission to manage this server.'
    : !canOpenGoal ? (goal.key === 'network' ? 'Discord Administrator is required.' : "Only this server's owner can configure this feature.")
    : !isInstalled ? 'You can open the workspace, but bot-driven actions need a verified installation.'
    : null;

  function update(next: ReturnType<typeof createSetupProgress>, clear = false) {
    setProgress(next);
    if (hasAuthority && storageKey) {
      setStorageError(!writeSetupProgress(storageKey, clear ? null : next));
    }
  }

  return (
    <section aria-labelledby="setup-goals-heading" className="space-y-3 rounded-lg border border-border bg-card p-4 sm:p-5">
      <h2 id="setup-goals-heading" tabIndex={-1} className="rounded-sm text-[17px] font-semibold text-balance focus-visible:ring-2 focus-visible:ring-ring">What are you setting up?</h2>
      <div role="group" aria-label="Setup goals" className="flex flex-wrap gap-2">
        {setupGoals.map(item => (
          <Button key={item.key} id={prefix + '-setup-goal-' + item.key} type="button" size="sm" variant={item.key === goal.key ? 'secondary' : 'outline'}
            ref={item.key === 'announcements' ? defaultGoal : undefined}
            aria-pressed={item.key === goal.key} onClick={() => update({ ...progress, selected: item.key })}>
            {item.title}
          </Button>
        ))}
      </div>
      <div aria-live="polite" className="space-y-1 text-sm text-pretty text-muted-foreground">
        <p>{goalPrerequisite ?? goal.next}</p>
        {canOpenGoal && goalPrerequisite && <p>{goal.next}</p>}
      </div>
      {canOpenGoal && (
        <fieldset className="min-w-0 space-y-2 rounded-md border border-border p-3">
          <legend className="px-1 text-sm font-medium">Your checklist <span className="tabular-nums text-muted-foreground">({checked.length}/{items.length})</span></legend>
          <p className="text-xs text-pretty text-muted-foreground">
            {storageKey && !storageError ? 'Saved in this browser.' : 'Kept for this visit only.'} These checks don’t verify Discord access or delivery.
          </p>
          {items.map((item, index) => {
            const id = prefix + '-' + goal.key + '-' + index;
            return <div key={item} className="flex min-w-0 items-center gap-3">
              <Checkbox id={id} checked={checked.includes(index)} onCheckedChange={value => update({
                ...progress,
                checked: {
                  ...progress.checked,
                  [goal.key]: value === true ? [...checked, index] : checked.filter(previous => previous !== index),
                },
              })} />
              <label htmlFor={id} className="min-w-0 cursor-pointer py-1 text-sm">{item}</label>
            </div>;
          })}
        </fieldset>
      )}
      {storageError && <p role="alert" className="text-sm text-destructive">Couldn’t update saved progress. Browser storage may be blocked.</p>}
      <div className="flex flex-wrap items-center gap-2">
        {canOpenGoal && planEvidence.administrator === true && <Button size="sm" asChild>
          <a href={buildDashboardPath({ guildId, tab: goal.tab })}>{goal.action}</a>
        </Button>}
        {hasAuthority && (
          <AlertDialog>
            {(dirty || storageError) && <AlertDialogTrigger asChild><Button type="button" size="sm" variant="ghost">Clear setup progress</Button></AlertDialogTrigger>}
            <AlertDialogContent onCloseAutoFocus={event => {
              if (clearConfirmed.current) {
                event.preventDefault();
                defaultGoal.current?.focus({ preventScroll: true });
                clearConfirmed.current = false;
              }
            }}>
              <AlertDialogHeader>
                <AlertDialogTitle>Clear setup progress?</AlertDialogTitle>
                <AlertDialogDescription>This resets the selected goal and checklist for this server in this browser. It won’t change server settings.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={() => {
                  clearConfirmed.current = true;
                  update(createSetupProgress(), true);
                }}>Clear progress</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
      {hasAuthority && <SetupPlan
        storageKey={storageKey ? storageKey + ':plan' : null}
        guildId={guildId}
        evidence={planEvidence}
        selected={goal.key}
        checked={progress.checked}
        onReviewGoal={key => {
          update({ ...progress, selected: key });
          onReviewPrerequisite(prefix + '-setup-goal-' + key);
        }}
        onReviewPrerequisite={onReviewPrerequisite}
      />}
    </section>
  );
}
