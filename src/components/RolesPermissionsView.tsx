import { useMemo, useState, useSyncExternalStore } from 'react';
import {
  IconArrowRight as ArrowRight,
  IconChevronRight as ChevronRight,
  IconHelpCircle as HelpCircle,
  IconLock as Lock,
  IconRefresh as RefreshCw,
  IconSearch as Search,
  IconShield as Shield,
  IconAlertTriangle as TriangleAlert,
} from '@tabler/icons-react';
import type {
  GuildRoleItem,
  GuildRolesResponse,
  RoleHierarchyRelation,
  RoleManageabilityStatus,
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusBadge, type StatusTone } from '@/components/StatusBadge';
import { roleColor, roleViewStorageKey, sortVisibleRoles, type RoleSort, type RoleViewSettings } from '@/lib/role-organizer';
import { RoleOrganizer } from './RoleOrganizer';
import { PermissionAtlas } from './PermissionAtlas';
import { RolePermissionComparison } from './RolePermissionComparison';
import { RoleWorkflowPermissionReview } from './RoleWorkflowPermissionReview';
import { formatLocalTime } from '@/lib/audit-format';
import { buildDashboardPath } from '@/lib/routing';

type RoleFilter = 'all' | 'manageable' | 'above_bot' | 'managed' | 'elevated';

interface RolesPermissionsViewProps {
  guildName: string;
  accountId?: string;
  onRoleViewChange?: (view: Pick<RoleViewSettings, 'filter' | 'searchQuery'>) => void;
  rolesData: GuildRolesResponse | null;
  loading: boolean;
  isRefreshing: boolean;
  error: string | null;
  isFixture: boolean;
  filter?: RoleFilter;
  searchQuery?: string;
  onFilterChange?: (filter: RoleFilter) => void;
  onSearchChange?: (q: string) => void;
  onRefresh: () => void;
  onNavigateSetup: () => void;
  onOpenRoleOrder?: () => void;
  onReviewRoleAudit?: (roleId: string) => void;
}

const DESKTOP_BREAKPOINT = 1024;

function subscribeDesktop(callback: () => void) {
  const mql = window.matchMedia(`(min-width: ${DESKTOP_BREAKPOINT}px)`);
  mql.addEventListener('change', callback);
  return () => mql.removeEventListener('change', callback);
}

function getDesktopSnapshot() {
  return window.innerWidth >= DESKTOP_BREAKPOINT;
}

function getDesktopServerSnapshot() {
  return true;
}

function useIsDesktopLayout(): boolean {
  return useSyncExternalStore(
    subscribeDesktop,
    getDesktopSnapshot,
    getDesktopServerSnapshot,
  );
}

function manageabilityBadge(status: RoleManageabilityStatus): {
  tone: StatusTone;
  label: string;
} {
  switch (status) {
    case 'manageable':
      return { tone: 'success', label: 'Manageable' };
    case 'blocked_hierarchy':
      return { tone: 'warning', label: 'Above bot' };
    case 'blocked_bot_highest':
      return { tone: 'warning', label: 'Bot ceiling' };
    case 'blocked_missing_permission':
      return { tone: 'warning', label: 'Needs Manage Roles' };
    case 'blocked_managed':
      return { tone: 'unknown', label: 'Managed' };
    case 'blocked_everyone':
      return { tone: 'unknown', label: 'Baseline' };
    case 'unknown':
    default:
      return { tone: 'unknown', label: 'Unknown' };
  }
}

function hierarchyBadgeText(relation: RoleHierarchyRelation): string {
  switch (relation) {
    case 'above_bot':
      return 'Above bot role';
    case 'bot_highest':
      return 'Bot highest role';
    case 'below_bot':
      return 'Below bot role';
    case 'everyone':
      return 'Baseline (@everyone)';
    case 'unknown':
    default:
      return 'Unknown position';
  }
}

function permissionCategoryLabel(
  category: GuildRoleItem['meaningfulPermissions'][number]['category'],
): string {
  switch (category) {
    case 'elevated':
      return 'Elevated';
    case 'management':
      return 'Management';
    case 'moderation':
      return 'Moderation';
    case 'general':
    default:
      return 'Baseline';
  }
}

