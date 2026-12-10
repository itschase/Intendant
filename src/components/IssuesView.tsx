import { administratorRequiredCopy, hasServerAdministrator } from '../../shared/server-permission-lock';
import { useMemo, useState } from 'react';
import {
  IconBell as Bell,
  IconCheck as Check,
  IconRefresh as RefreshCw,
  IconRotate as RotateCcw,
  IconSearch as Search,
} from '@tabler/icons-react';
import type {
  AttentionNotice,
  AuditRecord,
  GuildDetail,
  GuildIssue,
  IssueLifecycleStatus,
  IssueSeverity,
} from '../../shared/types';
import { StatusBadge, type StatusTone } from '@/components/StatusBadge';
import { DiagnosticsHandoff } from '@/components/DiagnosticsHandoff';
import { DeliveryDesk } from '@/components/DeliveryDesk';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  formatActionLabel,
  formatLocalTime,
  outcomeLabel,
  outcomeToTone,
} from '@/lib/audit-format';
import type { IssueSeverityFilter, IssueStatusFilter } from '@/lib/routing';

const SEVERITY: Record<IssueSeverity, { tone: StatusTone; label: string }> = {
  error: { tone: 'danger', label: 'Action needed' },
  warning: { tone: 'warning', label: 'Needs attention' },
  unknown: { tone: 'unknown', label: 'Unverified' },
};

const LIFECYCLE_LABELS: Record<IssueLifecycleStatus, string> = {
  open: 'Open',
  acknowledged: 'Acknowledged',
  resolved: 'Resolved',
  reopened: 'Reopened',
};

interface IssuesViewProps {
  detail: GuildDetail;
  accountId?: string;
  isFixture: boolean;
  isRefreshing: boolean;
  actionError: string | null;
  searchQuery?: string;
  statusFilter?: IssueStatusFilter;
  severityFilter?: IssueSeverityFilter;
  selectedIssueId?: string | null;
  mutatingIssueId?: string | null;
  onSearchChange?: (q: string) => void;
  onStatusFilterChange?: (status: IssueStatusFilter) => void;
  onSeverityFilterChange?: (severity: IssueSeverityFilter) => void;
  onSelectIssue?: (issueId: string | null) => void;
  onAcknowledgeIssue?: (issueId: string) => void;
  onReopenIssue?: (issueId: string) => void;
  onSelectAudit?: (record: AuditRecord) => void;
  onRefresh: () => void;
  onOpenSetup: () => void;
  onOpenActivity: () => void;
}

function noticeToSyntheticIssue(notice: AttentionNotice, detail: GuildDetail): GuildIssue {
  const ts = notice.checkedAt ?? detail.botAccess.checkedAt;
  return {
    id: notice.id,
    guildId: detail.guild.id,
    issueKey: `${notice.id}:${detail.guild.id}`,
    ruleKey: notice.id,
    targetId: detail.guild.id,
    severity: notice.severity,
    status: 'open',
    title: notice.title,
    affectedTarget: notice.affectedTarget,
    reason: notice.reason,
    expectedResult: 'Verified healthy status for this check.',
    observedResult: notice.reason,
    suggestedFix: notice.nextStep,
    evidence: null,
    stale: false,
    firstSeenAt: ts,
    lastSeenAt: ts,
    lastVerifiedAt: ts,
    acknowledgedAt: null,
    acknowledgedByUserId: null,
    resolvedAt: null,
    reopenedAt: null,
    lastAuditEventId: detail.auditEvents[0]?.id ?? null,
  };
}

