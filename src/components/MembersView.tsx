import { useMemo, useRef, useState } from 'react';
import {
  IconAlertTriangle as AlertTriangle,
  IconRefresh as RefreshCw,
  IconSearch as Search,
  IconShield as Shield,
  IconSparkles as Sparkles,
  IconUsers as Users,
} from '@tabler/icons-react';
import type {
  AuditRecord,
  GuildMembersResponse,
  GuildMemberSummary,
  GuildRolesResponse,
  MemberChannelAccessResponse,
} from '../../shared/types';
import { MemberRoleCohort } from '@/components/MemberRoleCohort';
import { StatusBadge } from '@/components/StatusBadge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  formatActionLabel,
  formatLocalTime,
  outcomeLabel,
  outcomeToTone,
} from '@/lib/audit-format';
import type { MemberTypeFilter } from '@/lib/routing';

interface MembersViewProps {
  guildId: string;
  guildName: string;
  membersData: GuildMembersResponse | null;
  loading: boolean;
  loadingMore?: boolean;
  error: string | null;
  isFixture: boolean;
  searchQuery: string;
  typeFilter: MemberTypeFilter;
  roleFilter: string;
  page: number;
  selectedMemberId: string | null;
  auditEvents?: AuditRecord[];
  onSearchChange: (q: string) => void;
  onTypeFilterChange: (t: MemberTypeFilter) => void;
  onRoleFilterChange: (roleId: string) => void;
  onPageChange: (page: number) => void;
  onSelectMember: (memberId: string | null) => void;
  onRefresh: () => void;
  onLoadMore?: () => void;
  memberRoleCsrf?: string | null;
  onLoadRoleInventory?: () => Promise<GuildRolesResponse>;
  onExplainChannelAccess: (
    memberId: string,
    channelId: string,
  ) => Promise<MemberChannelAccessResponse>;
  onSelectAudit?: (record: AuditRecord) => void;
  onModerateMember?: (memberId: string) => void;
}

const PAGE_SIZE = 10;

function isSafeHash(hash: string | null | undefined): hash is string {
  return typeof hash === 'string' && /^(?:a_)?[a-f0-9]{16,64}$/i.test(hash);
}

function buildUserAvatarUrl(
  userId: string,
  hash: string | null | undefined,
  size = 128,
): string | null {
  if (!/^\d{17,20}$/.test(userId) || !isSafeHash(hash)) return null;
  const ext = hash.startsWith('a_') ? 'gif' : 'webp';
  return `https://cdn.discordapp.com/avatars/${userId}/${hash}.${ext}?size=${size}`;
}

function buildGuildMemberAvatarUrl(
  guildId: string,
  userId: string,
  hash: string | null | undefined,
  size = 128,
): string | null {
  if (!/^\d{17,20}$/.test(guildId) || !/^\d{17,20}$/.test(userId) || !isSafeHash(hash)) {
    return null;
  }
  const ext = hash.startsWith('a_') ? 'gif' : 'webp';
  return `https://cdn.discordapp.com/guilds/${guildId}/users/${userId}/avatars/${hash}.${ext}?size=${size}`;
}

function buildUserBannerUrl(
  userId: string,
  hash: string | null | undefined,
  size = 600,
): string | null {
  if (!/^\d{17,20}$/.test(userId) || !isSafeHash(hash)) return null;
  const ext = hash.startsWith('a_') ? 'gif' : 'webp';
  return `https://cdn.discordapp.com/banners/${userId}/${hash}.${ext}?size=${size}`;
}

function isFutureTimestamp(iso: string | null): boolean {
  if (!iso) return false;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > Date.now();
}

function memberInitials(member: GuildMemberSummary): string {
  return (
    member.displayName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || 'M'
  );
}

