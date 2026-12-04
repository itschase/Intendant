import { RefreshCw, ShieldAlert } from 'lucide-react';
import type { GuildDetail, PermissionCheckStatus } from '../../shared/types';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { StatusBadge, type StatusTone } from '@/components/StatusBadge';

interface SetupViewProps {
  detail: GuildDetail;
  isFixture: boolean;
  isUpdating: boolean;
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
  onRefreshDiagnostics,
  onToggleDiagnostics,
}: SetupViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Setup &amp; Permissions
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Installation, human authority, and bot capability diagnostics for{' '}
            <span className="font-medium text-foreground">{detail.guild.name}</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isFixture ? (
            <Button
              variant="outline"
              size="sm"
              disabled
              title="Discord OAuth and bot installation are not connected in this fixture preview"
            >
              Connect in future integration
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={onRefreshDiagnostics}
              disabled={isUpdating}
            >
              <RefreshCw
                className={`size-3.5 ${isUpdating ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{isUpdating ? 'Checking...' : 'Refresh diagnostics'}</span>
            </Button>
          )}
        </div>
      </div>

      {isFixture ? (
        <Alert className="bg-card">
          <AlertTitle className="text-sm font-medium">
            Not connected in this demo
          </AlertTitle>
          <AlertDescription className="text-sm text-muted-foreground">
            Live Discord OAuth, bot installation links, and Cloudflare D1 writes are inactive in this visual preview. In staging, Intendant runs four separate checks: bot installation, current user server authority, guild-level bot permissions, and channel-specific overwrites where supported.
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-medium">
            Diagnostics module control
          </CardTitle>
          <CardDescription>
            Disabling Diagnostics prevents <code className="font-mono text-xs">/intendant check</code> from inspecting live bot permissions on this server while still recording a <code className="font-mono text-xs">disabled</code> audit entry.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <StatusBadge
              tone={detail.module.enabled ? 'success' : 'warning'}
              label={detail.module.enabled ? 'Enabled' : 'Disabled'}
            />
            <span className="text-sm text-muted-foreground">
              {detail.module.enabled
                ? 'Active for this server only'
                : 'Paused for this server only'}
            </span>
          </div>

          <Button
            variant={detail.module.enabled ? 'outline' : 'default'}
            size="sm"
            disabled={isUpdating || isFixture}
            onClick={() => onToggleDiagnostics(!detail.module.enabled)}
            title={
              isFixture
                ? 'Not connected in this demo'
                : undefined
            }
          >
            {isFixture
              ? 'Not connected in this demo'
              : detail.module.enabled
                ? 'Disable Diagnostics'
                : 'Enable Diagnostics'}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-medium">
            Permission &amp; capability breakdown
          </CardTitle>
          <CardDescription>
            {detail.botAccess.channelScopeNote}
          </CardDescription>
        </CardHeader>
        <Separator />
        <CardContent className="p-0">
          {detail.botAccess.permissions.length === 0 ? (
            <div className="px-6 py-6 text-sm text-muted-foreground">
              {detail.botAccess.summary}
            </div>
          ) : (
            <>
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-6">Capability</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="pr-6">Explanation</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.botAccess.permissions.map((perm) => {
                      const badge = permissionTone(perm.status);
                      return (
                        <TableRow key={perm.key}>
                          <TableCell className="pl-6 font-medium text-foreground align-top whitespace-normal">
                            <div>{perm.label}</div>
                            {perm.requiredForPhase0 ? (
                              <span className="text-xs font-normal text-muted-foreground">
                                Required for Phase 0
                              </span>
                            ) : (
                              <span className="text-xs font-normal text-muted-foreground">
                                Baseline / informational
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="align-top">
                            <StatusBadge tone={badge.tone} label={badge.label} />
                          </TableCell>
                          <TableCell className="pr-6 text-sm text-muted-foreground align-top whitespace-normal">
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
                    <div key={perm.key} className="space-y-2 px-6 py-4">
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
        </CardContent>
      </Card>

      <Alert className="bg-card">
        <ShieldAlert className="size-4" aria-hidden="true" />
        <AlertTitle className="text-sm font-medium">
          About Discord Administrator permission
        </AlertTitle>
        <AlertDescription className="text-sm text-muted-foreground">
          Phase 0 uses minimal permissions by default and does not require Administrator. If a server owner later chooses to grant Administrator to the bot, Intendant surfaces that broad grant here—it still cannot bypass Discord role hierarchy, and it never authorizes human dashboard users.
        </AlertDescription>
      </Alert>
    </div>
  );
}
