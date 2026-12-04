import { RefreshCw, ShieldAlert } from 'lucide-react';
import type { GuildDetail, PermissionCheckStatus } from '../../shared/types';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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

interface SetupViewProps {
  detail: GuildDetail;
  isFixture: boolean;
  isUpdating: boolean;
  actionError: string | null;
  actionFeedback: string | null;
  onRefreshDiagnostics: () => void;
  onToggleDiagnostics: (nextEnabled: boolean) => void;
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

export function SetupView({
  detail,
  isFixture,
  isUpdating,
  actionError,
  actionFeedback,
  onRefreshDiagnostics,
  onToggleDiagnostics,
}: SetupViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Setup &amp; Permissions
          </h1>
          <p className="text-sm text-muted-foreground">
            Installation status, your server access, and bot capabilities for{' '}
            <span className="font-medium text-foreground">{detail.guild.name}</span>.
          </p>
        </div>

        <div className="shrink-0">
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
              disabled={isUpdating}
            >
              <RefreshCw
                className={`size-3.5 ${isUpdating ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{isUpdating ? 'Checking...' : 'Run a check'}</span>
            </Button>
          )}
        </div>
      </div>

      {actionError ? (
        <Alert variant="destructive">
          <AlertTitle className="text-sm font-medium">Update failed</AlertTitle>
          <AlertDescription className="text-sm">{actionError}</AlertDescription>
        </Alert>
      ) : null}

      <section aria-labelledby="diagnostics-control-heading" className="rounded-lg border border-border bg-card">
        <div className="divide-y divide-border">
          <div className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5">
                <label
                  id="diagnostics-control-heading"
                  htmlFor="diagnostics-toggle"
                  className="text-sm font-medium text-foreground"
                >
                  Enable Diagnostics
                </label>
                <StatusBadge
                  tone={detail.module.enabled ? 'success' : 'warning'}
                  label={detail.module.enabled ? 'Enabled' : 'Disabled'}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                When turned off, <code className="font-mono">/intendant check</code> records that Diagnostics are disabled without inspecting bot permissions.
              </p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {actionFeedback ? (
                <span
                  role="status"
                  aria-live="polite"
                  className="text-xs text-muted-foreground"
                >
                  {actionFeedback}
                </span>
              ) : isFixture ? (
                <span className="text-xs text-muted-foreground">
                  Read-only in demo
                </span>
              ) : null}
              <Switch
                id="diagnostics-toggle"
                checked={detail.module.enabled}
                disabled={isUpdating || isFixture}
                onCheckedChange={(checked) => onToggleDiagnostics(checked)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:divide-x sm:divide-y-0">
            <div className="px-5 py-3.5 space-y-1">
              <p className="text-xs text-muted-foreground">Bot installation</p>
              <p className="text-sm font-medium text-foreground">
                {detail.botAccess.installationStatus === 'installed'
                  ? 'Installed on server'
                  : detail.botAccess.installationStatus === 'not_installed'
                    ? 'Not installed'
                    : detail.botAccess.installationStatus === 'unavailable'
                      ? 'Could not verify'
                      : 'Unknown'}
              </p>
              <p className="text-xs text-muted-foreground">
                Checked {formatLocalTime(detail.botAccess.checkedAt, isFixture)}
              </p>
            </div>
            <div className="px-5 py-3.5 space-y-1">
              <p className="text-xs text-muted-foreground">Your server access</p>
              <p className="text-sm font-medium text-foreground">
                {detail.userAuthority.reason === 'owner'
                  ? 'Server Owner'
                  : detail.userAuthority.reason === 'administrator'
                    ? 'Administrator'
                    : detail.userAuthority.reason === 'manage_guild'
                      ? 'Manage Server'
                      : 'Not authorized'}
              </p>
              <p className="text-xs text-muted-foreground">
                Verified from Discord server membership
              </p>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="bot-permissions-heading" className="rounded-lg border border-border bg-card">
        <div className="px-5 py-3.5 space-y-1">
          <h2 id="bot-permissions-heading" className="text-sm font-semibold text-foreground">
            Bot permissions
          </h2>
          <p className="text-xs text-muted-foreground">
            {detail.botAccess.channelScopeNote}
          </p>
        </div>
        <Separator />

        {detail.botAccess.permissions.length === 0 ? (
          <div className="px-5 py-6 text-sm text-muted-foreground">
            {detail.botAccess.summary}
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
                        <TableCell className="pl-5 font-medium text-foreground align-top whitespace-normal">
                          <div>{perm.label}</div>
                          <span className="text-xs font-normal text-muted-foreground">
                            {perm.requiredForPhase0
                              ? 'Required for /intendant check'
                              : 'Baseline / informational'}
                          </span>
                        </TableCell>
                        <TableCell className="align-top">
                          <StatusBadge tone={badge.tone} label={badge.label} />
                        </TableCell>
                        <TableCell className="pr-5 text-sm text-muted-foreground align-top whitespace-normal">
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
                    <p className="text-xs text-muted-foreground leading-relaxed">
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
        <AlertTitle className="text-sm font-medium">
          About Discord Administrator permission
        </AlertTitle>
        <AlertDescription className="text-sm text-muted-foreground">
          Intendant asks for minimal permissions by default and does not require Administrator. If a server owner grants Administrator to the bot, Intendant surfaces that broad grant here—it still cannot bypass Discord role hierarchy, and it never grants dashboard access to members.
        </AlertDescription>
      </Alert>
    </div>
  );
}
