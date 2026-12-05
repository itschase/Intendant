import { Bell, RefreshCw } from 'lucide-react';
import type { AttentionNotice, GuildDetail } from '../../shared/types';
import { StatusBadge, type StatusTone } from '@/components/StatusBadge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { formatLocalTime } from '@/lib/audit-format';

const SEVERITY: Record<AttentionNotice['severity'], { tone: StatusTone; label: string }> = {
  error: { tone: 'danger', label: 'Action needed' },
  warning: { tone: 'warning', label: 'Needs attention' },
  unknown: { tone: 'unknown', label: 'Unverified' },
};

interface IssuesViewProps {
  detail: GuildDetail;
  isFixture: boolean;
  isRefreshing: boolean;
  actionError: string | null;
  onRefresh: () => void;
  onOpenSetup: () => void;
  onOpenActivity: () => void;
}

export default function IssuesView({
  detail,
  isFixture,
  isRefreshing,
  actionError,
  onRefresh,
  onOpenSetup,
  onOpenActivity,
}: IssuesViewProps) {
  const { attention, botAccess, guild } = detail;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Issues</h1>
          <p className="break-words text-sm text-muted-foreground">
            Setup and access findings for {guild.name}.
          </p>
          <p className="text-sm text-muted-foreground" role="status">
            {isRefreshing ? 'Checking Discord…' : (
              <>Latest check: {formatLocalTime(botAccess.checkedAt, isFixture)}</>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={onOpenActivity}>
            View audit activity
          </Button>
          {!isFixture && (
            <Button size="sm" onClick={onRefresh} disabled={isRefreshing}>
              <RefreshCw className={isRefreshing ? 'size-3.5 motion-safe:animate-spin' : 'size-3.5'} aria-hidden="true" />
              {isRefreshing ? 'Checking…' : 'Run a check'}
            </Button>
          )}
        </div>
      </header>

      {actionError && (
        <Alert variant="destructive">
          <AlertTitle>Check failed</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      )}

      {attention.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <Bell className="size-5 text-muted-foreground" aria-hidden="true" />
            <EmptyTitle>No issues reported</EmptyTitle>
            <EmptyDescription>
              Intendant checks installation, Administrator access, role placement, and Diagnostics settings.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul aria-label="Current issues" className="space-y-3">
          {attention.map((notice) => (
            <li key={notice.id}>
              <Card className="gap-3 py-4">
                <CardHeader className="gap-2 px-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold">{notice.title}</h2>
                    <StatusBadge {...SEVERITY[notice.severity]} />
                  </div>
                  {notice.affectedTarget && (
                    <p className="break-words text-sm text-muted-foreground">{notice.affectedTarget}</p>
                  )}
                </CardHeader>
                <CardContent className="space-y-3 px-4 text-sm">
                  <p className="leading-relaxed text-muted-foreground">{notice.reason}</p>
                  <div className="rounded-md border border-border bg-muted/30 p-3">
                    <p className="font-medium">Suggested fix</p>
                    <p className="mt-1 leading-relaxed text-muted-foreground">{notice.nextStep}</p>
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {attention.length > 0 && <Button variant="outline" onClick={onOpenSetup}>Open server setup</Button>}
    </div>
  );
}
