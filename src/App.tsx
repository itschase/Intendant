import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { Bell, LogOut, Moon, Sun, X } from 'lucide-react';
import type {
  AuditRecord,
  GuildDetail,
  GuildRolesResponse,
  GuildSummary,
  InstallPermissionMode,
  InstallUrlsResponse,
  SessionResponse,
} from '../shared/types';
import { ActivityView } from '@/components/ActivityView';
import { AddToDiscordDialog } from '@/components/AddToDiscordDialog';
import { AppSidebar, type NavTab } from '@/components/AppSidebar';
import { AuditDetailDialog } from '@/components/AuditDetailDialog';
import { GuildAvatar } from '@/components/GuildAvatar';
import { OverviewView } from '@/components/OverviewView';
import { RolesPermissionsView } from '@/components/RolesPermissionsView';
import { SetupView } from '@/components/SetupView';
import {
  AccessDeniedState,
  DashboardLoadingSkeleton,
  DegradedUnavailableState,
  EmptyGuildsState,
  LiveSignInScreen,
} from '@/components/StateScreens';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Separator } from '@/components/ui/separator';
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { AdapterError, type IntendantAdapter } from '@/lib/data-adapter';

interface AppProps {
  adapter: IntendantAdapter;
  fixtureBanner?: ReactNode;
  fixtureToolbar?: ReactNode;
}