export default function IssuesView({
  detail,
  accountId,
  isFixture,
  isRefreshing,
  actionError,
  searchQuery: controlledQ,
  statusFilter: controlledStatus,
  severityFilter: controlledSeverity,
  selectedIssueId: controlledSelectedId,
  mutatingIssueId,
  onSearchChange,
  onStatusFilterChange,
  onSeverityFilterChange,
  onSelectIssue,
  onAcknowledgeIssue,
  onReopenIssue,
  onSelectAudit,
  onRefresh,
  onOpenSetup,
  onOpenActivity,
}: IssuesViewProps) {
  const [area, setArea] = useState<'all' | 'installation' | 'permissions' | 'settings'>('all');
  const [localQ, setLocalQ] = useState('');
  const [localStatus, setLocalStatus] = useState<IssueStatusFilter>('all');
  const [localSeverity, setLocalSeverity] = useState<IssueSeverityFilter>('all');
  const [localSelectedId, setLocalSelectedId] = useState<string | null>(null);

  const searchQuery = controlledQ ?? localQ;
  const statusFilter = controlledStatus ?? localStatus;
  const severityFilter = controlledSeverity ?? localSeverity;
  const selectedIssueId = controlledSelectedId !== undefined ? controlledSelectedId : localSelectedId;

  const setSearch = (next: string) => {
    if (onSearchChange) onSearchChange(next);
    else setLocalQ(next);
  };
  const setStatus = (next: IssueStatusFilter) => {
    if (onStatusFilterChange) onStatusFilterChange(next);
    else setLocalStatus(next);
  };
  const setSeverity = (next: IssueSeverityFilter) => {
    if (onSeverityFilterChange) onSeverityFilterChange(next);
    else setLocalSeverity(next);
  };
  const setSelected = (next: string | null) => {
    if (onSelectIssue) onSelectIssue(next);
    else setLocalSelectedId(next);
  };

  const issuesList = useMemo<GuildIssue[]>(() => {
    if (detail.issues && detail.issues.length > 0) {
      return detail.issues;
    }
    return detail.attention.map((n) => noticeToSyntheticIssue(n, detail));
  }, [detail]);

  const filteredIssues = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return issuesList.filter((issue) => {
      const checkArea = issue.ruleKey === 'bot-not-installed' ? 'installation'
        : issue.ruleKey === 'diagnostics-disabled' ? 'settings' : 'permissions';
      if (area !== 'all' && checkArea !== area) return false;
      if (statusFilter !== 'all' && issue.status !== statusFilter) return false;
      if (severityFilter !== 'all' && issue.severity !== severityFilter) return false;
      if (!q) return true;
      return (
        issue.title.toLowerCase().includes(q) ||
        issue.reason.toLowerCase().includes(q) ||
        issue.suggestedFix.toLowerCase().includes(q) ||
        (issue.affectedTarget ?? '').toLowerCase().includes(q)
      );
    });
  }, [issuesList, searchQuery, statusFilter, severityFilter, area]);

  const selectedIssue = useMemo(
    () => (selectedIssueId ? issuesList.find((i) => i.id === selectedIssueId) ?? null : null),
    [issuesList, selectedIssueId],
  );

  const linkedAudits = useMemo(() => {
    if (!selectedIssue) return [];
    return detail.auditEvents.filter((event) => {
      if (event.guildId !== selectedIssue.guildId) return false;
      if (selectedIssue.lastAuditEventId && event.id === selectedIssue.lastAuditEventId) return true;
      if (event.detail && event.detail.issueId === selectedIssue.id) return true;
      return (
        event.action === 'intendant.check' ||
        event.action === 'diagnostics.refresh' ||
        event.action === 'module.toggle'
      );
    });
  }, [detail.auditEvents, selectedIssue]);

  const hasFilters =
    area !== 'all' || statusFilter !== 'all' || severityFilter !== 'all' || searchQuery.trim() !== '';

  const canMutateLifecycle = Boolean(detail.issues && detail.issues.length > 0);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="text-[28px] sm:text-[30px] leading-[1.2] font-semibold text-foreground">
            Diagnostics
          </h1>
          <p className="break-words text-sm text-muted-foreground">
            Server checks and delivery problems for {detail.guild.name}.
          </p>
          <p className="text-sm text-muted-foreground" role="status">
            {isRefreshing ? (
              'Checking Discord…'
            ) : (
              <>
                Latest check:{' '}
                <span className="tabular-nums text-foreground">
                  {formatLocalTime(detail.botAccess.checkedAt, isFixture)}
                </span>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {detail.userAuthority.authorized && <DiagnosticsHandoff key={String(accountId) + ':' + detail.guild.id + ':' + String(isFixture)}
            detail={detail} issues={filteredIssues} fixture={isFixture} refreshing={isRefreshing} checkFailed={!!actionError} />}
          {hasServerAdministrator(detail.botAccess) && <Button variant="outline" size="sm" onClick={onOpenActivity}>
            View audit activity
          </Button>}
          {!isFixture && (
            <Button size="sm" onClick={onRefresh} disabled={isRefreshing}>
              <RefreshCw
                className={isRefreshing ? 'size-3.5 motion-safe:animate-spin' : 'size-3.5'}
                aria-hidden="true"
              />
              {isRefreshing ? 'Checking…' : 'Run a check'}
            </Button>
          )}
        </div>
      </header>
      {detail.botAccess.hasAdministratorGrant === false && (
        <div className="rounded-md border border-border bg-card p-3 text-sm">
          <p className="font-medium">Features paused for this server</p>
          <p className="mt-1 text-muted-foreground">{administratorRequiredCopy}</p>
        </div>
      )}

      {hasServerAdministrator(detail.botAccess) && <DeliveryDesk key={detail.guild.id} guildId={detail.guild.id} accountId={accountId} fixture={isFixture} />}

      {actionError && (
        <Alert variant="destructive">
          <AlertTitle>Check failed</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      )}

      {issuesList.length > 0 && (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Filter by check area" className="flex flex-wrap gap-1.5">
              {(['all', 'installation', 'permissions', 'settings'] as const).map((key) => (
                <Button key={key} type="button" size="sm" variant={key === area ? 'secondary' : 'ghost'}
                  aria-pressed={key === area} onClick={() => setArea(key)}>
                  {key === 'all' ? 'All checks' : key[0].toUpperCase() + key.slice(1)}
                </Button>
              ))}
            </div>
            <div role="group" aria-label="Filter issues by lifecycle status" className="flex flex-wrap gap-1.5">
              {(
                [
                  { value: 'all', label: 'All states' },
                  { value: 'open', label: 'Open' },
                  { value: 'reopened', label: 'Reopened' },
                  { value: 'acknowledged', label: 'Acknowledged' },
                  { value: 'resolved', label: 'Resolved' },
                ] as const
              ).map((opt) => (
                <Button
                  key={opt.value}
                  type="button"
                  size="sm"
                  variant={statusFilter === opt.value ? 'default' : 'outline'}
                  aria-pressed={statusFilter === opt.value}
                  onClick={() => setStatus(opt.value)}
                >
                  {opt.label}
                </Button>
              ))}
            </div>

            <div role="group" aria-label="Filter issues by severity" className="flex flex-wrap gap-1.5">
              {(
                [
                  { value: 'all', label: 'All severities' },
                  { value: 'error', label: 'Action needed' },
                  { value: 'warning', label: 'Needs attention' },
                  { value: 'unknown', label: 'Unverified' },
                ] as const
              ).map((opt) => (
                <Button
                  key={opt.value}
                  type="button"
                  size="sm"
                  variant={severityFilter === opt.value ? 'secondary' : 'ghost'}
                  aria-pressed={severityFilter === opt.value}
                  onClick={() => setSeverity(opt.value)}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="relative w-full lg:w-64">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search issues or fixes"
              aria-label="Search issues or fixes"
              className="h-8 pl-8 text-sm"
            />
          </div>
        </div>
      )}

      {filteredIssues.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <Bell className="size-5 text-muted-foreground" aria-hidden="true" />
            <EmptyTitle>
              {hasFilters ? 'No issues match these filters' : 'No issues reported'}
            </EmptyTitle>
            <EmptyDescription>
              {hasFilters
                ? `No persisted findings for ${detail.guild.name} match your active filters.`
                : 'Intendant checks installation, Administrator access, role placement, and Diagnostics settings.'}
            </EmptyDescription>
          </EmptyHeader>
          {hasFilters ? (
            <EmptyContent>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setArea('all');
                  setStatus('all');
                  setSeverity('all');
                  setSearch('');
                }}
              >
                Clear filters
              </Button>
            </EmptyContent>
          ) : null}
        </Empty>
      ) : (
        <ul aria-label="Current issues" className="space-y-3">
          {filteredIssues.map((issue) => (
            <li key={issue.id}>
              <Card className="gap-3 py-4">
                <CardHeader className="gap-2 px-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold">{issue.title}</h2>
                      <StatusBadge {...SEVERITY[issue.severity]} />
                      <Badge variant="outline" className="text-[12px] font-medium">
                        {LIFECYCLE_LABELS[issue.status]}
                      </Badge>
                      {issue.stale ? (
                        <Badge variant="outline" className="text-[12px] font-medium">
                          Stale (latest check failed)
                        </Badge>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {canMutateLifecycle && (issue.status === 'open' || issue.status === 'reopened') && onAcknowledgeIssue ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={mutatingIssueId === issue.id}
                          onClick={() => onAcknowledgeIssue(issue.id)}
                        >
                          <Check className="size-3.5" aria-hidden="true" />
                          <span>Acknowledge</span>
                        </Button>
                      ) : null}
                      {canMutateLifecycle && (issue.status === 'acknowledged' || issue.status === 'resolved') && onReopenIssue ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={mutatingIssueId === issue.id}
                          onClick={() => onReopenIssue(issue.id)}
                        >
                          <RotateCcw className="size-3.5" aria-hidden="true" />
                          <span>Reopen</span>
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setSelected(issue.id)}
                      >
                        Details
                      </Button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
                    {issue.affectedTarget ? (
                      <span className="break-words">{issue.affectedTarget}</span>
                    ) : null}
                    <span className="tabular-nums">
                      First seen: {formatLocalTime(issue.firstSeenAt, isFixture)}
                    </span>
                    <span className="tabular-nums">
                      Last verified: {issue.lastVerifiedAt ? formatLocalTime(issue.lastVerifiedAt, isFixture) : 'Not verified yet'}
                    </span>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 px-4 text-sm">
                  <p className="leading-relaxed text-muted-foreground">{issue.reason}</p>
                  <div className="rounded-md border border-border bg-muted/30 p-3">
                    <p className="font-medium">Suggested fix</p>
                    <p className="mt-1 leading-relaxed text-muted-foreground">{issue.suggestedFix}</p>
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {issuesList.length > 0 && (
        <Button variant="outline" onClick={onOpenSetup}>
          Open server setup
        </Button>
      )}

      <Sheet
        open={selectedIssue !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <SheetContent side="right" className="w-full sm:max-w-lg overflow-y-auto">
          {selectedIssue ? (
            <>
              <SheetHeader className="space-y-2 pr-6">
                <StatusBadge className="w-fit" {...SEVERITY[selectedIssue.severity]} />
                <SheetTitle>{selectedIssue.title}</SheetTitle>
                <SheetDescription>
                  Status: {LIFECYCLE_LABELS[selectedIssue.status]}
                  {selectedIssue.stale ? ' · Evidence preserved from last verified check' : ''}
                </SheetDescription>
              </SheetHeader>

              <div className="mt-6 space-y-5 px-4 pb-6 text-sm">
                <div className="space-y-2 rounded-md border border-border bg-muted/20 p-3.5">
                  <p className="font-medium text-foreground">Expected vs. observed</p>
                  <dl className="space-y-2 text-[13px]">
                    <div>
                      <dt className="text-muted-foreground">Expected</dt>
                      <dd className="text-foreground">{selectedIssue.expectedResult}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Observed</dt>
                      <dd className="text-foreground">{selectedIssue.observedResult}</dd>
                    </div>
                  </dl>
                </div>

                <div className="space-y-1.5">
                  <p className="font-medium text-foreground">Suggested fix</p>
                  <p className="leading-relaxed text-muted-foreground">
                    {selectedIssue.suggestedFix}
                  </p>
                </div>

                <Separator />

                <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-[13px]">
                  <div>
                    <dt className="text-muted-foreground">First seen</dt>
                    <dd className="tabular-nums text-foreground">
                      {formatLocalTime(selectedIssue.firstSeenAt, isFixture)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Last verified</dt>
                    <dd className="tabular-nums text-foreground">
                      {selectedIssue.lastVerifiedAt
                        ? formatLocalTime(selectedIssue.lastVerifiedAt, isFixture)
                        : 'Not verified'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Check key</dt>
                    <dd className="font-mono text-foreground">{selectedIssue.ruleKey}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Issue ID</dt>
                    <dd className="font-mono text-foreground break-all">{selectedIssue.id}</dd>
                  </div>
                </dl>

                {canMutateLifecycle ? (
                  <div className="flex flex-wrap gap-2">
                    {(selectedIssue.status === 'open' || selectedIssue.status === 'reopened') && onAcknowledgeIssue ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={mutatingIssueId === selectedIssue.id}
                        onClick={() => onAcknowledgeIssue(selectedIssue.id)}
                      >
                        <Check className="size-3.5" aria-hidden="true" />
                        <span>Acknowledge issue</span>
                      </Button>
                    ) : null}
                    {(selectedIssue.status === 'acknowledged' || selectedIssue.status === 'resolved') && onReopenIssue ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={mutatingIssueId === selectedIssue.id}
                        onClick={() => onReopenIssue(selectedIssue.id)}
                      >
                        <RotateCcw className="size-3.5" aria-hidden="true" />
                        <span>Reopen issue</span>
                      </Button>
                    ) : null}
                    <Button size="sm" variant="ghost" onClick={onOpenSetup}>
                      Open Setup
                    </Button>
                  </div>
                ) : null}

                <Separator />

                <div className="space-y-2">
                  <p className="font-medium text-foreground">Linked audit activity</p>
                  {linkedAudits.length === 0 ? (
                    <p className="text-[13px] text-muted-foreground">
                      No audit records linked to this issue yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-border rounded-md border border-border">
                      {linkedAudits.slice(0, 6).map((audit) => (
                        <li key={audit.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelected(null);
                              if (onSelectAudit) onSelectAudit(audit);
                              else onOpenActivity();
                            }}
                            className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors hover:bg-accent/70"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-[13px] font-medium text-foreground">
                                {formatActionLabel(audit.action)}
                              </p>
                              <p className="truncate text-[12px] text-muted-foreground tabular-nums">
                                {audit.actorLabel} · {formatLocalTime(audit.createdAt, isFixture)}
                              </p>
                            </div>
                            <StatusBadge
                              tone={outcomeToTone(audit.outcome)}
                              label={outcomeLabel(audit.outcome)}
                            />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
