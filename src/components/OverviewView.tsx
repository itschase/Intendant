import { ArrowRight, RefreshCw, ShieldCheck } from 'lucide-react';
import type { AuditRecord, GuildDetail } from '../../shared/types';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { StatusBadge, type StatusTone } from '@/components/StatusBadge';
import { outcomeLabel, outcomeToTone } from '@/lib/audit-format';

interface OverviewViewProps {
  detail: GuildDetail;
  isFixture: boolean;
  isRefreshing: boolean;
  onRefreshDiagnostics: () => void;
  onNavigate: (tab: 'overview' | 'setup' | 'activity') => void;
  onSelectAudit: (record: AuditRecord) => void;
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
      return { tone: 'danger', label: 'Error' };
    case 'warning':
      return { tone: 'warning', label: 'Warning' };
    case 'unknown':
    default:
      return { tone: 'unknown', label: 'Unknown' };
  }
}

export function OverviewView({
  detail,
  isFixture,
  isRefreshing,
  onRefreshDiagnostics,
  onNavigate,
  onSelectAudit,
}: OverviewViewProps) {
  const installInfo = installationBadge(detail.botAccess.installationStatus);
  const recentAudit = detail.auditEvents.slice(0, 4);

  const primaryAttention = detail.attention[0] ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            {detail.guild.name}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            <span className="font-mono text-xs tabular-nums">ID {detail.guild.id}</span>
            <span aria-hidden="true"> · </span>
            <span>
              {isFixture ? 'Simulated check:' : 'Last checked:'}{' '}
              <span className="font-mono text-xs tabular-nums">
                {detail.botAccess.checkedAt}
              </span>
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isFixture ? (
            <Button
              variant="outline"
              size="sm"
              disabled
              title="Live Discord refresh is not connected in this fixture preview"
            >
              Not connected in this demo
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={onRefreshDiagnostics}
              disabled={isRefreshing}
            >
              <RefreshCw
                className={`size-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{isRefreshing ? 'Checking...' : 'Run live check'}</span>
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onNavigate('setup')}
          >
            <span>Inspect permissions</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {primaryAttention ? (
        <Alert className="bg-card">
          <AlertTitle className="flex flex-wrap items-center gap-2 text-sm font-medium">
            <StatusBadge
              tone={severityBadge(primaryAttention.severity).tone}
              label={severityBadge(primaryAttention.severity).label}
            />
            <span>{primaryAttention.title}</span>
          </AlertTitle>
          <AlertDescription className="mt-2 space-y-1.5 text-sm text-muted-foreground">
            <p>{primaryAttention.reason}</p>
            <p className="text-foreground">
              <span className="font-medium">Next step:</span> {primaryAttention.nextStep}
            </p>
            {primaryAttention.affectedTarget ? (
              <p className="font-mono text-xs tabular-nums text-muted-foreground">
                Target: {primaryAttention.affectedTarget}
                {primaryAttention.checkedAt
                  ? ` · ${isFixture ? 'Simulated time' : 'Checked'}: ${primaryAttention.checkedAt}`
                  : ''}
              </p>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : (
        <Alert className="bg-card">
          <ShieldCheck className="size-4" aria-hidden="true" />
          <AlertTitle className="text-sm font-medium">
            Phase 0 baseline verified
          </AlertTitle>
          <AlertDescription className="text-sm text-muted-foreground">
            Installation, user management authority, and baseline bot permissions are healthy for{' '}
            {detail.guild.name}. Per-channel overwrites remain marked unknown in Phase 0.
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-medium">
            Server status summary
          </CardTitle>
          <CardDescription>
            Independent checks for your current Discord authority, bot installation, and Phase 0 Diagnostics module.
          </CardDescription>
        </CardHeader>
        <CardContent className="divide-y divide-border p-0">
          <div className="flex flex-col gap-2 px-6 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-0.5">
              <p className="text-sm font-medium text-foreground">Bot installation</p>
              <p className="text-xs text-muted-foreground">
                {detail.botAccess.summary}
              </p>
            </div>
            <StatusBadge tone={installInfo.tone} label={installInfo.label} />
          </div>

          <div className="flex flex-col gap-2 px-6 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-0.5">
              <p className="text-sm font-medium text-foreground">
                Your server authority
              </p>
              <p className="text-xs text-muted-foreground">
                Checked server-side via Discord guild membership ({authorityLabel(detail.userAuthority.reason)}).
              </p>
            </div>
            <StatusBadge
              tone={detail.userAuthority.authorized ? 'success' : 'danger'}
              label={authorityLabel(detail.userAuthority.reason)}
            />
          </div>

          <div className="flex flex-col gap-2 px-6 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-0.5">
              <p className="text-sm font-medium text-foreground">
                Module: {detail.module.name}
              </p>
              <p className="text-xs text-muted-foreground">
                {detail.module.description}
              </p>
            </div>
            <StatusBadge
              tone={detail.module.enabled ? 'success' : 'warning'}
              label={detail.module.enabled ? 'Enabled' : 'Disabled'}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4 pb-3">
          <div>
            <CardTitle className="text-base font-medium">
              {isFixture ? 'Example activity' : 'Recent audit activity'}
            </CardTitle>
            <CardDescription>
              {isFixture
                ? 'Sample records for this server only. Select any record to inspect scope and metadata.'
                : 'Recent guild-scoped outcomes from /intendant check and dashboard checks.'}
            </CardDescription>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onNavigate('activity')}
            className="shrink-0"
          >
            View all
          </Button>
        </CardHeader>
        <Separator />
        <CardContent className="p-0">
          {recentAudit.length === 0 ? (
            <div className="px-6 py-8 text-sm text-muted-foreground">
              No audit records recorded for {detail.guild.name} yet. Run{' '}
              <code className="font-mono text-xs text-foreground">/intendant check</code>{' '}
              in Discord or trigger a live diagnostic check.
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {recentAudit.map((record) => (
                <li key={record.id}>
                  <button
                    type="button"
                    onClick={() => onSelectAudit(record)}
                    className="flex w-full flex-col gap-2 px-6 py-3.5 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/60 focus-visible:outline-none sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="truncate text-sm font-medium text-foreground">
                        {isFixture ? 'Example audit record · ' : ''}
                        {record.action}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {record.actorLabel}
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono tabular-nums">
                          {record.createdAt}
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
        </CardContent>
      </Card>
    </div>
  );
}