function MemberAvatarPair({
  guildId,
  member,
  size = 'md',
}: {
  guildId: string;
  member: GuildMemberSummary;
  size?: 'sm' | 'md' | 'lg';
}) {
  const guildUrl = buildGuildMemberAvatarUrl(guildId, member.userId, member.guildAvatarHash);
  const globalUrl = buildUserAvatarUrl(member.userId, member.userAvatarHash);
  const primaryUrl = guildUrl ?? globalUrl;
  const sizeClass = size === 'lg' ? 'size-12' : size === 'sm' ? 'size-8' : 'size-9';

  return (
    <Avatar className={sizeClass} aria-hidden="true">
      {primaryUrl ? (
        <AvatarImage src={primaryUrl} alt="" referrerPolicy="no-referrer" />
      ) : null}
      <AvatarFallback className="text-xs font-medium">
        {memberInitials(member)}
      </AvatarFallback>
    </Avatar>
  );
}

export function MembersView({
  guildId,
  guildName,
  membersData,
  loading,
  loadingMore = false,
  error,
  isFixture,
  searchQuery,
  typeFilter,
  roleFilter,
  page,
  selectedMemberId,
  auditEvents = [],
  onSearchChange,
  onTypeFilterChange,
  onRoleFilterChange,
  onPageChange,
  onSelectMember,
  onRefresh,
  onLoadMore,
  memberRoleCsrf,
  onLoadRoleInventory,
  onExplainChannelAccess,
  onSelectAudit,
  onModerateMember,
}: MembersViewProps) {
  const [selectedChannelId, setSelectedChannelId] = useState<string>('');
  const requestSequence = useRef(0);
  const [accessState, setAccessState] = useState<{
    scope: string;
    requestId: number;
    status: 'checking' | 'complete' | 'error';
    result?: MemberChannelAccessResponse;
    error?: string;
  } | null>(null);

  const visibleChannels = membersData?.visibleChannels ?? [];
  const effectiveChannelId = visibleChannels.some((ch) => ch.id === selectedChannelId)
    ? selectedChannelId
    : (visibleChannels[0]?.id ?? '');
  const accessScope =
    !loading && !error && membersData?.guild.id === guildId &&
    membersData.status === 'available' && selectedMemberId && effectiveChannelId
      ? JSON.stringify([guildId, selectedMemberId, effectiveChannelId, membersData.checkedAt])
      : null;
  // Reset before painting a different selection. Going back to a previous
  // member/channel must not resurrect a result or request from the old visit.
  if (accessState && accessState.scope !== accessScope) setAccessState(null);
  const currentAccess = accessState?.scope === accessScope ? accessState : null;
  const channelAccess = currentAccess?.result;
  const accessError = currentAccess?.error;
  const loadingAccess = currentAccess?.status === 'checking';

  const filteredMembers = useMemo(() => {
    const all = membersData?.members ?? [];
    const q = searchQuery.trim().toLowerCase();

    return all.filter((member) => {
      if (typeFilter === 'human' && member.isBot) return false;
      if (typeFilter === 'bot' && !member.isBot) return false;
      if (roleFilter && !member.roleIds.includes(roleFilter)) return false;

      if (!q) return true;
      const roleText = member.roles.map((r) => r.name).join(' ');
      return (
        member.displayName.toLowerCase().includes(q) ||
        member.username.toLowerCase().includes(q) ||
        (member.globalName ?? '').toLowerCase().includes(q) ||
        member.userId.includes(q) ||
        roleText.toLowerCase().includes(q)
      );
    });
  }, [membersData?.members, searchQuery, typeFilter, roleFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredMembers.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const pageMembers = filteredMembers.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  const selectedMember = useMemo(() => {
    if (!selectedMemberId) return null;
    return (
      membersData?.members.find((member) => member.userId === selectedMemberId) ?? null
    );
  }, [membersData?.members, selectedMemberId]);

  const memberAuditEvents = useMemo(() => {
    if (!selectedMember) return [];
    return auditEvents.filter((evt) => evt.actorUserId === selectedMember.userId);
  }, [auditEvents, selectedMember]);

  const handleRunChannelExplainer = async () => {
    if (!selectedMember || !accessScope || loadingAccess) return;
    const memberId = selectedMember.userId;
    const channelId = effectiveChannelId;
    const requestId = ++requestSequence.current;
    setAccessState({ scope: accessScope, requestId, status: 'checking' });
    try {
      const result = await onExplainChannelAccess(memberId, channelId);
      if (result.guildId !== guildId || result.memberId !== memberId || result.channelId !== channelId) {
        throw new Error('Could not confirm access for this member and channel. Check again.');
      }
      setAccessState((current) =>
        current?.requestId === requestId ? { ...current, status: 'complete', result } : current,
      );
    } catch (err) {
      setAccessState((current) =>
        current?.requestId === requestId
          ? {
              ...current,
              status: 'error',
              error: err instanceof Error ? err.message : 'Could not evaluate channel access.',
            }
          : current,
      );
    }
  };

  if (loading && !membersData) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-52" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (error && !membersData) {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="size-4" aria-hidden="true" />
        <AlertTitle>Could not load server members</AlertTitle>
        <AlertDescription className="mt-2 space-y-2">
          <p>{error}</p>
          <Button variant="outline" size="sm" onClick={onRefresh}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span>Retry</span>
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  if (!membersData) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-[28px] leading-[1.2] font-semibold text-foreground sm:text-[32px]">
            Members
          </h1>
          <p className="text-sm font-normal leading-relaxed text-muted-foreground">
            {isFixture
              ? `Simulated member directory, roles, and channel access explainer for ${guildName}.`
              : `Read-only member directory, role badges, and channel access explainer for ${guildName}.`}
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCw
            className={`size-3.5 ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Refresh members</span>
        </Button>
      </div>

      <Alert className="bg-card">
        <Users className="size-4" aria-hidden="true" />
        <AlertTitle className="text-sm font-medium">
          {membersData.status === 'available'
            ? 'Member roster & channel scope'
            : membersData.status === 'missing_intent_or_permissions'
              ? 'Server Members Intent or permissions required'
              : membersData.status === 'not_installed'
                ? 'Intendant is not installed'
                : 'Member directory unavailable'}
        </AlertTitle>
        <AlertDescription className="mt-1 space-y-1 text-sm text-muted-foreground">
          <p>{membersData.coverageNote}</p>
          <p>{membersData.intentRequirementNote}</p>
        </AlertDescription>
      </Alert>

      {membersData.status === 'available' ? (
        <>
          <div className="grid gap-3 md:grid-cols-[1fr_160px_220px]">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label="Search members"
                placeholder="Search display name, @username, ID, or role..."
                value={searchQuery}
                onChange={(e) => {
                  onSearchChange(e.target.value);
                  onPageChange(1);
                }}
                className="pl-9"
              />
            </div>

            <Select
              value={typeFilter}
              onValueChange={(value) => {
                onTypeFilterChange(value as MemberTypeFilter);
                onPageChange(1);
              }}
            >
              <SelectTrigger aria-label="Filter by account type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All accounts</SelectItem>
                <SelectItem value="human">Humans only</SelectItem>
                <SelectItem value="bot">Bots only</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={roleFilter || '__all__'}
              onValueChange={(value) => {
                onRoleFilterChange(value === '__all__' ? '' : value);
                onPageChange(1);
              }}
            >
              <SelectTrigger aria-label="Filter by role">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">All roles</SelectItem>
                {membersData.roles.map((role) => (
                  <SelectItem key={role.id} value={role.id}>
                    {role.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {!loading && !error && membersData.guild.id === guildId && (
            <MemberRoleCohort key={guildId} guildId={guildId} roster={membersData.members} page={pageMembers}
              hasMore={membersData.hasMore} onLoadRoleInventory={onLoadRoleInventory}
              fixture={isFixture} csrfToken={memberRoleCsrf} onReload={onRefresh} />
          )}

          {pageMembers.length === 0 ? (
            <Empty className="border bg-card py-10">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Users aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>No matching members</EmptyTitle>
                <EmptyDescription>
                  No loaded members matched the current search or role filter.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onSearchChange('');
                    onTypeFilterChange('all');
                    onRoleFilterChange('');
                    onPageChange(1);
                  }}
                >
                  Clear filters
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <>
              <div className="hidden rounded-lg border border-border bg-card md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Member</TableHead>
                      <TableHead>Roles</TableHead>
                      <TableHead>Joined</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pageMembers.map((member) => {
                      const timedOut = isFutureTimestamp(member.communicationDisabledUntil);
                      return (
                        <TableRow
                          key={member.userId}
                          className="cursor-pointer"
                          onClick={() => onSelectMember(member.userId)}
                        >
                          <TableCell>
                            <div className="flex items-center gap-3">
                              <MemberAvatarPair guildId={guildId} member={member} />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-sm font-medium text-foreground">
                                    {member.displayName}
                                  </span>
                                  {member.isBot ? (
                                    <Badge variant="secondary" className="text-xs font-medium">
                                      Bot
                                    </Badge>
                                  ) : null}
                                  {member.avatarDecorationData ? (
                                    <Sparkles
                                      className="size-3.5 text-muted-foreground"
                                      aria-label="Avatar decoration present"
                                    />
                                  ) : null}
                                </div>
                                <p className="font-mono text-[13px] text-muted-foreground">
                                  @{member.username} · {member.userId}
                                </p>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1.5">
                              {member.roles.length === 0 ? (
                                <span className="text-sm text-muted-foreground">@everyone</span>
                              ) : (
                                member.roles.slice(0, 3).map((role) => (
                                  <Badge
                                    key={role.id}
                                    variant="outline"
                                    className="text-xs font-normal"
                                  >
                                    {role.name}
                                  </Badge>
                                ))
                              )}
                              {member.roles.length > 3 ? (
                                <Badge variant="secondary" className="text-xs font-normal">
                                  +{member.roles.length - 3}
                                </Badge>
                              ) : null}
                            </div>
                          </TableCell>
                          <TableCell className="text-sm tabular-nums text-muted-foreground whitespace-nowrap">
                            {member.joinedAt ? formatLocalTime(member.joinedAt) : 'Unknown'}
                          </TableCell>
                          <TableCell>
                            {timedOut ? (
                              <StatusBadge tone="warning" label="Timed out" />
                            ) : member.pending ? (
                              <StatusBadge tone="unknown" label="Screening pending" />
                            ) : (
                              <StatusBadge tone="success" label="Active" />
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              <div className="space-y-2 md:hidden">
                {pageMembers.map((member) => {
                  const timedOut = isFutureTimestamp(member.communicationDisabledUntil);
                  return (
                    <Card
                      key={member.userId}
                      className="cursor-pointer"
                      onClick={() => onSelectMember(member.userId)}
                    >
                      <CardContent className="flex items-center justify-between gap-3 p-4">
                        <div className="flex min-w-0 items-center gap-3">
                          <MemberAvatarPair guildId={guildId} member={member} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-sm font-medium text-foreground">
                                {member.displayName}
                              </span>
                              {member.isBot ? (
                                <Badge variant="secondary" className="text-xs">
                                  Bot
                                </Badge>
                              ) : null}
                            </div>
                            <p className="truncate font-mono text-[13px] text-muted-foreground">
                              @{member.username}
                            </p>
                          </div>
                        </div>
                        {timedOut ? (
                          <StatusBadge tone="warning" label="Timed out" />
                        ) : (
                          <Badge variant="outline" className="shrink-0 text-xs">
                            {member.highestRoleName ?? '@everyone'}
                          </Badge>
                        )}
                      </CardContent>
                    </Card>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-sm text-muted-foreground tabular-nums">
                  Showing {pageMembers.length} of {filteredMembers.length} loaded members (page {safePage} of {totalPages})
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={safePage <= 1}
                    onClick={() => onPageChange(safePage - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={safePage >= totalPages}
                    onClick={() => onPageChange(safePage + 1)}
                  >
                    Next
                  </Button>
                  {membersData.hasMore && onLoadMore ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={loadingMore}
                      onClick={onLoadMore}
                    >
                      {loadingMore ? 'Loading more...' : 'Load more from Discord'}
                    </Button>
                  ) : null}
                </div>
              </div>
            </>
          )}
        </>
      ) : null}

      <Sheet
        open={Boolean(selectedMemberId)}
        onOpenChange={(open) => {
          if (!open) onSelectMember(null);
        }}
      >
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          {selectedMember ? (
            <>
              <SheetHeader>
                <SheetTitle>{selectedMember.displayName}</SheetTitle>
                <SheetDescription className="font-mono text-[13px]">
                  @{selectedMember.username} · {selectedMember.userId}
                </SheetDescription>
              </SheetHeader>

              <div className="mt-5 space-y-5 px-4 pb-6">
                {buildUserBannerUrl(selectedMember.userId, selectedMember.userBannerHash) ? (
                  <div className="overflow-hidden rounded-md border border-border">
                    <img
                      src={buildUserBannerUrl(selectedMember.userId, selectedMember.userBannerHash)!}
                      alt=""
                      className="h-24 w-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex items-center gap-2">
                    <Avatar className="size-12">
                      {buildUserAvatarUrl(selectedMember.userId, selectedMember.userAvatarHash) ? (
                        <AvatarImage
                          src={buildUserAvatarUrl(selectedMember.userId, selectedMember.userAvatarHash)!}
                          alt=""
                          referrerPolicy="no-referrer"
                        />
                      ) : null}
                      <AvatarFallback>{memberInitials(selectedMember)}</AvatarFallback>
                    </Avatar>
                    <div>
                      <p className="text-sm font-medium text-foreground">Global avatar</p>
                      <p className="text-[13px] text-muted-foreground">
                        {selectedMember.userAvatarHash ? 'Custom image' : 'Default initials'}
                      </p>
                    </div>
                  </div>

                  {selectedMember.guildAvatarHash ? (
                    <div className="flex items-center gap-2">
                      <Avatar className="size-12">
                        <AvatarImage
                          src={
                            buildGuildMemberAvatarUrl(
                              guildId,
                              selectedMember.userId,
                              selectedMember.guildAvatarHash,
                            )!
                          }
                          alt=""
                          referrerPolicy="no-referrer"
                        />
                        <AvatarFallback>{memberInitials(selectedMember)}</AvatarFallback>
                      </Avatar>
                      <div>
                        <p className="text-sm font-medium text-foreground">Server avatar</p>
                        <p className="text-[13px] text-muted-foreground">Guild override</p>
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="grid gap-3 rounded-md border border-border bg-muted/30 p-3.5 text-sm sm:grid-cols-2">
                  <div>
                    <p className="text-[13px] text-muted-foreground">Joined server</p>
                    <p className="font-medium tabular-nums text-foreground">
                      {selectedMember.joinedAt
                        ? formatLocalTime(selectedMember.joinedAt)
                        : 'Unavailable'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[13px] text-muted-foreground">Communication timeout</p>
                    <p className="font-medium tabular-nums text-foreground">
                      {isFutureTimestamp(selectedMember.communicationDisabledUntil)
                        ? formatLocalTime(selectedMember.communicationDisabledUntil!)
                        : 'None active'}
                    </p>
                  </div>
                  {selectedMember.avatarDecorationData ? (
                    <div className="sm:col-span-2">
                      <p className="text-[13px] text-muted-foreground">Avatar decoration</p>
                      <p className="font-mono text-[13px] text-foreground">
                        {selectedMember.avatarDecorationData.asset}
                      </p>
                    </div>
                  ) : null}
                </div>

                <div className="space-y-2">
                  <p className="text-sm font-medium text-foreground">Assigned roles</p>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedMember.roles.length === 0 ? (
                      <Badge variant="outline">@everyone</Badge>
                    ) : (
                      selectedMember.roles.map((role) => (
                        <Badge key={role.id} variant="outline" className="text-xs">
                          {role.name}
                        </Badge>
                      ))
                    )}
                  </div>
                </div>

                {onModerateMember && !selectedMember.isBot ? (
                  <div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onModerateMember(selectedMember.userId)}
                    >
                      Open moderation cases
                    </Button>
                  </div>
                ) : null}

                <Separator />

                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-[17px] leading-[1.35] font-semibold">
                      <Shield className="size-4" aria-hidden="true" />
                      <span>Channel access explainer</span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <p className="text-sm text-muted-foreground">
                      Only channels visible to your Discord account are listed. A check is read-only and shows access at the time it runs.
                    </p>

                    {visibleChannels.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        No visible text channels were returned for this server.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <Select
                          value={effectiveChannelId}
                          onValueChange={setSelectedChannelId}
                        >
                          <SelectTrigger
                            aria-label="Select channel to explain access"
                            className="flex-1 min-w-[180px]"
                          >
                            <SelectValue placeholder="Choose a channel" />
                          </SelectTrigger>
                          <SelectContent>
                            {visibleChannels.map((ch) => (
                              <SelectItem key={ch.id} value={ch.id}>
                                #{ch.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          size="sm"
                          disabled={!accessScope || loadingAccess}
                          onClick={() => void handleRunChannelExplainer()}
                        >
                          {loadingAccess ? 'Checking access…' : 'Check channel access'}
                        </Button>
                      </div>
                    )}

                    {loadingAccess ? (
                      <p role="status" className="sr-only">Checking channel access.</p>
                    ) : null}

                    {accessError ? (
                      <Alert variant="destructive">
                        <AlertDescription className="text-sm">{accessError}</AlertDescription>
                      </Alert>
                    ) : null}

                    {channelAccess ? (
                      <div className="space-y-3 rounded-md border border-border bg-muted/30 p-3.5 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-foreground">
                            #{channelAccess.channelName}
                          </span>
                          <StatusBadge
                            tone={
                              channelAccess.effectiveViewChannel === true
                                ? 'success'
                                : channelAccess.effectiveViewChannel === false
                                  ? 'danger'
                                  : 'unknown'
                            }
                            label={
                              channelAccess.effectiveViewChannel === true
                                ? 'Can view'
                                : channelAccess.effectiveViewChannel === false
                                  ? 'Cannot view'
                                  : 'Unknown view'
                            }
                          />
                          <StatusBadge
                            tone={
                              channelAccess.effectiveSendMessages === true
                                ? 'success'
                                : channelAccess.effectiveSendMessages === false
                                  ? 'danger'
                                  : 'unknown'
                            }
                            label={
                              channelAccess.effectiveSendMessages === true
                                ? 'Can send'
                                : channelAccess.effectiveSendMessages === false
                                  ? 'Cannot send'
                                  : 'Unknown send'
                            }
                          />
                        </div>

                        <div className="space-y-1.5">
                          <p className="text-[13px] font-medium text-foreground">
                            Precedence factors
                          </p>
                          <ul className="space-y-1.5">
                            {channelAccess.contributingFactors.map((factor, idx) => (
                              <li
                                key={idx}
                                className="rounded border border-border bg-background/60 px-2.5 py-1.5 text-[13px]"
                              >
                                <span className="font-medium text-foreground">
                                  {factor.label}:
                                </span>{' '}
                                <span className="text-muted-foreground">{factor.effect}</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        {channelAccess.missingInputs.length > 0 ? (
                          <div className="space-y-1">
                            <p className="text-[13px] font-medium text-foreground">
                              Missing or partial inputs
                            </p>
                            <ul className="list-disc pl-4 text-[13px] text-muted-foreground">
                              {channelAccess.missingInputs.map((item, idx) => (
                                <li key={idx}>{item}</li>
                              ))}
                            </ul>
                          </div>
                        ) : null}

                        <p className="text-[13px] text-muted-foreground">
                          {channelAccess.recommendedReview}
                        </p>
                      </div>
                    ) : null}
                  </CardContent>
                </Card>

                {memberAuditEvents.length > 0 ? (
                  <div className="space-y-2">
                    <p className="text-sm font-medium text-foreground">
                      Recent server audit activity
                    </p>
                    <div className="space-y-2">
                      {memberAuditEvents.slice(0, 5).map((evt) => (
                        <button
                          key={evt.id}
                          type="button"
                          onClick={() => onSelectAudit?.(evt)}
                          className="w-full rounded-md border border-border bg-card p-3 text-left hover:bg-accent/50 transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium text-foreground">
                              {formatActionLabel(evt.action)}
                            </span>
                            <StatusBadge
                              tone={outcomeToTone(evt.outcome)}
                              label={outcomeLabel(evt.outcome)}
                            />
                          </div>
                          <p className="mt-1 text-sm text-muted-foreground">{evt.summary}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </>
          ) : (
            <div className="py-8 px-4 space-y-3">
              <SheetHeader>
                <SheetTitle>Member not found</SheetTitle>
                <SheetDescription>
                  This member was not found in the loaded roster for {guildName}.
                </SheetDescription>
              </SheetHeader>
              <Button variant="outline" size="sm" onClick={() => onSelectMember(null)}>
                Close
              </Button>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