function getInitialTheme(): 'dark' | 'light' {
  try {
    const saved = window.localStorage.getItem('intendant-theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage errors
  }
  return 'dark';
}

const SECTION_LABELS: Record<NavTab, string> = {
  overview: 'Overview',
  setup: 'Setup',
  roles: 'Roles & Permissions',
  issues: 'Issues',
  activity: 'Activity',
};
const IssuesView = lazy(() => import('@/components/IssuesView'));

function getRecoveredServer(userId: string | undefined): string | undefined {
  if (!userId) return undefined;
  try { return sessionStorage.getItem('intendant:server:' + userId) ?? undefined; }
  catch { return undefined; }
}

export default function App({
  adapter,
  fixtureBanner,
  fixtureToolbar,
}: AppProps) {
  const isFixture = adapter.mode === 'fixture';
  const [theme, setTheme] = useState<'dark' | 'light'>(getInitialTheme);
  const [activeTab, setActiveTab] = useState<NavTab>('overview');

  const [session, setSession] = useState<SessionResponse | null>(null);
  const [serverLookupError, setServerLookupError] = useState<string | null>(null);
  const recoveredServer = useRef<string | undefined>(undefined);
  const [guilds, setGuilds] = useState<GuildSummary[]>([]);
  const [selectedGuildId, setSelectedGuildId] = useState<string | null>(null);
  const [guildDetail, setGuildDetail] = useState<GuildDetail | null>(null);
  const [rolesData, setRolesData] = useState<GuildRolesResponse | null>(null);

  const [loadingSession, setLoadingSession] = useState(true);
  const [loadingGuilds, setLoadingGuilds] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [loadingRoles, setLoadingRoles] = useState(false);
  const [refreshingServers, setRefreshingServers] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [toggling, setToggling] = useState(false);

  const [viewError, setViewError] = useState<AdapterError | null>(null);
  const [rolesError, setRolesError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [refreshFeedback, setRefreshFeedback] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [selectedAudit, setSelectedAudit] = useState<AuditRecord | null>(null);

  const [installDialogOpen, setInstallDialogOpen] = useState(false);
  const [installTargetGuild, setInstallTargetGuild] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [installUrls, setInstallUrls] = useState<InstallUrlsResponse | null>(null);
  const [loadingInstallUrls, setLoadingInstallUrls] = useState(false);
  const [installUrlsError, setInstallUrlsError] = useState<string | null>(null);
  const [awaitingInviteReturn, setAwaitingInviteReturn] = useState(false);
  const [installReturnNotice, setInstallReturnNotice] = useState<string | null>(
    null,
  );

  // Monotonically increasing request counters to drop stale responses during rapid server switches
  const guildsRequestSeqRef = useRef(0);
  const detailRequestSeqRef = useRef(0);
  const rolesRequestSeqRef = useRef(0);
  const installRequestSeqRef = useRef(0);
  const pendingInviteRef = useRef<{
    mode: InstallPermissionMode;
    guildId: string | null;
  } | null>(null);
  const pendingRoleSetupGuildRef = useRef<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('intendant-theme', theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const loadInstallUrls = async (guildId: string | null) => {
    const reqId = ++installRequestSeqRef.current;
    setLoadingInstallUrls(true);
    setInstallUrlsError(null);
    try {
      const data = await adapter.getInstallUrls(guildId ?? undefined);
      if (reqId !== installRequestSeqRef.current) return;
      setInstallUrls(data);
    } catch (err) {
      if (reqId !== installRequestSeqRef.current) return;
      setInstallUrls(null);
      setInstallUrlsError(
        err instanceof Error
          ? err.message
          : 'Could not prepare Discord invite link.',
      );
    } finally {
      if (reqId === installRequestSeqRef.current) {
        setLoadingInstallUrls(false);
      }
    }
  };

  const openAddToDiscord = (
    targetGuild: { id: string; name: string } | null = null,
  ) => {
    setInstallTargetGuild(targetGuild);
    setInstallDialogOpen(true);
    setAwaitingInviteReturn(false);
    void loadInstallUrls(targetGuild?.id ?? null);
  };

  const loadGuildRoles = async (guildId: string) => {
    const reqId = ++rolesRequestSeqRef.current;
    setLoadingRoles(true);
    setRolesError(null);

    try {
      const data = await adapter.getGuildRoles(guildId);
      if (reqId !== rolesRequestSeqRef.current) return;
      if (data.guild.id !== guildId) return;
      setRolesData(data);
    } catch (err) {
      if (reqId !== rolesRequestSeqRef.current) return;
      if (
        err instanceof AdapterError &&
        (err.code === 'GUILD_ACCESS_DENIED' ||
          err.code === 'DISCORD_SESSION_REVOKED' ||
          err.code === 'UNAUTHENTICATED')
      ) {
        setViewError(err);
        setGuildDetail(null);
        setRolesData(null);
      } else {
        setRolesError(
          err instanceof Error
            ? err.message
            : 'Could not load roles from Discord.',
        );
      }
    } finally {
      if (reqId === rolesRequestSeqRef.current) {
        setLoadingRoles(false);
      }
    }
  };

  const loadGuildDetail = async (guildId: string) => {
    const reqId = ++detailRequestSeqRef.current;
    rolesRequestSeqRef.current += 1;
    setLoadingDetail(true);
    setGuildDetail(null);
    setRolesData(null);
    setRolesError(null);
    setLoadingRoles(false);
    setViewError(null);
    setActionError(null);
    setRefreshFeedback(null);
    setActionFeedback(null);
    setSelectedAudit(null);

    try {
      const detail = await adapter.getGuildDetail(guildId);
      if (reqId !== detailRequestSeqRef.current) return;
      if (detail.guild.id !== guildId) return;
      setGuildDetail(detail);
      setGuilds((prev) =>
        prev.map((g) => (g.id === detail.guild.id ? detail.guild : g)),
      );
    } catch (err) {
      if (reqId !== detailRequestSeqRef.current) return;
      setGuildDetail(null);
      if (err instanceof AdapterError) {
        setViewError(err);
      } else {
        setViewError(
          new AdapterError(500, 'UNKNOWN', 'Could not load server diagnostics.'),
        );
      }
    } finally {
      if (reqId === detailRequestSeqRef.current) {
        setLoadingDetail(false);
      }
    }
  };

  const refreshServersAndSelection = async (options?: {
    preferredGuildId?: string | null;
    fromInviteReturn?: boolean;
    lookupServerId?: string;
  }) => {
    if (isFixture) return;
    const reqId = ++guildsRequestSeqRef.current;
    setRefreshingServers(true);
    setServerLookupError(null);
    setViewError(null);
    setActionError(null);
    setInstallReturnNotice(null);
    if (options?.fromInviteReturn) {
      setRefreshFeedback('Checking Discord...');
    }

    try {
      const requestedId = options?.lookupServerId ?? recoveredServer.current;
      const list = requestedId ? await adapter.listGuilds(requestedId) : await adapter.listGuilds();
      if (reqId !== guildsRequestSeqRef.current) return;
      setGuilds(list);
      if (options?.lookupServerId) {
        if (!list.some((guild) => guild.id === options.lookupServerId)) {
          setServerLookupError('Discord could not verify that you manage this server or that Intendant is installed there. Double-check the server ID and your Discord account.');
          return;
        }
        recoveredServer.current = options.lookupServerId;
        if (session?.user?.id) {
          try { sessionStorage.setItem('intendant:server:' + session.user.id, options.lookupServerId); }
          catch { /* Recovery still works for this page if storage is disabled. */ }
        }
      }

      if (list.length === 0) {
        setSelectedGuildId(null);
        setGuildDetail(null);
        setRolesData(null);
        if (options?.fromInviteReturn) {
          setRefreshFeedback(null);
          setInstallReturnNotice(
            'Checked Discord after you returned: no manageable servers were found for this account yet.',
          );
        }
        return;
      }

      const preferred = options?.preferredGuildId ?? selectedGuildId;
      const nextId =
        preferred && list.some((g) => g.id === preferred)
          ? preferred
          : list[0].id;

      setSelectedGuildId(nextId);
      const detailReqId = ++detailRequestSeqRef.current;
      const detail = await adapter.getGuildDetail(nextId);
      if (
        detailReqId !== detailRequestSeqRef.current ||
        detail.guild.id !== nextId
      ) {
        return;
      }
      setGuildDetail(detail);
      setGuilds((prev) =>
        prev.map((g) => (g.id === detail.guild.id ? detail.guild : g)),
      );

      if (activeTab === 'roles') {
        void loadGuildRoles(nextId);
      }

      if (options?.fromInviteReturn && !options.preferredGuildId && list.length > 1) {
        setRefreshFeedback(null);
        setInstallReturnNotice('Servers refreshed. Select the server you used in Discord to verify installation.');
        setInstallDialogOpen(false);
      } else if (options?.fromInviteReturn) {
        if (detail.botAccess.installationStatus === 'installed' && detail.botAccess.hasAdministratorGrant === false) {
          setRefreshFeedback('Administrator required');
          setInstallReturnNotice('Intendant is installed on ' + detail.guild.name + ', but Discord has not granted Administrator.');
          setInstallDialogOpen(false);
        } else if (detail.botAccess.installationStatus === 'installed') {
          setRefreshFeedback('Verified');
          setInstallReturnNotice(
            `Verified with Discord: Intendant is installed on ${detail.guild.name}.`,
          );
          setInstallDialogOpen(false);
        } else if (detail.botAccess.installationStatus === 'not_installed') {
          setRefreshFeedback('Not installed');
          setInstallReturnNotice(
            `Checked Discord after you returned: Intendant is still not installed on ${detail.guild.name}. If you canceled the invite or selected a different server, choose that server or invite again.`,
          );
        } else {
          setRefreshFeedback('Discord unavailable');
          setInstallReturnNotice(
            `Returned from Discord, but Intendant could not verify ${detail.guild.name} right now.`,
          );
        }
      }
    } catch (err) {
      if (reqId !== guildsRequestSeqRef.current) return;
      setRefreshFeedback(null);
      if (options?.lookupServerId && !(err instanceof AdapterError && err.status === 401)) {
        setServerLookupError(err instanceof Error ? err.message : 'Could not check this server with Discord.');
      } else if (err instanceof AdapterError) {
        setViewError(err);
      } else {
        setActionError(
          err instanceof Error
            ? err.message
            : 'Could not refresh servers from Discord.',
        );
      }
    } finally {
      if (reqId === guildsRequestSeqRef.current) {
        setRefreshingServers(false);
        setAwaitingInviteReturn(false);
      }
    }
  };

  const onWindowReturnRef = useRef<() => void>(() => {});
  useEffect(() => {
    onWindowReturnRef.current = () => {
      const pending = pendingInviteRef.current;
      const roleSetupGuildId = pendingRoleSetupGuildRef.current;
      pendingRoleSetupGuildRef.current = null;
      if (!pending && roleSetupGuildId && roleSetupGuildId === selectedGuildId && session?.authenticated && !isFixture) {
        void loadGuildDetail(roleSetupGuildId);
      }
      if (!pending) return;
      pendingInviteRef.current = null;

      if (session?.authenticated && !isFixture) {
        void refreshServersAndSelection({
          preferredGuildId: pending.guildId,
          fromInviteReturn: true,
        });
      } else {
        setAwaitingInviteReturn(false);
        if (!isFixture && session && !session.authenticated) {
          setInstallReturnNotice(
            'Sign in with Discord to refresh your server list and verify bot installation.',
          );
        }
      }
    };
  });

  useEffect(() => {
    const handleFocus = () => {
      onWindowReturnRef.current();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        onWindowReturnRef.current();
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const reqId = ++detailRequestSeqRef.current;
    rolesRequestSeqRef.current += 1;

    (async () => {
      try {
        const nextSession = await adapter.getSession();
        if (cancelled || reqId !== detailRequestSeqRef.current) return;
        setSession(nextSession);

        if (!nextSession.authenticated) {
          setGuilds([]);
          setSelectedGuildId(null);
          setGuildDetail(null);
          setRolesData(null);
          setRolesError(null);
          setLoadingSession(false);
          return;
        }

        setLoadingGuilds(true);
        recoveredServer.current = isFixture ? undefined : getRecoveredServer(nextSession.user?.id);
        const list = recoveredServer.current
          ? await adapter.listGuilds(recoveredServer.current)
          : await adapter.listGuilds();
        if (cancelled || reqId !== detailRequestSeqRef.current) return;
        setGuilds(list);
        setLoadingGuilds(false);
        setLoadingSession(false);

        if (list.length === 0) {
          setSelectedGuildId(null);
          setGuildDetail(null);
          setRolesData(null);
          return;
        }

        const nextId = list.find((guild) => guild.id === recoveredServer.current)?.id ?? list[0].id;
        setSelectedGuildId(nextId);
        setLoadingDetail(true);
        const detail = await adapter.getGuildDetail(nextId);
        if (cancelled || reqId !== detailRequestSeqRef.current) return;
        setGuildDetail(detail);
        setGuilds((prev) =>
          prev.map((g) => (g.id === detail.guild.id ? detail.guild : g)),
        );
        setLoadingDetail(false);
      } catch (err) {
        if (cancelled || reqId !== detailRequestSeqRef.current) return;
        setGuildDetail(null);
        setRolesData(null);
        setLoadingSession(false);
        setLoadingGuilds(false);
        setLoadingDetail(false);
        if (err instanceof AdapterError) {
          setViewError(err);
        } else {
          setViewError(
            new AdapterError(
              503,
              'DISCORD_API_UNAVAILABLE',
              'Unable to connect to Intendant API.',
            ),
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [adapter, isFixture]);

  const handleSelectGuild = (guildId: string) => {
    setSelectedGuildId(guildId);
    setInstallReturnNotice(null);
    void loadGuildDetail(guildId);
    if (activeTab === 'roles') {
      void loadGuildRoles(guildId);
    }
  };

  const handleSelectTab = (tab: NavTab) => {
    setActiveTab(tab);
    if (
      tab === 'roles' &&
      selectedGuildId &&
      !loadingSession &&
      !loadingGuilds &&
      !viewError &&
      rolesData?.guild.id !== selectedGuildId
    ) {
      void loadGuildRoles(selectedGuildId);
    }
  };

  const handleInviteOpened = (
    mode: InstallPermissionMode,
    guildId: string | null,
  ) => {
    pendingInviteRef.current = { mode, guildId };
    setAwaitingInviteReturn(true);
    setInstallReturnNotice(null);
  };

  const handleRefreshDiagnostics = async () => {
    if (!selectedGuildId) return;
    const targetGuildId = selectedGuildId;
    const reqId = detailRequestSeqRef.current;
    setRefreshing(true);
    setActionError(null);
    setInstallReturnNotice(null);
    setRefreshFeedback('Checking Discord...');
    try {
      const updated = await adapter.refreshDiagnostics(targetGuildId);
      if (reqId !== detailRequestSeqRef.current || updated.guild.id !== targetGuildId) {
        return;
      }
      setGuildDetail(updated);
      setGuilds((prev) =>
        prev.map((g) => (g.id === updated.guild.id ? updated.guild : g)),
      );
      if (updated.botAccess.installationStatus === 'unavailable') {
        setRefreshFeedback('Discord unavailable');
      } else if (updated.botAccess.installationStatus === 'not_installed') {
        setRefreshFeedback('Not installed');
      } else if (updated.guild.diagnosticStatus === 'missing_permissions') {
        setRefreshFeedback('Administrator required');
      } else if (updated.botAccess.hasAdministratorGrant !== true) {
        setRefreshFeedback('Could not verify Administrator');
      } else if (updated.botAccess.roleHierarchy?.rolesAboveBot) {
        setRefreshFeedback('Role placement needs attention');
      } else {
        setRefreshFeedback('Administrator verified');
      }
      if (rolesData?.guild.id === targetGuildId) {
        void loadGuildRoles(targetGuildId);
      }
    } catch (err) {
      if (reqId !== detailRequestSeqRef.current) return;
      setRefreshFeedback(null);
      if (
        err instanceof AdapterError &&
        (err.code === 'GUILD_ACCESS_DENIED' ||
          err.code === 'DISCORD_SESSION_REVOKED' ||
          err.code === 'UNAUTHENTICATED')
      ) {
        setViewError(err);
        setGuildDetail(null);
        setRolesData(null);
      } else {
        setActionError(
          err instanceof Error
            ? err.message
            : 'Could not run check right now.',
        );
      }
    } finally {
      if (reqId === detailRequestSeqRef.current) {
        setRefreshing(false);
      }
    }
  };

  const handleToggleDiagnostics = async (nextEnabled: boolean) => {
    if (!selectedGuildId) return;
    const targetGuildId = selectedGuildId;
    const reqId = detailRequestSeqRef.current;
    setToggling(true);
    setActionError(null);
    setActionFeedback('Saving...');
    try {
      const updated = await adapter.setDiagnosticsEnabled(
        targetGuildId,
        nextEnabled,
      );
      if (reqId !== detailRequestSeqRef.current || updated.guild.id !== targetGuildId) {
        return;
      }
      setGuildDetail(updated);
      setGuilds((prev) =>
        prev.map((g) => (g.id === updated.guild.id ? updated.guild : g)),
      );
      setActionFeedback(nextEnabled ? 'Saved (enabled)' : 'Saved (disabled)');
    } catch (err) {
      if (reqId !== detailRequestSeqRef.current) return;
      setActionFeedback(null);
      if (
        err instanceof AdapterError &&
        (err.code === 'GUILD_ACCESS_DENIED' ||
          err.code === 'DISCORD_SESSION_REVOKED' ||
          err.code === 'UNAUTHENTICATED')
      ) {
        setViewError(err);
        setGuildDetail(null);
        setRolesData(null);
      } else {
        setActionError(
          err instanceof Error
            ? err.message
            : 'Could not update Diagnostics setting.',
        );
      }
    } finally {
      if (reqId === detailRequestSeqRef.current) {
        setToggling(false);
      }
    }
  };

  const handleSignOut = async () => {
    guildsRequestSeqRef.current += 1;
    detailRequestSeqRef.current += 1;
    rolesRequestSeqRef.current += 1;
    pendingInviteRef.current = null;
    recoveredServer.current = undefined;
    setServerLookupError(null);
    await adapter.signOut();
    setSession({
      authenticated: false,
      configured: session?.configured ?? true,
      user: null,
      csrfToken: null,
    });
    setGuilds([]);
    setSelectedGuildId(null);
    setGuildDetail(null);
    setRolesData(null);
    setRolesError(null);
    setViewError(null);
    setActionError(null);
    setRefreshFeedback(null);
    setActionFeedback(null);
    setSelectedAudit(null);
    setInstallReturnNotice(null);
    setAwaitingInviteReturn(false);
  };

  const selectedGuildSummary =
    guilds.find((g) => g.id === selectedGuildId) ?? null;
  const currentIssueCount = !viewError && guildDetail?.guild.id === selectedGuildId
    ? guildDetail?.attention.length ?? 0
    : 0;

  const themeToggleButton = (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={
            theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
          }
          onClick={() =>
            setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
          }
          className="size-8 shrink-0"
        >
          {theme === 'dark' ? (
            <Sun className="size-4" aria-hidden="true" />
          ) : (
            <Moon className="size-4" aria-hidden="true" />
          )}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {theme === 'dark' ? 'Light theme' : 'Dark theme'}
      </TooltipContent>
    </Tooltip>
  );

  const installDialog = (
    <AddToDiscordDialog
      open={installDialogOpen}
      onOpenChange={setInstallDialogOpen}
      targetGuild={installTargetGuild}
      installUrls={installUrls}
      loading={loadingInstallUrls}
      error={installUrlsError}
      isFixture={isFixture}
      awaitingReturn={awaitingInviteReturn}
      onRetryLoad={() => void loadInstallUrls(installTargetGuild?.id ?? null)}
      onInviteOpened={handleInviteOpened}
      onRecheckNow={
        session?.authenticated
          ? () =>
              void refreshServersAndSelection({
                preferredGuildId: installTargetGuild?.id ?? selectedGuildId,
                fromInviteReturn: true,
              })
          : undefined
      }
    />
  );

  const renderWorkspaceContent = () => {
    if (loadingSession || loadingGuilds) {
      return <DashboardLoadingSkeleton />;
    }

    if (
      viewError &&
      (viewError.code === 'DISCORD_SESSION_REVOKED' ||
        viewError.code === 'UNAUTHENTICATED')
    ) {
      return (
        <LiveSignInScreen
          configured={session?.configured ?? true}
          signInUrl={adapter.signInUrl}
          onOpenAddToDiscord={() => openAddToDiscord(null)}
        />
      );
    }

    if (viewError && viewError.code === 'GUILD_ACCESS_DENIED') {
      return (
        <AccessDeniedState
          serverLabel={selectedGuildSummary?.name}
          message={viewError.message}
          onRefreshServers={
            !isFixture ? () => void refreshServersAndSelection() : undefined
          }
        />
      );
    }

    if (
      viewError &&
      (viewError.code === 'DISCORD_API_UNAVAILABLE' ||
        viewError.code === 'DISCORD_AUTHORITY_UNAVAILABLE')
    ) {
      return (
        <DegradedUnavailableState
          message={viewError.message}
          lastChecked={selectedGuildSummary?.lastDiagnosticAt}
          isFixture={isFixture}
          onRetry={
            selectedGuildId
              ? () => void loadGuildDetail(selectedGuildId)
              : () => void refreshServersAndSelection()
          }
        />
      );
    }

    if (guilds.length === 0) {
      return (
        <EmptyGuildsState
          isFixture={isFixture}
          isRefreshing={refreshingServers}
          onRefreshServers={() => void refreshServersAndSelection()}
          onOpenAddToDiscord={() => openAddToDiscord(null)}
          account={session?.user?.username}
          lookupError={serverLookupError}
          onLookup={(serverId) => void refreshServersAndSelection({ lookupServerId: serverId, preferredGuildId: serverId })}
        />
      );
    }

    if (activeTab === 'roles') {
      const activeRolesData =
        rolesData && rolesData.guild.id === selectedGuildSummary?.id
          ? rolesData
          : null;
      return (
        <RolesPermissionsView
          key={selectedGuildSummary?.id ?? 'none'}
          guildName={
            guildDetail?.guild.name ?? selectedGuildSummary?.name ?? 'Server'
          }
          rolesData={activeRolesData}
          loading={loadingRoles}
          isRefreshing={loadingRoles}
          error={rolesError}
          isFixture={isFixture}
          onRefresh={() => {
            if (selectedGuildId) {
              void loadGuildRoles(selectedGuildId);
            }
          }}
          onNavigateSetup={() => handleSelectTab('setup')}
        />
      );
    }

    if (loadingDetail || !guildDetail || guildDetail.guild.id !== selectedGuildId) {
      return <DashboardLoadingSkeleton />;
    }

    if (activeTab === 'overview') {
      return (
        <OverviewView
          key={guildDetail.guild.id}
          detail={guildDetail}
          isFixture={isFixture}
          isRefreshing={refreshing}
          actionError={actionError}
          onRefreshDiagnostics={() => void handleRefreshDiagnostics()}
          onNavigate={handleSelectTab}
          onSelectAudit={setSelectedAudit}
          onInviteBot={() =>
            openAddToDiscord({
              id: guildDetail.guild.id,
              name: guildDetail.guild.name,
            })
          }
        />
      );
    }

    if (activeTab === 'setup') {
      return (
        <SetupView
          key={guildDetail.guild.id}
          detail={guildDetail}
          isFixture={isFixture}
          isRefreshing={refreshing}
          isToggling={toggling}
          actionError={actionError}
          refreshFeedback={refreshFeedback}
          actionFeedback={actionFeedback}
          onRefreshDiagnostics={() => void handleRefreshDiagnostics()}
          onToggleDiagnostics={(next) => void handleToggleDiagnostics(next)}
          onInviteOpened={(mode, guildId) => handleInviteOpened(mode, guildId)}
          onRoleSetupOpened={() => { pendingRoleSetupGuildRef.current = guildDetail.guild.id; }}
        />
      );
    }

    if (activeTab === 'issues') {
      return (
        <Suspense fallback={<DashboardLoadingSkeleton />}>
          <IssuesView
            detail={guildDetail}
            isFixture={isFixture}
            isRefreshing={refreshing}
            actionError={actionError}
            onRefresh={() => void handleRefreshDiagnostics()}
            onOpenSetup={() => handleSelectTab('setup')}
            onOpenActivity={() => handleSelectTab('activity')}
          />
        </Suspense>
      );
    }

    return (
      <ActivityView
        key={guildDetail.guild.id}
        detail={guildDetail}
        isFixture={isFixture}
        onSelectAudit={setSelectedAudit}
      />
    );
  };

  // Unauthenticated live sign-in shell (no empty sidebar chrome)
  if (!loadingSession && session && !session.authenticated) {
    return (
      <TooltipProvider>
        <div className="min-h-svh bg-background text-foreground flex flex-col">
          {fixtureBanner}
          <header className="border-b border-border bg-background">
            <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
              <span className="text-[18px] leading-[1.35] font-semibold text-foreground">
                Intendant
              </span>
              {themeToggleButton}
            </div>
          </header>
          <main id="main-content" className="mx-auto w-full max-w-5xl flex-1 px-4 sm:px-6">
            {installReturnNotice ? (
              <Alert className="mt-6 bg-card">
                <AlertTitle className="text-sm font-medium">
                  Discord invite opened
                </AlertTitle>
                <AlertDescription className="text-sm text-muted-foreground">
                  {installReturnNotice}
                </AlertDescription>
              </Alert>
            ) : null}
            <LiveSignInScreen
              configured={session.configured}
              signInUrl={adapter.signInUrl}
              onOpenAddToDiscord={() => openAddToDiscord(null)}
            />
          </main>
          {installDialog}
        </div>
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider>
      <div className="flex min-h-svh flex-col bg-background text-foreground">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
        >
          Skip to main content
        </a>

        {fixtureBanner}

        <SidebarProvider className="min-h-0 flex-1">
          <AppSidebar
            guilds={guilds}
            selectedGuildId={selectedGuildId}
            activeTab={activeTab}
            isFixture={isFixture}
            isRefreshingServers={refreshingServers}
            onSelectGuild={handleSelectGuild}
            onSelectTab={handleSelectTab}
            onRefreshServers={() => void refreshServersAndSelection()}
            onOpenAddToDiscord={() => openAddToDiscord(null)}
            onInviteGuild={(guild) =>
              openAddToDiscord({ id: guild.id, name: guild.name })
            }
          />

          <SidebarInset>
            <header className="sticky top-0 z-20 flex h-13 shrink-0 items-center justify-between gap-2 border-b border-border bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/85">
              <div className="flex min-w-0 items-center gap-2">
                <SidebarTrigger className="-ml-1 shrink-0" />
                <Separator orientation="vertical" className="mr-1 h-4 shrink-0" />
                {selectedGuildSummary ? (
                  <div className="flex min-w-0 items-center gap-2">
                    <GuildAvatar
                      name={selectedGuildSummary.name}
                      guildId={selectedGuildSummary.id}
                      iconHash={selectedGuildSummary.iconHash}
                      size="sm"
                      className="md:hidden"
                    />
                    <span className="truncate text-sm font-medium text-foreground">
                      {selectedGuildSummary.name}
                    </span>
                    <span className="hidden sm:inline text-muted-foreground" aria-hidden="true">
                      /
                    </span>
                    <span className="hidden sm:inline text-sm text-muted-foreground whitespace-nowrap">
                      {SECTION_LABELS[activeTab]}
                    </span>
                  </div>
                ) : (
                  <span className="text-sm font-medium text-muted-foreground">
                    {SECTION_LABELS[activeTab]}
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {selectedGuildSummary && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="relative"
                        aria-label={currentIssueCount
                          ? `Server issues (${currentIssueCount})`
                          : 'Server issues'}
                        onClick={() => handleSelectTab('issues')}
                      >
                        <Bell className="size-4" aria-hidden="true" />
                        {currentIssueCount > 0 && (
                          <span
                            aria-hidden="true"
                            className="absolute right-0 top-0 rounded-full bg-destructive px-1 text-[10px] leading-4 text-white tabular-nums"
                          >
                            {currentIssueCount}
                          </span>
                        )}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Server issues</TooltipContent>
                  </Tooltip>
                )}
                {themeToggleButton}

                {session?.authenticated && session.user ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 max-w-[140px] sm:max-w-[180px]"
                      >
                        <span className="truncate">
                          {session.user.globalName ?? session.user.username}
                        </span>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                      <DropdownMenuLabel className="font-normal">
                        <div className="flex flex-col space-y-0.5">
                          <span className="text-sm font-medium text-foreground">
                            {session.user.globalName ?? session.user.username}
                          </span>
                          <span className="font-mono text-[13px] text-muted-foreground">
                            @{session.user.username}
                          </span>
                        </div>
                      </DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {isFixture ? (
                        <DropdownMenuItem disabled>
                          Sign out (disabled in demo)
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem onClick={() => void handleSignOut()}>
                          <LogOut className="size-4" aria-hidden="true" />
                          <span>Sign out or switch account</span>
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </div>
            </header>

            {fixtureToolbar}

            <main id="main-content" className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 space-y-4">
              {installReturnNotice ? (
                <Alert className="bg-card pr-10 relative">
                  <AlertTitle className="text-sm font-medium">
                    Installation check after returning from Discord
                  </AlertTitle>
                  <AlertDescription className="text-sm font-normal leading-relaxed text-muted-foreground">
                    {installReturnNotice}
                  </AlertDescription>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Dismiss installation check notice"
                    className="absolute top-2 right-2 size-7"
                    onClick={() => setInstallReturnNotice(null)}
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </Button>
                </Alert>
              ) : null}

              {renderWorkspaceContent()}
            </main>
          </SidebarInset>
        </SidebarProvider>

        {installDialog}

        <AuditDetailDialog
          record={selectedAudit}
          guildName={
            guildDetail?.guild.name ??
            selectedGuildSummary?.name ??
            'Unknown server'
          }
          isFixture={isFixture}
          onOpenChange={(open) => {
            if (!open) setSelectedAudit(null);
          }}
        />
      </div>
    </TooltipProvider>
  );
}
