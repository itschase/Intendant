import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { IconHistory as History, IconRefresh as RefreshCw, IconSearch as Search } from '@tabler/icons-react';
import type {
  AuditOutcome,
  AuditRecord,
  DiscordNativeAuditEntry,
  DiscordNativeAuditResponse,
  GuildDetail,
} from '../../shared/types';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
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
import { StatusBadge } from '@/components/StatusBadge';
import {
  formatActionLabel,
  formatLocalTime,
  outcomeLabel,
  outcomeToTone,
} from '@/lib/audit-format';
import type { ActivityOutcomeFilter, ActivitySourceFilter } from '@/lib/routing';

interface ActivityViewProps {
  detail: GuildDetail;
  isFixture: boolean;
  source?: ActivitySourceFilter;
  outcomeFilter?: ActivityOutcomeFilter;
  searchQuery?: string;
  page?: number;
  discordAudit?: DiscordNativeAuditResponse | null;
  initialRoleAuditTarget?: string;
  loadingDiscordAudit?: boolean;
  discordAuditError?: string | null;
  onSourceChange?: (source: ActivitySourceFilter) => void;
  onOutcomeFilterChange?: (outcome: ActivityOutcomeFilter) => void;
  onSearchChange?: (q: string) => void;
  onPageChange?: (page: number) => void;
  onRefreshDiscordAudit?: () => void;
  renderNativeAuditAccessory?: (props: { guildId: string; entry: DiscordNativeAuditEntry }) => ReactNode;
  onSelectAudit: (record: AuditRecord) => void;
}

type FilterOption = 'all' | AuditOutcome;
const PAGE_SIZE = 10;
// MEMBER_KICK, MEMBER_BAN_ADD, MEMBER_BAN_REMOVE:
// https://docs.discord.com/developers/resources/audit-log#audit-log-events
const MODERATION_ACTION_TYPES = new Set([20, 22, 23]);
// Channel permission overwrites, member role changes, and role lifecycle actions.
const ROLE_CHANNEL_ACTION_TYPES = new Set([13, 14, 15, 25, 30, 31, 32]);
const DIRECT_ROLE_ACTION_TYPES = new Set([30, 31, 32]);
type NativeActionFilter = 'all' | 'moderation' | 'roles_channels' | 'role_lifecycle';
type NativeIdentityField = 'actorUserId' | 'targetId';
interface NativeAuditFilters {
  guildId: string;
  action: NativeActionFilter;
  query: string;
  actorUserId: string | null;
  targetId: string | null;
}

function emptyNativeFilters(guildId: string): NativeAuditFilters {
  return { guildId, action: 'all', query: '', actorUserId: null, targetId: null };
}
const NATIVE_ACTION_FILTERS: ReadonlyArray<{ value: NativeActionFilter; label: string }> = [
  { value: 'all', label: 'All actions' },
  { value: 'moderation', label: 'Moderation' },
  { value: 'roles_channels', label: 'Roles & channels' },
  { value: 'role_lifecycle', label: 'Direct role changes' },
];