function isElevatedRole(role: GuildRoleItem): boolean {
  if (role.hasAdministrator) return true;
  return role.meaningfulPermissions.some(
    (p) =>
      p.category === 'elevated' ||
      p.category === 'management' ||
      p.category === 'moderation',
  );
}

function RoleDetailContent({
  role,
  rolesData,
  isHistorical,
  onReviewRoleAudit,
}: {
  role: GuildRoleItem;
  rolesData: GuildRolesResponse;
  isHistorical: boolean;
  onReviewRoleAudit?: (roleId: string) => void;
}) {
  const manageBadge = manageabilityBadge(role.manageability);

  return (
    <div className="space-y-5">
      {isHistorical ? (
        <p className="rounded-md border border-border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
          Previous role observation. Current permissions have not been confirmed.
        </p>
      ) : null}
      {onReviewRoleAudit && !isHistorical && !rolesData.rateLimited && rolesData.userAuthority.authorized ? (
        <Button type="button" variant="outline" size="sm" onClick={() => onReviewRoleAudit(role.id)}>
          Review direct role changes
        </Button>
      ) : null}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[18px] leading-[1.35] font-semibold text-foreground break-words">
            {role.name}
          </h3>
          {role.isEveryone ? (
            <Badge variant="outline" className="text-[13px] font-medium">
              @everyone
            </Badge>
          ) : null}
          {role.isBotHighestRole ? (
            <Badge variant="outline" className="text-[13px] font-medium">
              Bot ceiling
            </Badge>
          ) : role.botHoldsRole && !role.isEveryone ? (
            <Badge variant="outline" className="text-[13px] font-medium">
              Bot role
            </Badge>
          ) : null}
          {role.managed ? (
            <Badge variant="outline" className="text-[13px] font-medium">
              Managed
            </Badge>
          ) : null}
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <div>
            <dt className="text-[13px] text-muted-foreground">Discord position</dt>
            <dd className="tabular-nums text-foreground">
              #{role.position}
            </dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted-foreground">Role ID</dt>
            <dd className="font-mono text-[13px] tabular-nums text-foreground truncate">
              {role.id}
            </dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted-foreground">Hoisted / Mentionable</dt>
            <dd className="text-foreground">
              {role.hoist ? 'Hoisted' : 'Not hoisted'} ·{' '}
              {role.mentionable ? 'Mentionable' : 'Not mentionable'}
            </dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted-foreground">Raw bitfield</dt>
            <dd className="font-mono text-[13px] tabular-nums text-foreground truncate">
              {role.rawPermissions}
            </dd>
          </div>
        </dl>
      </div>

      <Separator />

      {/* Hierarchy (strictly separate from permission calculation) */}
      <section aria-label="Role hierarchy" className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-[15px] leading-[1.35] font-semibold text-foreground">
            1. Role hierarchy
          </h4>
          <Badge variant="outline" className="text-[13px] font-medium">
            {hierarchyBadgeText(role.hierarchyRelation)}
          </Badge>
        </div>
        <p className="text-sm font-normal leading-relaxed text-muted-foreground">
          {role.hierarchyExplanation}
        </p>
      </section>

      <Separator />

      {/* Manageability (hierarchy + Manage Roles + managed/everyone rules) */}
      <section aria-label="Bot manageability" className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-[15px] leading-[1.35] font-semibold text-foreground">
            2. Can Intendant manage this role?
          </h4>
          <StatusBadge
            tone={isHistorical ? 'unknown' : manageBadge.tone}
            label={isHistorical && role.manageability === 'manageable' ? 'Previously manageable' : manageBadge.label}
          />
        </div>
        <p className="text-sm font-normal leading-relaxed text-muted-foreground">
          {role.manageabilityExplanation}
        </p>
      </section>

      <Separator />

      {/* Plain-language server-level permissions */}
      <section aria-label="Role permissions" className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-[15px] leading-[1.35] font-semibold text-foreground">
            3. Meaningful role permissions
          </h4>
          {role.hasAdministrator ? (
            <StatusBadge tone="warning" label="Administrator" />
          ) : null}
        </div>

        {role.meaningfulPermissions.length === 0 ? (
          <p className="text-sm font-normal leading-relaxed text-muted-foreground">
            No elevated or baseline permissions are granted directly by this role.
          </p>
        ) : (
          <ul className="space-y-2">
            {role.meaningfulPermissions.map((perm) => (
              <li
                key={perm.key}
                className="rounded-md border border-border bg-muted/25 px-3 py-2.5 space-y-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium text-foreground">
                    {perm.label}
                  </span>
                  <Badge variant="outline" className="text-[13px] font-medium">
                    {permissionCategoryLabel(perm.category)}
                  </Badge>
                </div>
                <p className="text-sm font-normal leading-relaxed text-muted-foreground">
                  {perm.description}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Separator />

      {/* Channel overwrites scoped to verified visible channels */}
      <section aria-label="Channel overwrites" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-[15px] leading-[1.35] font-semibold text-foreground">
            4. Visible channel overwrites
          </h4>
          <StatusBadge
            tone="unknown"
            label={
              isHistorical ? 'Not rechecked' : rolesData.channelCoverage.status === 'partial_verified'
                ? 'Partial coverage'
                : rolesData.channelCoverage.status === 'unavailable' ? 'Unavailable' : 'Unknown'
            }
          />
        </div>

        <p className="text-sm font-normal leading-relaxed text-muted-foreground">
          This lists role-level overrides only for channels you can view. It does not establish effective member access.
        </p>

        {isHistorical ? (
          <p className="text-sm text-muted-foreground">
            Channel details are hidden until Discord verifies visibility again.
          </p>
        ) : rolesData.channelCoverage.status !== 'partial_verified' ? (
          <div className="rounded-md border border-border bg-muted/30 p-3 space-y-1.5">
            <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
              <HelpCircle className="size-4 shrink-0" aria-hidden="true" />
              <span>Channel overwrites were not verified</span>
            </div>
            <p className="text-sm font-normal leading-relaxed text-muted-foreground">
              {rolesData.channelCoverage.summary}
            </p>
          </div>
        ) : role.channelOverwrites.length === 0 ? (
          <p className="text-sm font-normal leading-relaxed text-muted-foreground">
            No overwrites for this role on the{' '}
            {rolesData.channelCoverage.checkedVisibleChannels} visible{' '}
            {rolesData.channelCoverage.checkedVisibleChannels === 1
              ? 'channel'
              : 'channels'}{' '}
            checked.
          </p>
        ) : (
          <ul className="space-y-2">
            {role.channelOverwrites.map((ow) => (
              <li
                key={ow.channelId}
                className="rounded-md border border-border bg-muted/25 px-3 py-2.5 space-y-1 text-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[13px] font-medium text-foreground truncate">
                    #{ow.channelName}
                  </span>
                  <span className="text-[13px] capitalize text-muted-foreground shrink-0">
                    {ow.channelType}
                  </span>
                </div>
                {ow.allowedLabels.length > 0 ? (
                  <p className="font-normal text-muted-foreground">
                    <span className="font-medium text-foreground">Allow:</span>{' '}
                    {ow.allowedLabels.join(', ')}
                  </p>
                ) : null}
                {ow.deniedLabels.length > 0 ? (
                  <p className="font-normal text-muted-foreground">
                    <span className="font-medium text-foreground">Deny:</span>{' '}
                    {ow.deniedLabels.join(', ')}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {!isHistorical && rolesData.channelCoverage.unverifiedScopes.length > 0 ? (
          <ul className="space-y-1 text-[13px] font-normal leading-relaxed text-muted-foreground list-disc pl-4">
            {rolesData.channelCoverage.unverifiedScopes.map((scope) => (
              <li key={scope}>{scope}</li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  );
}

export function RolesPermissionsView({
  guildName,
  accountId,
  onRoleViewChange,
  rolesData,
  loading,
  isRefreshing,
  error,
  isFixture,
  filter: controlledFilter,
  searchQuery: controlledSearch,
  onFilterChange,
  onSearchChange,
  onRefresh,
  onNavigateSetup,
  onOpenRoleOrder,
  onReviewRoleAudit,
}: RolesPermissionsViewProps) {
  const isDesktop = useIsDesktopLayout();
  const viewScope = JSON.stringify([accountId, rolesData?.guild.id, isFixture]);
  const storageKey = roleViewStorageKey(accountId, rolesData?.guild.id, isFixture);
  const [localSort, setLocalSort] = useState<{ scope: string; value: RoleSort }>();
  const sort = localSort?.scope === viewScope ? localSort.value : 'discord';
  const setSort = (value: RoleSort) => setLocalSort({ scope: viewScope, value });
  const [localSearchQuery, setLocalSearchQuery] = useState('');
  const [localFilter, setLocalFilter] = useState<RoleFilter>('all');
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  const searchQuery = controlledSearch ?? localSearchQuery;
  const filter = controlledFilter ?? localFilter;
  const setSearchQuery = (next: string) => {
    if (onSearchChange) onSearchChange(next);
    else setLocalSearchQuery(next);
  };
  const setFilter = (next: RoleFilter) => {
    if (onFilterChange) onFilterChange(next);
    else setLocalFilter(next);
  };


  function applyRoleView(view: RoleViewSettings) {
    setSort(view.sort);
    if (onRoleViewChange) onRoleViewChange({ filter: view.filter, searchQuery: view.searchQuery });
    else {
      setFilter(view.filter);
      setSearchQuery(view.searchQuery);
    }
  }

  const isChecking = loading || isRefreshing;
  const hasAuthority = rolesData?.userAuthority.authorized === true &&
    rolesData.userAuthority.reason !== 'unavailable';
  const hasRoleObservation = hasAuthority && rolesData?.installationStatus === 'installed';
  const isHistorical = hasRoleObservation && (isChecking || Boolean(error));
  const roles = useMemo(
    () => hasRoleObservation ? rolesData?.roles ?? [] : [],
    [hasRoleObservation, rolesData?.roles],
  );

  const filterCounts = useMemo(() => {
    let manageable = 0;
    let aboveBot = 0;
    let managed = 0;
    let elevated = 0;
    for (const r of roles) {
      if (r.manageability === 'manageable') manageable += 1;
      if (r.hierarchyRelation === 'above_bot') aboveBot += 1;
      if (r.managed) managed += 1;
      if (isElevatedRole(r)) elevated += 1;
    }
    return {
      all: roles.length,
      manageable,
      above_bot: aboveBot,
      managed,
      elevated,
    };
  }, [roles]);

  const filteredRoles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortVisibleRoles(roles.filter((role) => {
      if (filter === 'manageable' && role.manageability !== 'manageable') {
        return false;
      }
      if (filter === 'above_bot' && role.hierarchyRelation !== 'above_bot') {
        return false;
      }
      if (filter === 'managed' && !role.managed) {
        return false;
      }
      if (filter === 'elevated' && !isElevatedRole(role)) {
        return false;
      }
      if (!q) return true;
      return (
        role.name.toLowerCase().includes(q) ||
        role.id.includes(q) ||
        role.meaningfulPermissions.some((p) => p.label.toLowerCase().includes(q))
      );
    }), sort);
  }, [roles, filter, searchQuery, sort]);

  const activeRole: GuildRoleItem | null = useMemo(() => {
    if (filteredRoles.length === 0) return null;
    if (selectedRoleId) {
      const match = filteredRoles.find((r) => r.id === selectedRoleId);
      if (match) return match;
    }
    return filteredRoles[0];
  }, [filteredRoles, selectedRoleId]);

  const handleSelectRole = (roleId: string) => {
    setSelectedRoleId(roleId);
    if (!isDesktop) {
      setMobileDetailOpen(true);
    }
  };

  if (isChecking && !rolesData) {
    return (
      <div
        className="space-y-6"
        role="status"
        aria-label="Loading roles and permissions"
      >
        <div className="space-y-2">
          <Skeleton className="h-7 w-52" />
          <Skeleton className="h-4 w-72" />
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Skeleton className="h-20 w-full rounded-lg" />
          <Skeleton className="h-20 w-full rounded-lg" />
          <Skeleton className="h-20 w-full rounded-lg" />
        </div>
        <Skeleton className="h-80 w-full rounded-lg" />
      </div>
    );
  }

  if (error && !rolesData) {
    return (
      <div className="space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-[28px] sm:text-[30px] leading-[1.2] font-semibold text-foreground">
            {isFixture ? 'Example Roles & Permissions' : 'Roles & Permissions'}
          </h1>
          <p className="text-sm font-normal leading-relaxed text-muted-foreground">
            Read-only role hierarchy and permissions for{' '}
            <span className="font-medium text-foreground">{guildName}</span>.
          </p>
        </div>

        <Alert variant="destructive">
          <AlertTitle className="text-sm font-medium">
            Could not load roles
          </AlertTitle>
          <AlertDescription className="mt-1 space-y-3 text-sm font-normal leading-relaxed">
            <p>{error}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={onRefresh}
              disabled={isChecking}
            >
              <RefreshCw
                className={`size-3.5 ${isChecking ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Retry</span>
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }


  if (!rolesData) {
    return (
      <div className="space-y-2">
        <h1 className="text-[28px] font-semibold">
          {isFixture ? 'Example Roles & Permissions' : 'Roles & Permissions'}
        </h1>
        <p className="text-sm text-muted-foreground">No role check is available for {guildName}.</p>
        {!isFixture ? <Button size="sm" variant="outline" onClick={onRefresh}>Check roles</Button> : null}
      </div>
    );
  }

  let freshness: { tone: StatusTone; label: string };
  if (isChecking) freshness = { tone: 'unknown', label: 'Checking Discord' };
  else if (error) freshness = { tone: 'warning', label: hasRoleObservation ? 'Previous observation' : 'Check failed' };
  else if (!hasAuthority) freshness = { tone: 'unknown', label: 'Server access not verified' };
  else if (hasRoleObservation) freshness = { tone: 'success', label: 'Roles observed' };
  else if (rolesData.installationStatus === 'not_installed') {
    freshness = { tone: 'warning', label: 'Bot not installed' };
  } else freshness = { tone: 'unknown', label: 'Roles unavailable' };

  const headerSection = (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 space-y-1.5">
        <h1 className="text-[28px] sm:text-[30px] leading-[1.2] font-semibold text-foreground">
          {isFixture ? 'Example Roles & Permissions' : 'Roles & Permissions'}
        </h1>
        <p className="text-sm font-normal leading-relaxed text-muted-foreground">
          Read-only Discord role hierarchy and permissions for{' '}
          <span className="font-medium text-foreground">
            {rolesData.guild.name}
          </span>
          .
        </p>

        <div role="status" className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-1">
          <StatusBadge tone={freshness.tone} label={freshness.label} />
          {hasAuthority && (hasRoleObservation || (!isChecking && !error)) ? (
            <p className="text-sm text-muted-foreground">
              {hasRoleObservation
                ? isHistorical ? 'Previous role observation:' : 'Role observation:'
                : 'Latest attempt:'}{' '}
              <span className="tabular-nums text-foreground">
                {formatLocalTime(rolesData.checkedAt, isFixture)}
              </span>
            </p>
          ) : null}
        </div>
        {isChecking && hasRoleObservation ? (
          <p className="text-sm text-muted-foreground">
            Showing the previous read-only result while Discord is checked again.
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenRoleOrder && hasAuthority && hasRoleObservation && !isHistorical && !isChecking &&
            <Button size="sm" asChild>
              <a href={buildDashboardPath({ guildId: rolesData.guild.id, tab: 'server-operations', query: { ops: 'order' } })}
                onClick={event => {
                  if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                  event.preventDefault();
                  onOpenRoleOrder();
                }}>Reorder Discord roles</a>
            </Button>}
          <Button
            size="sm"
            variant="outline"
            onClick={onRefresh}
            disabled={isChecking}
          >
            <RefreshCw
              className={`size-3.5 ${isChecking ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{isChecking ? 'Refreshing...' : 'Refresh roles'}</span>
          </Button>
      </div>
    </div>
  );

  if (!hasAuthority || (!hasRoleObservation && (isChecking || error))) {
    return (
      <div className="space-y-6">
        {headerSection}
        {isChecking ? (
          <Skeleton className="h-40 w-full rounded-lg" aria-hidden="true" />
        ) : (
          <Alert className="bg-card">
            <TriangleAlert className="size-4" aria-hidden="true" />
            <AlertTitle>{error ? 'Refresh failed' : 'Roles are hidden until access is verified'}</AlertTitle>
            <AlertDescription>
              {error ?? 'Confirm your server access with Discord before inspecting roles and channel overwrites.'}
            </AlertDescription>
          </Alert>
        )}
      </div>
    );
  }

  if (rolesData.installationStatus === 'not_installed') {
    return (
      <div className="space-y-6">
        {headerSection}
        <Empty className="rounded-lg border border-border bg-card py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Lock aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>Intendant is not installed on {rolesData.guild.name}</EmptyTitle>
            <EmptyDescription>
              Discord did not return Intendant as a member of this server. Roles and permissions can only be inspected after inviting the bot.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button size="sm" onClick={onNavigateSetup}>
                <span>Go to Setup</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Button>
              {!isFixture ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={onRefresh}
                  disabled={isChecking}
                >
                  <RefreshCw
                    className={`size-3.5 ${isChecking ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>Recheck</span>
                </Button>
              ) : null}
            </div>
          </EmptyContent>
        </Empty>
      </div>
    );
  }

  if (
    rolesData.installationStatus === 'unavailable' ||
    rolesData.installationStatus === 'unknown'
  ) {
    return (
      <div className="space-y-6">
        {headerSection}
        <Alert className="bg-card">
          <TriangleAlert className="size-4" aria-hidden="true" />
          <AlertTitle className="text-sm font-medium">
            {rolesData.rateLimited
              ? 'Discord temporarily rate-limited role checks'
              : 'Roles could not be loaded from Discord'}
          </AlertTitle>
          <AlertDescription className="mt-1.5 space-y-3 text-sm text-muted-foreground">
            <p>{rolesData.statusMessage}</p>
            {rolesData.retryAfterSeconds ? (
              <p className="text-sm tabular-nums text-foreground">
                Retry in about {rolesData.retryAfterSeconds} seconds.
              </p>
            ) : null}
            {!isFixture ? (
              <Button
                size="sm"
                variant="outline"
                onClick={onRefresh}
                disabled={isChecking}
              >
                <RefreshCw
                  className={`size-3.5 ${isChecking ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Retry</span>
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const filterButtons: Array<{ value: RoleFilter; label: string; count: number }> =
    [
      { value: 'all', label: 'All', count: filterCounts.all },
      { value: 'manageable', label: 'Manageable', count: filterCounts.manageable },
      { value: 'above_bot', label: 'Above bot', count: filterCounts.above_bot },
      { value: 'managed', label: 'Managed', count: filterCounts.managed },
      { value: 'elevated', label: 'Elevated', count: filterCounts.elevated },
    ];

  const hasActiveFilters = filter !== 'all' || searchQuery.trim() !== '';

  return (
    <div className="space-y-6">
      {headerSection}

      {error ? (
        <Alert variant="destructive">
          <AlertTitle className="text-sm font-medium">Refresh failed</AlertTitle>
          <AlertDescription className="space-y-1 text-sm">
            <p>Showing the previous read-only result. Current role and channel access could not be confirmed.</p>
            <p>{error}</p>
          </AlertDescription>
        </Alert>
      ) : null}

      {/* Bot context & channel coverage summary */}
      <section
        aria-label="Bot hierarchy and permission context"
        className="grid grid-cols-1 gap-3 md:grid-cols-3"
      >
        <div className="rounded-lg border border-border bg-card p-4 space-y-1.5">
          <p className="text-[13px] font-medium text-muted-foreground">
            Bot’s highest role
          </p>
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium text-foreground truncate">
              {rolesData.botRoleContext.botHighestRoleName ?? 'Unknown'}
            </p>
            {rolesData.botRoleContext.botHighestRolePosition !== null ? (
              <Badge variant="outline" className="text-[13px] tabular-nums">
                #{rolesData.botRoleContext.botHighestRolePosition}
              </Badge>
            ) : null}
          </div>
          <p className="text-sm font-normal leading-relaxed text-muted-foreground">
            Discord blocks bot changes to any role at or above this ceiling.
          </p>
        </div>

        <div className="rounded-lg border border-border bg-card p-4 space-y-1.5">
          <p className="text-[13px] font-medium text-muted-foreground">
            Bot Manage Roles permission
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              tone={
                isHistorical ? 'unknown' : rolesData.botRoleContext.botHasManageRoles
                  ? 'success'
                  : rolesData.botRoleContext.botHasManageRoles === false ? 'warning' : 'unknown'
              }
              label={
                rolesData.botRoleContext.botHasManageRoles
                  ? isHistorical ? 'Previously granted' : 'Granted'
                  : rolesData.botRoleContext.botHasManageRoles === false
                    ? 'Missing'
                    : 'Unknown'
              }
            />
            {rolesData.botRoleContext.botHasAdministrator ? (
              <StatusBadge tone="warning" label="Administrator" />
            ) : null}
          </div>
          <p className="text-sm font-normal leading-relaxed text-muted-foreground">
            {isHistorical ? 'Permission shown is from the previous role observation.' : rolesData.botRoleContext.botHasManageRoles
              ? rolesData.botRoleContext.botHasAdministrator
                ? 'Administrator is granted, but role hierarchy still applies above the bot ceiling.'
                : 'Manage Roles is granted; role inspection here is read-only.'
              : rolesData.botRoleContext.botHasManageRoles === false
                ? 'Without Manage Roles, Discord blocks editing even roles below the bot.'
                : 'This observation did not confirm whether the bot has Manage Roles.'}
          </p>
        </div>

        <div className="rounded-lg border border-border bg-card p-4 space-y-1.5">
          <p className="text-[13px] font-medium text-muted-foreground">
            Channel overwrite coverage
          </p>
          <div className="flex items-center gap-2">
            <StatusBadge
              tone="unknown"
              label={
                isHistorical ? 'Not rechecked' : rolesData.channelCoverage.status === 'partial_verified'
                  ? `Partial (${rolesData.channelCoverage.checkedVisibleChannels} visible)`
                  : 'Unknown'
              }
            />
          </div>
          <p className="text-sm font-normal leading-relaxed text-muted-foreground">
            {isHistorical
              ? 'Channel visibility has not been confirmed by the latest check.'
              : rolesData.channelCoverage.summary}
          </p>
        </div>
      </section>

      {/* Search & filter bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="group"
          aria-label="Filter roles"
          className="flex flex-wrap items-center gap-1.5"
        >
          {filterButtons.map((btn) => {
            const active = filter === btn.value;
            return (
              <Button
                key={btn.value}
                type="button"
                variant={active ? 'default' : 'outline'}
                size="sm"
                onClick={() => setFilter(btn.value)}
                aria-pressed={active}
                className="text-sm font-medium"
              >
                <span>{btn.label}</span>
                <span className="ml-1 text-[13px] tabular-nums opacity-75">
                  {btn.count}
                </span>
              </Button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search roles or permissions"
            maxLength={64}
            aria-label="Search roles or permissions"
            className="h-8 pl-8 text-sm font-normal"
          />
        </div>
      </div>

      <RoleWorkflowPermissionReview key={'permission-review:' + rolesData.guild.id} data={rolesData} historical={Boolean(isHistorical || rolesData.rateLimited)} onRefresh={onRefresh} refreshing={isChecking} />

      {roles.length > 0 && <PermissionAtlas key={'permission-atlas:' + rolesData.guild.id} roles={roles}
        historical={Boolean(isHistorical || rolesData.rateLimited)} onReviewRoleAudit={onReviewRoleAudit} />}

      {/* Master-detail layout */}
      {roles.length >= 2 && <RolePermissionComparison key={rolesData.guild.id} roles={roles} historical={Boolean(isHistorical || rolesData.rateLimited)} coverage={rolesData.channelCoverage} />}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(340px,420px)]">
        <section
          aria-label={sort === 'discord' ? 'Discord role hierarchy list' : 'Server roles list'}
          className="rounded-lg border border-border bg-card overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-border">
            <h2 className="text-[17px] sm:text-[18px] leading-[1.35] font-semibold text-foreground">
              {sort === 'discord' ? 'Server roles (Discord order)' : 'Server roles'}
            </h2>
            <span className="text-[13px] tabular-nums text-muted-foreground">
              Showing {filteredRoles.length} of {roles.length}
            </span>
          </div>
          <div className="space-y-2 border-b px-4 py-3">
            <RoleOrganizer settings={{ filter, searchQuery, sort }}
              historyOnly={Boolean(isHistorical || rolesData.rateLimited)}
              storageKey={controlledFilter !== undefined && controlledSearch !== undefined && !onRoleViewChange ? null : storageKey}
              onSort={setSort} onApply={applyRoleView} />
            {sort !== 'discord' && <p className="text-xs text-muted-foreground">List order only. Discord positions are unchanged.</p>}
          </div>

          {filteredRoles.length === 0 ? (
            <Empty className="border-0 py-10">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Shield aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>
                  {hasActiveFilters ? 'No matching roles' : 'No roles returned'}
                </EmptyTitle>
                <EmptyDescription>
                  {hasActiveFilters
                    ? `No roles in ${rolesData.guild.name} match the current search or filter.`
                    : 'Discord returned an empty role list for this server.'}
                </EmptyDescription>
              </EmptyHeader>
              {hasActiveFilters ? (
                <EmptyContent>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setFilter('all');
                      setSearchQuery('');
                    }}
                  >
                    Clear filters
                  </Button>
                </EmptyContent>
              ) : null}
            </Empty>
          ) : (
            <ul className="max-h-[540px] divide-y divide-border overflow-y-auto">
              {filteredRoles.map((role) => {
                const isSelected = activeRole?.id === role.id;
                const badge = manageabilityBadge(role.manageability);
                const color = roleColor(role.colorHex);
                return (
                  <li key={role.id}>
                    <button
                      type="button"
                      onClick={() => handleSelectRole(role.id)}
                      aria-pressed={isSelected}
                      className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-accent/70 focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none ${
                        isSelected ? 'bg-accent/90' : ''
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[13px] tabular-nums text-muted-foreground">
                            #{role.position}
                          </span>
                          {color && <span className="size-2.5 shrink-0 rounded-full border border-foreground/15"
                            style={{ backgroundColor: color }} title={color} aria-label={'Role color ' + color} />}
                          <span className="truncate text-sm font-medium text-foreground">
                            {role.name}
                          </span>
                          {role.isBotHighestRole ? (
                            <Badge variant="outline" className="text-[13px] font-medium">
                              Bot ceiling
                            </Badge>
                          ) : null}
                          {role.managed ? (
                            <Badge variant="outline" className="text-[13px] font-medium">
                              Managed
                            </Badge>
                          ) : null}
                          {role.isEveryone ? (
                            <Badge variant="outline" className="text-[13px] font-medium">
                              @everyone
                            </Badge>
                          ) : null}
                        </div>

                        <p className="truncate text-sm font-normal text-muted-foreground">
                          {role.meaningfulPermissions.length > 0
                            ? role.meaningfulPermissions
                                .slice(0, 3)
                                .map((p) => p.label)
                                .join(' · ')
                            : 'No elevated permissions'}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <StatusBadge
                          tone={isHistorical ? 'unknown' : badge.tone}
                          label={isHistorical && role.manageability === 'manageable' ? 'Previously manageable' : badge.label}
                        />
                        <ChevronRight
                          className="size-4 text-muted-foreground lg:hidden"
                          aria-hidden="true"
                        />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Desktop sticky detail panel */}
        {isDesktop ? (
          <aside
            aria-label="Selected role details"
            className="sticky top-18 rounded-lg border border-border bg-card p-5"
          >
            {activeRole ? (
              <RoleDetailContent role={activeRole} rolesData={rolesData} isHistorical={isHistorical} onReviewRoleAudit={onReviewRoleAudit} />
            ) : (
              <p className="text-sm text-muted-foreground">
                Select a role from the list to inspect its hierarchy, manageability, and plain-language permissions.
              </p>
            )}
          </aside>
        ) : null}
      </div>

      {/* Mobile role detail Sheet */}
      {!isDesktop ? (
        <Sheet
          open={mobileDetailOpen && activeRole !== null}
          onOpenChange={setMobileDetailOpen}
        >
          <SheetContent
            side="right"
            className="w-full sm:max-w-md overflow-y-auto"
          >
            <SheetHeader className="border-b border-border">
              <SheetTitle>Role details</SheetTitle>
              <SheetDescription>
                Read-only hierarchy and permission breakdown for{' '}
                {rolesData.guild.name}.
              </SheetDescription>
            </SheetHeader>
            {activeRole ? (
              <div className="p-4">
                <RoleDetailContent role={activeRole} rolesData={rolesData} isHistorical={isHistorical} onReviewRoleAudit={onReviewRoleAudit} />
              </div>
            ) : null}
          </SheetContent>
        </Sheet>
      ) : null}
    </div>
  );
}