export function ActivityView({
  detail,
  isFixture,
  source: controlledSource,
  outcomeFilter: controlledOutcome,
  searchQuery: controlledSearch,
  page: controlledPage,
  discordAudit,
  initialRoleAuditTarget,
  loadingDiscordAudit = false,
  discordAuditError = null,
  onSourceChange,
  onOutcomeFilterChange,
  onSearchChange,
  onPageChange,
  onRefreshDiscordAudit,
  renderNativeAuditAccessory,
  onSelectAudit,
}: ActivityViewProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (initialRoleAuditTarget) headingRef.current?.focus();
  }, [initialRoleAuditTarget]);
  const [localSource, setLocalSource] = useState<ActivitySourceFilter>('intendant');
  const [localOutcome, setLocalOutcome] = useState<FilterOption>('all');
  const [localSearch, setLocalSearch] = useState('');
  const [localPage, setLocalPage] = useState(1);
  const guildId = detail.guild.id;
  const [selectedAction, setSelectedAction] = useState<{ guildId: string; action: string } | null>(null);
  if (selectedAction && selectedAction.guildId !== guildId) setSelectedAction(null);
  const actionFilter = selectedAction?.guildId === guildId ? selectedAction.action : '';
  const [nativeFilters, setNativeFilters] = useState<NativeAuditFilters>(() => ({
    ...emptyNativeFilters(guildId),
    ...(controlledSource === 'discord' && initialRoleAuditTarget && /^[0-9]{17,20}$/.test(initialRoleAuditTarget)
      ? { action: 'role_lifecycle', targetId: initialRoleAuditTarget } : {}),
  }));
  // Search may contain moderation notes or target IDs; keep it out of the URL
  // and clear it before painting a different server.
  const currentNativeFilters = nativeFilters.guildId === guildId
    ? nativeFilters
    : emptyNativeFilters(guildId);
  if (currentNativeFilters !== nativeFilters) setNativeFilters(currentNativeFilters);
  const { action: nativeActionFilter, query: nativeSearchQuery, actorUserId: nativeActorId, targetId: nativeTargetId } = currentNativeFilters;
  const toggleNativeIdentity = (field: NativeIdentityField, id: string) => {
    setNativeFilters((previous) => {
      const scoped = previous.guildId === guildId ? previous : emptyNativeFilters(guildId);
      return { ...scoped, [field]: scoped[field] === id ? null : id };
    });
  };
  const scopedDiscordAudit = discordAudit?.guildId === guildId ? discordAudit : null;
  // The parent does not tag raw errors with a guild. Never render those errors verbatim.
  const nativeLoadFailed = Boolean(discordAuditError && (!discordAudit || scopedDiscordAudit));

  const source = controlledSource ?? localSource;
  const outcomeFilter = controlledOutcome ?? localOutcome;
  const searchQuery = controlledSearch ?? localSearch;
  const currentPage = controlledPage ?? localPage;

  const setSource = (next: ActivitySourceFilter) => {
    if (onSourceChange) onSourceChange(next);
    else setLocalSource(next);
  };
  const setOutcomeFilter = (next: FilterOption) => {
    if (onOutcomeFilterChange) onOutcomeFilterChange(next);
    else setLocalOutcome(next);
  };
  const setSearchQuery = (next: string) => {
    if (onSearchChange) onSearchChange(next);
    else setLocalSearch(next);
  };
  const setPage = (next: number) => {
    if (onPageChange) onPageChange(next);
    else setLocalPage(next);
  };

  const records = useMemo(() => detail.auditEvents.filter(record => record.guildId === guildId), [detail.auditEvents, guildId]);
  const actions = useMemo(() => [...new Set(records.map(record => record.action))].filter(Boolean)
    .sort((a, b) => formatActionLabel(a).localeCompare(formatActionLabel(b))), [records]);
  const matchingSearch = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return records.filter(item => {
      if (actionFilter && item.action !== actionFilter) return false;
      return !query || [formatActionLabel(item.action), item.actorLabel, item.summary]
        .some(value => value.toLowerCase().includes(query));
    });
  }, [records, actionFilter, searchQuery]);
  const resultCounts = useMemo(() => {
    const counts = new Map<AuditOutcome, number>();
    for (const entry of matchingSearch) counts.set(entry.outcome, (counts.get(entry.outcome) ?? 0) + 1);
    return counts;
  }, [matchingSearch]);
  const filtered = outcomeFilter === 'all' ? matchingSearch : matchingSearch.filter(item => item.outcome === outcomeFilter);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(currentPage, 1), totalPages);
  const pagedRecords = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

  const filteredNative = useMemo(() => {
    const entries = scopedDiscordAudit?.entries ?? [];
    const query = nativeSearchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (nativeActionFilter === 'moderation' && !MODERATION_ACTION_TYPES.has(entry.actionType)) return false;
      if (nativeActionFilter === 'roles_channels' && !ROLE_CHANNEL_ACTION_TYPES.has(entry.actionType)) return false;
      if (nativeActionFilter === 'role_lifecycle' && !DIRECT_ROLE_ACTION_TYPES.has(entry.actionType)) return false;
      if (nativeActorId !== null && entry.actorUserId !== nativeActorId) return false;
      if (nativeTargetId !== null && entry.targetId !== nativeTargetId) return false;
      return !query || [entry.actionLabel, entry.actorLabel, entry.targetId, entry.reason].some(
        (value) => value?.toLowerCase().includes(query),
      );
    });
  }, [scopedDiscordAudit?.entries, nativeSearchQuery, nativeActionFilter, nativeActorId, nativeTargetId]);

  const filterButtons: readonly FilterOption[] = [
    'all', 'ok', 'missing_permissions', 'disabled', 'denied', 'not_installed', 'unavailable', 'unknown',
  ];

  const hasActiveFilters = outcomeFilter !== 'all' || searchQuery.trim() !== '' || actionFilter !== '';
  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 ref={headingRef} tabIndex={-1} className="text-[28px] sm:text-[30px] leading-[1.2] font-semibold text-foreground">
          {isFixture ? 'Example Activity' : 'Activity'}
        </h1>
        <p className="text-sm font-normal leading-relaxed text-muted-foreground">
          {isFixture
            ? `Simulated audit history and Discord native audit log for ${detail.guild.name}.`
            : `Audit history for ${detail.guild.name}.`}
        </p>
      </div>

      <Tabs
        value={source}
        onValueChange={(val) => setSource(val as ActivitySourceFilter)}
        className="space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <TabsList>
            <TabsTrigger value="intendant">Intendant audit</TabsTrigger>
            <TabsTrigger value="discord">Discord native audit</TabsTrigger>
          </TabsList>

          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={source === 'discord' ? nativeSearchQuery : searchQuery}
              onChange={(e) => {
                const query = e.target.value;
                if (source === 'discord') setNativeFilters({ ...currentNativeFilters, query });
                else setSearchQuery(query);
              }}
              placeholder={source === 'discord' ? 'Filter by action, actor, target ID, or reason' : 'Filter by actor or summary'}
              aria-label={source === 'discord' ? 'Filter Discord audit by action, actor, target ID, or reason' : 'Filter activity by actor or summary'}
              className="h-8 pl-8 text-sm font-normal"
            />
          </div>
        </div>

        <TabsContent value="intendant" className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="intendant-audit-action" className="text-sm font-medium">Action</label>
              <Select value={actionFilter ? 'action:' + actionFilter : 'all'} onValueChange={value => {
                setSelectedAction(value === 'all' ? null : { guildId, action: value.slice(7) });
                setPage(1);
              }}>
                <SelectTrigger id="intendant-audit-action" className="max-w-64"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All actions</SelectItem>
                  {actionFilter && !actions.includes(actionFilter) && <SelectItem value={'action:' + actionFilter}>
                    {formatActionLabel(actionFilter)} (not loaded)
                  </SelectItem>}
                  {actions.map(action => <SelectItem key={action} value={'action:' + action}>{formatActionLabel(action)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <p role="status" className="text-sm tabular-nums text-muted-foreground">
              {filtered.length} of {records.length} loaded records
            </p>
          </div>
          <div
            role="group"
            aria-label="Filter activity by result"
            className="flex flex-wrap items-center gap-1.5"
          >
            {filterButtons.map((btn) => {
              const active = outcomeFilter === btn;
              const count = btn === 'all' ? matchingSearch.length : resultCounts.get(btn) ?? 0;
              return (
                <Button
                  key={btn}
                  type="button"
                  variant={active ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => { setOutcomeFilter(btn); if (!onOutcomeFilterChange) setPage(1); }}
                  aria-pressed={active}
                  className="text-sm font-medium"
                >
                  {btn === 'all' ? 'All' : outcomeLabel(btn)} <span aria-hidden="true" className="tabular-nums opacity-70">{count}</span>
                </Button>
              );
            })}
          </div>

          <section aria-label="Audit records" className="rounded-lg border border-border bg-card">
            {pagedRecords.length === 0 ? (
              <Empty className="border-0 py-10">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <History aria-hidden="true" />
                  </EmptyMedia>
                  <EmptyTitle>
                    {hasActiveFilters ? 'No matching activity' : 'No activity recorded yet'}
                  </EmptyTitle>
                  <EmptyDescription>
                    {hasActiveFilters
                      ? `No records for ${detail.guild.name} match the current filter.`
                      : 'Run /intendant check in Discord or run a check from Overview to record the first entry.'}
                  </EmptyDescription>
                </EmptyHeader>
                {hasActiveFilters ? (
                  <EmptyContent>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setOutcomeFilter('all');
                        setSearchQuery('');
                        setSelectedAction(null);
                      }}
                    >
                      Clear filters
                    </Button>
                  </EmptyContent>
                ) : null}
              </Empty>
            ) : (
              <>
                <div className="hidden md:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="pl-5">Action</TableHead>
                        <TableHead>Actor</TableHead>
                        <TableHead>Result</TableHead>
                        <TableHead className="pr-5 text-right">Time</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pagedRecords.map((record) => (
                        <TableRow
                          key={record.id}
                          className="cursor-pointer hover:bg-accent/70 focus-visible:bg-accent focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2"
                          tabIndex={0}
                          onClick={() => onSelectAudit(record)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onSelectAudit(record);
                            }
                          }}
                        >
                          <TableCell className="pl-5 align-top whitespace-normal">
                            <div className="font-medium text-foreground">
                              {formatActionLabel(record.action)}
                            </div>
                            <div className="text-sm font-normal leading-relaxed text-muted-foreground">
                              {record.summary}
                            </div>
                          </TableCell>
                          <TableCell className="text-sm font-normal text-foreground align-top">
                            {record.actorLabel}
                          </TableCell>
                          <TableCell className="align-top">
                            <StatusBadge
                              tone={outcomeToTone(record.outcome)}
                              label={outcomeLabel(record.outcome)}
                            />
                          </TableCell>
                          <TableCell className="pr-5 text-right text-sm font-normal tabular-nums text-muted-foreground align-top">
                            {formatLocalTime(record.createdAt, isFixture)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                <div className="divide-y divide-border md:hidden">
                  {pagedRecords.map((record) => (
                    <button
                      key={record.id}
                      type="button"
                      onClick={() => onSelectAudit(record)}
                      className="flex w-full flex-col gap-2 px-5 py-4 text-left transition-colors hover:bg-accent/70 focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium text-foreground">
                          {formatActionLabel(record.action)}
                        </span>
                        <StatusBadge
                          tone={outcomeToTone(record.outcome)}
                          label={outcomeLabel(record.outcome)}
                        />
                      </div>
                      <Separator className="my-0.5" />
                      <dl className="grid grid-cols-2 gap-2 text-sm">
                        <div>
                          <dt className="text-[13px] text-muted-foreground">Actor</dt>
                          <dd className="font-normal text-foreground">{record.actorLabel}</dd>
                        </div>
                        <div>
                          <dt className="text-[13px] text-muted-foreground">Time</dt>
                          <dd className="font-normal tabular-nums text-foreground">
                            {formatLocalTime(record.createdAt, isFixture)}
                          </dd>
                        </div>
                      </dl>
                      <p className="text-sm font-normal leading-relaxed text-muted-foreground">
                        {record.summary}
                      </p>
                    </button>
                  ))}
                </div>

                {totalPages > 1 ? (
                  <div className="flex items-center justify-between border-t border-border px-5 py-3 text-sm text-muted-foreground">
                    <span className="tabular-nums">
                      Page {safePage} of {totalPages}
                    </span>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={safePage <= 1}
                        onClick={() => setPage(safePage - 1)}
                      >
                        Previous
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={safePage >= totalPages}
                        onClick={() => setPage(safePage + 1)}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </section>
        </TabsContent>

        <TabsContent value="discord" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1 text-sm text-muted-foreground">
              <p>Filters apply to the latest 25 Discord audit entries, not a complete moderation history.</p>
              <p>{scopedDiscordAudit?.retentionNote ??
                'Discord retains native server audit logs for up to 45 days and requires View Audit Log or Administrator.'}</p>
            </div>
            {onRefreshDiscordAudit ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loadingDiscordAudit}
                onClick={onRefreshDiscordAudit}
              >
                <RefreshCw
                  className={`size-3.5 ${loadingDiscordAudit ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Refresh Discord log</span>
              </Button>
            ) : null}
          </div>

          {!nativeLoadFailed && !loadingDiscordAudit && scopedDiscordAudit?.status === 'available' ? (
            <div role="group" aria-label="Filter Discord audit by action" className="flex flex-wrap items-center gap-1.5">
              {NATIVE_ACTION_FILTERS.map(({ value, label }) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  variant={nativeActionFilter === value ? 'default' : 'outline'}
                  aria-pressed={nativeActionFilter === value}
                  onClick={() => setNativeFilters({ ...currentNativeFilters, action: value })}
                >
                  {label}
                </Button>
              ))}
              {nativeActionFilter === 'moderation' ? (
                <span className="text-sm text-muted-foreground">Kicks, bans, and unbans</span>
              ) : nativeActionFilter === 'roles_channels' ? (
                <span className="text-sm text-muted-foreground">
                  Role changes, member role assignments, and channel permission overwrites
                </span>
              ) : nativeActionFilter === 'role_lifecycle' ? (
                <span className="text-sm text-muted-foreground">Role creation, updates, and deletion only. Member assignments and channel overwrites are not included.</span>
              ) : null}
            </div>
          ) : null}

          {!nativeLoadFailed && !loadingDiscordAudit && scopedDiscordAudit?.status === 'available' &&
            (nativeActorId !== null || nativeTargetId !== null) ? (
              <div role="group" aria-label="Exact Discord audit filters" className="flex flex-wrap items-center gap-2">
                {([
                  ['actorUserId', nativeActorId, 'Actor'],
                  ['targetId', nativeTargetId, 'Target'],
                ] as const).map(([field, id, label]) => id !== null ? (
                  <Button key={field} type="button" size="sm" variant="secondary"
                    aria-label={'Clear ' + label.toLowerCase() + ' ID filter ' + id}
                    onClick={() => toggleNativeIdentity(field, id)}>
                    <span className="font-mono">{label}: {id}</span>
                    <span aria-hidden="true">&times;</span>
                  </Button>
                ) : null)}
              </div>
            ) : null}

          {nativeLoadFailed ? (
            <Alert variant="destructive">
              <AlertTitle>Could not load Discord audit log</AlertTitle>
              <AlertDescription>Try refreshing the Discord log for this server.</AlertDescription>
            </Alert>
          ) : loadingDiscordAudit ? (
            <div role="status" aria-label="Loading Discord audit log" className="space-y-2 rounded-lg border border-border bg-card p-5">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : !scopedDiscordAudit || scopedDiscordAudit.status !== 'available' ? (
            <Alert className="bg-card">
              <AlertTitle className="flex items-center gap-2 text-sm font-semibold">
                <StatusBadge
                  tone={scopedDiscordAudit?.status === 'missing_permissions' ? 'warning' : 'unknown'}
                  label={
                    scopedDiscordAudit?.status === 'missing_permissions'
                      ? 'Missing permissions'
                      : scopedDiscordAudit?.status === 'not_installed'
                        ? 'Not installed'
                        : 'Unavailable'
                  }
                />
                <span>Discord native audit log not available</span>
              </AlertTitle>
              <AlertDescription className="mt-1.5 text-sm text-muted-foreground">
                {scopedDiscordAudit?.message ?? 'Native audit log data has not been loaded yet.'}
              </AlertDescription>
            </Alert>
          ) : filteredNative.length === 0 ? (
            <Empty className="border bg-card py-10">
              <EmptyHeader>
                <EmptyTitle>
                  {scopedDiscordAudit.entries.length ? 'No matching Discord audit entries' : 'No native Discord audit entries'}
                </EmptyTitle>
                <EmptyDescription>
                  {scopedDiscordAudit.entries.length
                    ? 'No entries in the loaded audit log match these filters.'
                    : scopedDiscordAudit.message}
                </EmptyDescription>
              </EmptyHeader>
              {scopedDiscordAudit.entries.length > 0 ? (
                <EmptyContent>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setNativeFilters(emptyNativeFilters(guildId))}
                  >
                    Clear Discord filters
                  </Button>
                </EmptyContent>
              ) : null}
            </Empty>
          ) : (
            <section aria-label="Discord native audit entries" className="rounded-lg border border-border bg-card">
              <Table className="max-md:block">
                <TableHeader className="max-md:sr-only">
                  <TableRow>
                    <TableHead className="pl-5">Discord action</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead className="pr-5 text-right">Time</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="max-md:block max-md:divide-y max-md:divide-border">
                  {filteredNative.map((entry) => (
                    <TableRow key={entry.id} className="max-md:block max-md:border-0 max-md:p-3">
                      <TableCell className="pl-5 whitespace-normal max-md:block max-md:px-0 max-md:py-1">
                        <div className="font-medium text-foreground">{entry.actionLabel}</div>
                        <div className="text-[13px] text-muted-foreground wrap-anywhere">
                          {entry.targetId ? (
                            <>
                              <span>Target ID: {entry.targetId}</span>{' '}
                              <Button type="button" variant="link" size="sm" className="h-auto px-0 py-1 text-xs"
                                aria-pressed={nativeTargetId === entry.targetId}
                                aria-label={'Filter to target ID ' + entry.targetId}
                                onClick={() => entry.targetId && toggleNativeIdentity('targetId', entry.targetId)}>
                                Filter target
                              </Button>
                            </>
                          ) : 'No target ID logged'}
                        </div>
                        <div className="text-[13px] text-muted-foreground wrap-anywhere">
                          {entry.reason ? 'Reason: ' + entry.reason : 'No reason logged'}
                        </div>
                        {entry.actionType === 31 && entry.rolePermissionDelta && (
                          <div className="mt-2 space-y-1 text-[13px] text-muted-foreground wrap-anywhere">
                            <p className="font-medium text-foreground">Direct role permission changes</p>
                            {entry.rolePermissionDelta.granted.length > 0 && <p>Granted: {entry.rolePermissionDelta.granted.join(', ')}</p>}
                            {entry.rolePermissionDelta.removed.length > 0 && <p>Removed: {entry.rolePermissionDelta.removed.join(', ')}</p>}
                            {entry.rolePermissionDelta.otherBitsChanged && <p>Unlisted permission flags changed.</p>}
                            <p>From the Discord audit entry, not current or effective access.</p>
                          </div>
                        )}
                        {isFixture && source === 'discord' && renderNativeAuditAccessory &&
                          entry.source === 'discord_native' && MODERATION_ACTION_TYPES.has(entry.actionType) ? (
                            <Fragment key={guildId + ':' + entry.id}>
                              {renderNativeAuditAccessory({ guildId, entry })}
                            </Fragment>
                          ) : null}
                      </TableCell>
                      <TableCell className="text-sm text-foreground whitespace-normal max-md:block max-md:px-0 max-md:py-1">
                        <div>{entry.actorLabel}</div>
                        {entry.actorUserId ? (
                          <Button type="button" variant="link" size="sm" className="h-auto px-0 py-1 text-xs"
                            aria-pressed={nativeActorId === entry.actorUserId}
                            aria-label={'Filter to actor ID ' + entry.actorUserId}
                            onClick={() => entry.actorUserId && toggleNativeIdentity('actorUserId', entry.actorUserId)}>
                            Filter actor
                          </Button>
                        ) : null}
                      </TableCell>
                      <TableCell className="max-md:inline-block max-md:px-0 max-md:py-1 max-md:pr-2">
                        <Badge variant="outline" className="font-mono text-[12px]">
                          discord_native
                        </Badge>
                      </TableCell>
                      <TableCell className="pr-5 text-right text-sm tabular-nums text-muted-foreground max-md:inline-block max-md:px-0 max-md:py-1 max-md:text-left max-md:text-xs">
                        {formatLocalTime(entry.createdAt, isFixture)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </section>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
