import { administratorRequiredCopy, hasServerAdministrator, isRecoveryTab } from '../shared/server-permission-lock';
import type { EmbedMessageDraft } from '../shared/types';
import type { ContentBundleDraft } from '../shared/content-bundles';
import { workspaceLabels as SECTION_LABELS } from '@/lib/workspace-categories';
import { RelatedWorkspaces } from '@/components/RelatedWorkspaces';
import { WorkspaceFinder } from '@/components/WorkspaceFinder';
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useRef, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import {
  IconBell as Bell,
  IconMoon as Moon,
  IconSun as Sun,
  IconX as X,
} from '@tabler/icons-react';
import { toast } from 'sonner';
import type {
  AuditRecord,
  DiscordNativeAuditEntry,
  DiscordNativeAuditResponse,
  EmbedsWorkspaceResponse,
  GuildAppearanceResponse,
  GuildAppearanceSettings,
  GuildDetail,
  GuildMembersResponse,
  GuildRolesResponse,
  GuildSummary,
  InstallPermissionMode,
  InstallUrlsResponse,
  NotificationPreferences,
  NotificationsWorkspaceResponse,
  SessionResponse,
  SocialWorkspaceResponse,
} from '../shared/types';
import { createCommunityStatsClient } from '@/lib/community-stats-client';
import { createModerationClient } from '@/lib/moderation-client';
import { AddToDiscordDialog } from '@/components/AddToDiscordDialog';
import { AppSidebar, type NavTab } from '@/components/AppSidebar';
import { AuditDetailDialog } from '@/components/AuditDetailDialog';
import { DiscordAccountMenu } from '@/components/DiscordAccount';
import { ServerHome } from '@/components/ServerHome';
import { DashboardRouteBoundary } from '@/components/DashboardRouteBoundary';
import { loadDashboardModule } from '@/lib/dashboard-module';
import { GuildAvatar } from '@/components/GuildAvatar';
import {
  AccessDeniedState,
  DashboardLoadingSkeleton,
  DegradedUnavailableState,
  LiveSignInScreen,
  NotFoundRouteState,
} from '@/components/StateScreens';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Separator } from '@/components/ui/separator';
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar';
import { Toaster } from '@/components/ui/sonner';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { AdapterError, type IntendantAdapter } from '@/lib/data-adapter';
import {
  buildDashboardPath,
  parseDashboardUrl,
  sanitizeAppReturnPath,
  type AdminAccessTab,
  type AdminSection,
  type RouteQueryState,
} from '@/lib/routing';

const PublicSiteShell = lazy(() =>
  import('@/components/PublicSiteShell').then((m) => ({ default: m.PublicSiteShell })),
);
const SiteAdminView = lazy(() =>
  import('@/components/SiteAdminView').then((m) => ({ default: m.SiteAdminView })),
);

interface AppProps {
  adapter: IntendantAdapter;
  fixtureBanner?: ReactNode;
  fixtureToolbar?: ReactNode;
  renderFixtureWorkspaceTools?: (props: { guildId: string; guildName: string }) => ReactNode;
  renderNativeAuditAccessory?: (props: { guildId: string; entry: DiscordNativeAuditEntry }) => ReactNode;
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

// Keep infrequently opened workspaces out of the initial dashboard script.
function lazyDashboardRoute<Props extends object>(
  label: string,
  load: () => Promise<(props: Props) => ReactNode>,
) {
  const Route = lazy(async () => ({ default: await loadDashboardModule(load) }));
  return function DashboardRoute(props: Props) {
    return <DashboardRouteBoundary label={label}><Route {...props} /></DashboardRouteBoundary>;
  };
}

const ServerOperationsView = lazyDashboardRoute('Server Operations', async () =>
  (await import('@/components/ServerOperationsView')).ServerOperationsView);
const ChannelDirectoryView = lazyDashboardRoute('Channel Directory', async () =>
  (await import('@/components/ChannelDirectoryView')).ChannelDirectoryView);
const LaunchDeskView = lazyDashboardRoute('Launch Desk', async () =>
  (await import('@/components/LaunchDeskView')).LaunchDeskView);
const PublishingCalendarView = lazyDashboardRoute('Publishing Calendar', async () =>
  (await import('@/components/PublishingCalendarView')).PublishingCalendarView);

const ActivityView = lazyDashboardRoute('Activity', async () =>
  (await import('@/components/ActivityView')).ActivityView);
const AutoRolesCard = lazyDashboardRoute('Auto Roles', async () =>
  (await import('@/components/AutoRolesCard')).AutoRolesCard);
const CommunityStatsView = lazyDashboardRoute('Stats', async () =>
  (await import('@/components/CommunityStatsView')).CommunityStatsView);
const StatisticsChannelsView = lazyDashboardRoute('Statistics Channels', async () =>
  (await import('@/components/StatisticsChannelsView')).StatisticsChannelsView);
const AppearanceView = lazyDashboardRoute('Appearance', async () =>
  (await import('@/components/AppearanceView')).AppearanceView);
const MembersView = lazyDashboardRoute('Members', async () =>
  (await import('@/components/MembersView')).MembersView);
const ModerationView = lazyDashboardRoute('Moderation', async () =>
  (await import('@/components/ModerationView')).ModerationView);
const NotificationsView = lazyDashboardRoute('Notifications', async () =>
  (await import('@/components/NotificationsView')).NotificationsView);
const OverviewView = lazyDashboardRoute('Overview', async () =>
  (await import('@/components/OverviewView')).OverviewView);
const RolesPermissionsView = lazyDashboardRoute('Roles & Permissions', async () =>
  (await import('@/components/RolesPermissionsView')).RolesPermissionsView);
const SetupView = lazyDashboardRoute('Setup', async () =>
  (await import('@/components/SetupView')).SetupView);

const CreatorHubView = lazyDashboardRoute('Creator Hub', async () => (await import('@/components/CreatorHubView')).CreatorHubView);
const NetworkConsoleView = lazyDashboardRoute('Networks', async () => (await import('@/components/NetworkConsoleView')).default);
const RolePanelsView = lazyDashboardRoute('Role Panels', async () => (await import('@/components/RolePanelsView')).RolePanelsView);
const ContentBundlesView = lazyDashboardRoute('Content Bundles', async () => (await import('@/components/ContentBundlesView')).ContentBundlesView);
const OperatorReviewView = lazyDashboardRoute('Review Queue', async () => (await import('@/components/OperatorReviewView')).OperatorReviewView);
const CampaignBriefsView = lazyDashboardRoute('Campaign Briefs', async () => (await import('@/components/CampaignBriefsView')).CampaignBriefsView);
const CreatorSourcesView = lazyDashboardRoute('Creator Sources', async () => (await import('@/components/CreatorSourcesView')).CreatorSourcesView);
const FanSubscriptionsView = lazyDashboardRoute('Fan Subscriptions', async () => (await import('@/components/RolePanelsView')).FanSubscriptionsView);
const CreatorTeamsView = lazyDashboardRoute('Creator Teams', async () => (await import('@/components/CreatorTeamsView')).CreatorTeamsView);
const MemberPerksView = lazyDashboardRoute('Member Perks', async () => (await import('@/components/MemberPerksView')).MemberPerksView);
const MultiServerPublishView = lazyDashboardRoute('Multi-Server Publishing', async () => (await import('@/components/MultiServerPublishView')).MultiServerPublishView);
const BlueprintsView = lazyDashboardRoute('Blueprints', async () => (await import('@/components/BlueprintsView')).BlueprintsView);
const BrandKitsView = lazyDashboardRoute('Brand Kits', async () => (await import('@/components/BrandKitsView')).BrandKitsView);
const IssuesView = lazy(() => loadDashboardModule(() => import('@/components/IssuesView')));
const EmbedStudioView = lazy(() => loadDashboardModule(() => import('@/components/EmbedStudioView')).then(module => ({ default: module.EmbedStudioView })));
const SocialAlertsView = lazy(() => loadDashboardModule(() => import('@/components/SocialAlertsView')).then(module => ({ default: module.SocialAlertsView })));
const AnnouncementsView = lazy(() => loadDashboardModule(() => import('@/components/AnnouncementsView')).then(module => ({ default: module.AnnouncementsView })));

function getRecoveredServer(userId: string | undefined): string | undefined {
  if (!userId) return undefined;
  try {
    return sessionStorage.getItem('intendant:server:' + userId) ?? undefined;
  } catch {
    return undefined;
  }
}

function mergeGuildSummary(guilds: GuildSummary[], next: GuildSummary): GuildSummary[] {
  if (!guilds.some((guild) => guild.id === next.id)) return [...guilds, next];
  return guilds.map((guild) => {
    if (guild.id !== next.id) return guild;
    // A failed diagnostics check is not evidence that a previously verified bot left.
    if (guild.installationStatus === 'installed' &&
        (next.installationStatus === 'unavailable' || next.installationStatus === 'unknown')) {
      return { ...next, installationStatus: 'installed' };
    }
    return next;
  });
}

export default function App({
  adapter,
  fixtureBanner,
  fixtureToolbar,
  renderFixtureWorkspaceTools,
  renderNativeAuditAccessory,
}: AppProps) {
  const isFixture = adapter.mode === 'fixture';
  const initialRoute = parseDashboardUrl(
    window.location.pathname,
    window.location.search,
  );

  const [theme, setTheme] = useState<'dark' | 'light'>(getInitialTheme);
  const [routeKind, setRouteKind] = useState<'public' | 'root' | 'server' | 'admin' | 'not_found'>(initialRoute.kind);
  const [publicSlug, setPublicSlug] = useState<string>(initialRoute.publicSlug ?? '/');
  const [adminSection, setAdminSection] = useState<AdminSection>(initialRoute.adminSection ?? 'access');
  const [adminAccessTab, setAdminAccessTab] = useState<AdminAccessTab>(initialRoute.adminAccessTab ?? 'applications');
  const [adminPageId, setAdminPageId] = useState<string | null>(initialRoute.adminPageId ?? null);
  const [pendingReviewCount, setPendingReviewCount] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>(initialRoute.tab);
  const [routeQuery, setRouteQuery] = useState<RouteQueryState>(initialRoute.query);
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(initialRoute.issueId);
  const [deepLinkedAuditId, setDeepLinkedAuditId] = useState<string | null>(initialRoute.auditId);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(initialRoute.memberId);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(initialRoute.templateId);
  const [selectedRuleId, setSelectedRuleId] = useState<string | null>(initialRoute.ruleId);
  const [notFoundRoute, setNotFoundRoute] = useState<boolean>(initialRoute.kind === 'not_found');

  const [session, setSession] = useState<SessionResponse | null>(null);
  const statsClient = useMemo(
    () => {
      if (adapter.mode === 'live') return createCommunityStatsClient(() => session?.csrfToken ?? null);
      const client = adapter.getStatsClient?.();
      if (!client) throw new Error('Fixture adapter must supply the statistics client.');
      return client;
    },
    [adapter, session?.csrfToken],
  );
  const moderationClient = useMemo(
    () => {
      if (adapter.mode === 'live') return createModerationClient(() => session?.csrfToken ?? null);
      const client = adapter.getModerationClient?.();
      if (!client) throw new Error('Fixture adapter must supply the moderation client.');
      return client;
    },
    [adapter, session?.csrfToken],
  );
  const [serverLookupError, setServerLookupError] = useState<string | null>(null);
  const recoveredServer = useRef<string | undefined>(undefined);
  const [guilds, setGuilds] = useState<GuildSummary[]>([]);
  const [selectedGuildId, setSelectedGuildId] = useState<string | null>(
    initialRoute.kind === 'server' ? initialRoute.guildId : null,
  );
  useEffect(() => {
    if (routeKind === 'public') return;
    if (routeKind === 'admin') {
      document.title = 'Intendant | Site administration';
      return;
    }
    const colorRoles = activeTab === 'role-panels' && routeQuery.panelTab === 'color-roles';
    const name = selectedGuildId ? colorRoles ? 'Color Roles' : SECTION_LABELS[activeTab] : undefined;
    document.title = name ? 'Intendant | ' + name : 'Intendant';
  }, [routeKind, activeTab, routeQuery.panelTab, selectedGuildId]);
  const [guildDetail, setGuildDetail] = useState<GuildDetail | null>(null);
  const [rolesData, setRolesData] = useState<GuildRolesResponse | null>(null);
  const [roleAuditTarget, setRoleAuditTarget] = useState<{ guildId:string; roleId:string } | null>(null);
  const [discordAuditData, setDiscordAuditData] = useState<DiscordNativeAuditResponse | null>(null);
  const [notificationsData, setNotificationsData] = useState<NotificationsWorkspaceResponse | null>(null);
  const [membersData, setMembersData] = useState<GuildMembersResponse | null>(null);
  const [appearanceData, setAppearanceData] = useState<GuildAppearanceResponse | null>(null);
  const [embedsData, setEmbedsData] = useState<EmbedsWorkspaceResponse | null>(null);
  const [socialData, setSocialData] = useState<SocialWorkspaceResponse | null>(null);

  const [loadingSession, setLoadingSession] = useState(true);
  const [loadingGuilds, setLoadingGuilds] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [loadingRoles, setLoadingRoles] = useState(false);
  const [loadingDiscordAudit, setLoadingDiscordAudit] = useState(false);
  const [loadingNotifications, setLoadingNotifications] = useState(false);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [loadingMoreMembers, setLoadingMoreMembers] = useState(false);
  const [loadingAppearance, setLoadingAppearance] = useState(false);
  const [loadingEmbeds, setLoadingEmbeds] = useState(false);
  const [loadingSocial, setLoadingSocial] = useState(false);

  const [refreshingServers, setRefreshingServers] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [mutatingIssueId, setMutatingIssueId] = useState<string | null>(null);
  const [savingNotificationPrefs, setSavingNotificationPrefs] = useState(false);
  const [sendingNotificationCat, setSendingNotificationCat] = useState<'test' | 'digest' | null>(null);
  const [savingAppearance, setSavingAppearance] = useState(false);
  const [mutatingEmbeds, setMutatingEmbeds] = useState(false);
  const [bundleStudioSeed, setBundleStudioSeed] = useState<{ guildId: string; accountId: string; isFixture: boolean; draft: ContentBundleDraft } | null>(null);
  const [creatorStudioSeed, setCreatorStudioSeed] = useState<{ guildId: string; accountId: string; isFixture: boolean; seed: { title: string; draft: EmbedMessageDraft } } | null>(null);
  const [studioDraftScope, setStudioDraftScope] = useState<{guildId:string;count:number} | null>(null);
  const [campaignDraftGuild, setCampaignDraftGuild] = useState<string | null>(null);
  const reportCampaignDraft = useCallback((guildId: string, dirty: boolean) => {
    setCampaignDraftGuild(current => dirty ? guildId : current === guildId ? null : current);
  }, []);
  const [launchDraftGuild, setLaunchDraftGuild] = useState<string | null>(null);
  const reportLaunchDraft = useCallback((guildId: string, dirty: boolean) => {
    setLaunchDraftGuild(current => dirty ? guildId : current === guildId ? null : current);
  }, []);
  const [pendingStudioLeave, setPendingStudioLeave] = useState<{
    guildId:string; userId:string; tab: 'embeds' | 'campaign-briefs' | 'launch-desk'; intent: {kind:'home'} | {kind:'tab';tab:NavTab;studio?:RouteQueryState['studio'];schedule?:string;query?:RouteQueryState} | {kind:'guild';guildId:string};
  } | null>(null);
  const studioLeaveTrigger = useRef<HTMLElement | null>(null);
  const studioLeaveConfirmed = useRef(false);
  const reportStudioDrafts = useCallback((guildId:string,count:number) => {
    setStudioDraftScope(current => count > 0
      ? (current?.guildId===guildId && current.count===count ? current : {guildId,count})
      : current?.guildId===guildId ? null : current);
    if (count===0) setPendingStudioLeave(current=>current?.guildId===guildId ? null : current);
  }, [setStudioDraftScope, setPendingStudioLeave]);
  const [mutatingSocial, setMutatingSocial] = useState(false);

  const [viewError, setViewError] = useState<AdapterError | null>(null);
  const [rolesError, setRolesError] = useState<string | null>(null);
  const [discordAuditError, setDiscordAuditError] = useState<string | null>(null);
  const [notificationsError, setNotificationsError] = useState<string | null>(null);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [appearanceError, setAppearanceError] = useState<string | null>(null);
  const [embedsError, setEmbedsError] = useState<string | null>(null);
  const [socialError, setSocialError] = useState<string | null>(null);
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
  const [installReturnNotice, setInstallReturnNotice] = useState<string | null>(null);

  // Monotonically increasing request counters to drop stale responses during rapid server switches
  const guildsRequestSeqRef = useRef(0);
  const detailRequestSeqRef = useRef(0);
  const rolesRequestSeqRef = useRef(0);
  const discordAuditSeqRef = useRef(0);
  const notificationsSeqRef = useRef(0);
  const membersSeqRef = useRef(0);
  const appearanceSeqRef = useRef(0);
  const embedsSeqRef = useRef(0);
  const socialSeqRef = useRef(0);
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

  const writeBrowserUrl = (path: string, replace = false) => {
    try {
      if (window.location.pathname + window.location.search === path) return;
      if (replace) {
        window.history.replaceState(null, '', path);
      } else {
        window.history.pushState(null, '', path);
      }
    } catch {
      // Ignore history restrictions
    }
  };

  const routeStateRef = useRef({
    guildId: initialRoute.kind === 'server' ? initialRoute.guildId : null,
    tab: initialRoute.tab,
    issueId: initialRoute.issueId,
    auditId: initialRoute.auditId,
    memberId: initialRoute.memberId,
    templateId: initialRoute.templateId,
    ruleId: initialRoute.ruleId,
    query: initialRoute.query,
  });

  const navigateToRoute = (
    next: {
      guildId: string;
      tab: NavTab;
      issueId?: string | null;
      auditId?: string | null;
      memberId?: string | null;
      templateId?: string | null;
      ruleId?: string | null;
      query?: RouteQueryState;
    },
    options?: { replace?: boolean; updateUrl?: boolean },
  ) => {
    setPendingStudioLeave(null);
    setRoleAuditTarget(null);
    const cleanQuery = next.query ?? {};
    routeStateRef.current = {
      guildId: next.guildId,
      tab: next.tab,
      issueId: next.issueId ?? null,
      auditId: next.auditId ?? null,
      memberId: next.memberId ?? null,
      templateId: next.templateId ?? null,
      ruleId: next.ruleId ?? null,
      query: cleanQuery,
    };
    setNotFoundRoute(false);
    setRouteKind('server');
    setSelectedGuildId(next.guildId);
    setActiveTab(next.tab);
    setSelectedIssueId(next.issueId ?? null);
    setDeepLinkedAuditId(next.auditId ?? null);
    setSelectedMemberId(next.memberId ?? null);
    setSelectedTemplateId(next.templateId ?? null);
    setSelectedRuleId(next.ruleId ?? null);
    setRouteQuery(cleanQuery);

    const path = buildDashboardPath({
      guildId: next.guildId,
      tab: next.tab,
      issueId: next.issueId ?? null,
      auditId: next.auditId ?? null,
      memberId: next.memberId ?? null,
      templateId: next.templateId ?? null,
      ruleId: next.ruleId ?? null,
      query: cleanQuery,
    });
    if (options?.updateUrl !== false) writeBrowserUrl(path, Boolean(options?.replace));
  };

  const updateRouteQuery = (patch: Partial<RouteQueryState>) => {
    const current = routeStateRef.current;
    const gId = current.guildId ?? selectedGuildId;
    if (!gId) return;
    const merged: RouteQueryState = { ...current.query, ...patch };
    for (const key of Object.keys(merged) as Array<keyof RouteQueryState>) {
      if (merged[key] === undefined) {
        delete merged[key];
      }
    }
    navigateToRoute(
      {
        guildId: gId,
        tab: current.tab,
        issueId: current.issueId,
        auditId: current.auditId,
        memberId: current.memberId,
        templateId: current.templateId,
        ruleId: current.ruleId,
        query: merged,
      },
      { replace: true },
    );
  };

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

  const refreshSessionOnly = async (options?: { includePendingCount?: boolean }): Promise<SessionResponse | null> => {
    try {
      const next = await adapter.getSession(options);
      setSession(next);
      if (typeof next.access?.pendingCount === 'number') {
        setPendingReviewCount(next.access.pendingCount);
      }
      return next;
    } catch {
      return null;
    }
  };

  const handleGuildAuthError = (err: unknown): boolean => {
    if (
      err instanceof AdapterError &&
      (err.code === 'SITE_ACCESS_REQUIRED' ||
        err.code === 'SITE_ACCESS_UNAVAILABLE')
    ) {
      setPendingStudioLeave(null);
      setStudioDraftScope(null);
      setCampaignDraftGuild(null);
      setLaunchDraftGuild(null);
      setGuildDetail(null);
      resetGuildScopedBuffers();
      if (err.code === 'SITE_ACCESS_REQUIRED') {
        void refreshSessionOnly();
        setRouteKind('public');
        setPublicSlug('/apply');
        writeBrowserUrl('/apply', true);
      } else {
        setViewError(err);
      }
      return true;
    }
    if (
      err instanceof AdapterError &&
      (err.code === 'GUILD_ACCESS_DENIED' ||
        err.code === 'DISCORD_SESSION_REVOKED' ||
        err.code === 'UNAUTHENTICATED')
    ) {
      setPendingStudioLeave(null);
      setStudioDraftScope(null);
      setCampaignDraftGuild(null);
      setLaunchDraftGuild(null);
      setViewError(err);
      setGuildDetail(null);
      setRolesData(null);
      setNotificationsData(null);
      setMembersData(null);
      setAppearanceData(null);
      setEmbedsData(null);
      setSocialData(null);
      setDiscordAuditData(null);
      return true;
    }
    return false;
  };

  const loadGuildRoles = async (guildId: string) => {
    const reqId = ++rolesRequestSeqRef.current;
    setLoadingRoles(true);
    setRolesError(null);
    try {
      const data = await adapter.getGuildRoles(guildId);
      if (reqId !== rolesRequestSeqRef.current) return;
      if (data.guild.id !== guildId) {
        setRolesData(null);
        setRolesError('Discord role data did not match this server. Refresh to try again.');
        return;
      }
      if (!data.userAuthority.authorized) {
        handleGuildAuthError(new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Your account no longer has access to this server.'));
        return;
      }
      if (data.installationStatus === 'unavailable' &&
          rolesData?.guild.id === guildId && rolesData.installationStatus === 'installed' &&
          rolesData.userAuthority.reason === data.userAuthority.reason) {
        setRolesError(data.statusMessage || 'Discord role information is currently unavailable.');
        return;
      }
      setRolesData(data);
    } catch (err) {
      if (reqId !== rolesRequestSeqRef.current) return;
      if (!handleGuildAuthError(err)) {
        // Only a structured bot-read failure reaffirms the human's authority for this guild.
        setRolesData(null);
        setRolesError(
          err instanceof Error ? err.message : 'Could not load roles from Discord.',
        );
      }
    } finally {
      if (reqId === rolesRequestSeqRef.current) {
        setLoadingRoles(false);
      }
    }
  };

  const loadDiscordAudit = async (guildId: string) => {
    const reqId = ++discordAuditSeqRef.current;
    setLoadingDiscordAudit(true);
    setDiscordAuditError(null);
    try {
      const data = await adapter.getDiscordAuditLog(guildId);
      if (reqId !== discordAuditSeqRef.current || data.guildId !== guildId) return;
      setDiscordAuditData(data);
    } catch (err) {
      if (reqId !== discordAuditSeqRef.current) return;
      if (!handleGuildAuthError(err)) {
        setDiscordAuditError(
          err instanceof Error
            ? err.message
            : 'Could not load Discord audit log.',
        );
      }
    } finally {
      if (reqId === discordAuditSeqRef.current) {
        setLoadingDiscordAudit(false);
      }
    }
  };

  const loadNotificationsWorkspace = async (guildId: string) => {
    const reqId = ++notificationsSeqRef.current;
    setLoadingNotifications(true);
    setNotificationsError(null);
    try {
      const data = await adapter.getNotificationsWorkspace(guildId);
      if (reqId !== notificationsSeqRef.current || data.guild.id !== guildId) return;
      setNotificationsData(data);
    } catch (err) {
      if (reqId !== notificationsSeqRef.current) return;
      if (!handleGuildAuthError(err)) {
        setNotificationsError(
          err instanceof Error ? err.message : 'Could not load notifications.',
        );
      }
    } finally {
      if (reqId === notificationsSeqRef.current) {
        setLoadingNotifications(false);
      }
    }
  };

  const loadMembersDirectory = async (
    guildId: string,
    options?: { after?: string | null; append?: boolean },
  ) => {
    const reqId = ++membersSeqRef.current;
    if (options?.append) {
      setLoadingMoreMembers(true);
    } else {
      setLoadingMembers(true);
    }
    setMembersError(null);
    try {
      const data = await adapter.getGuildMembers(guildId, {
        limit: 25,
        after: options?.after ?? null,
      });
      if (reqId !== membersSeqRef.current || data.guild.id !== guildId) return;
      if (options?.append) {
        setMembersData((prev) =>
          prev && prev.guild.id === guildId
            ? {
                ...data,
                members: [
                  ...prev.members,
                  ...data.members.filter(
                    (m) => !prev.members.some((existing) => existing.userId === m.userId),
                  ),
                ],
              }
            : data,
        );
      } else {
        setMembersData(data);
      }
    } catch (err) {
      if (reqId !== membersSeqRef.current) return;
      if (!handleGuildAuthError(err)) {
        setMembersError(
          err instanceof Error ? err.message : 'Could not load server members.',
        );
      }
    } finally {
      if (reqId === membersSeqRef.current) {
        setLoadingMembers(false);
        setLoadingMoreMembers(false);
      }
    }
  };

  const loadAppearanceWorkspace = async (guildId: string) => {
    const reqId = ++appearanceSeqRef.current;
    setLoadingAppearance(true);
    setAppearanceError(null);
    try {
      const data = await adapter.getGuildAppearance(guildId);
      if (reqId !== appearanceSeqRef.current || data.guild.id !== guildId) return;
      setAppearanceData(data);
    } catch (err) {
      if (reqId !== appearanceSeqRef.current) return;
      if (!handleGuildAuthError(err)) {
        setAppearanceError(
          err instanceof Error ? err.message : 'Could not load server appearance.',
        );
      }
    } finally {
      if (reqId === appearanceSeqRef.current) {
        setLoadingAppearance(false);
      }
    }
  };

  const loadEmbedsWorkspace = async (guildId: string) => {
    const reqId = ++embedsSeqRef.current;
    setLoadingEmbeds(true);
    setEmbedsError(null);
    try {
      const data = await adapter.getEmbedsWorkspace(guildId);
      if (reqId !== embedsSeqRef.current || data.guild.id !== guildId) return;
      setEmbedsData(data);
    } catch (err) {
      if (reqId !== embedsSeqRef.current) return;
      if (!handleGuildAuthError(err)) {
        setEmbedsError(
          err instanceof Error ? err.message : 'Could not load Embed Studio.',
        );
      }
    } finally {
      if (reqId === embedsSeqRef.current) {
        setLoadingEmbeds(false);
      }
    }
  };

  const loadSocialWorkspace = async (guildId: string) => {
    const reqId = ++socialSeqRef.current;
    setLoadingSocial(true);
    setSocialError(null);
    try {
      const data = await adapter.getSocialWorkspace(guildId);
      if (reqId !== socialSeqRef.current || data.guild.id !== guildId) return;
      setSocialData(data);
    } catch (err) {
      if (reqId !== socialSeqRef.current) return;
      if (!handleGuildAuthError(err)) {
        setSocialError(
          err instanceof Error ? err.message : 'Could not load Social Alerts.',
        );
      }
    } finally {
      if (reqId === socialSeqRef.current) {
        setLoadingSocial(false);
      }
    }
  };

  const ensureTabDataLoaded = (
    guildId: string,
    tab: NavTab,
    query: RouteQueryState,
  ) => {
    if (tab === 'roles') {
      void loadGuildRoles(guildId);
    } else if (tab === 'activity' && query.source === 'discord') {
      void loadDiscordAudit(guildId);
    } else if (tab === 'notifications') {
      void loadNotificationsWorkspace(guildId);
      if (rolesData?.guild.id !== guildId) {
        void loadGuildRoles(guildId);
      }
    } else if (tab === 'members') {
      void loadMembersDirectory(guildId);
    } else if (tab === 'embeds') {
      void loadEmbedsWorkspace(guildId);
    } else if (tab === 'social') {
      void loadSocialWorkspace(guildId);
    } else if (tab === 'appearance') {
      void loadAppearanceWorkspace(guildId);
    }
  };

  const resetGuildScopedBuffers = () => {
    rolesRequestSeqRef.current += 1;
    discordAuditSeqRef.current += 1;
    notificationsSeqRef.current += 1;
    membersSeqRef.current += 1;
    appearanceSeqRef.current += 1;
    embedsSeqRef.current += 1;
    socialSeqRef.current += 1;
    setRolesData(null);
    setRolesError(null);
    setLoadingRoles(false);
    setDiscordAuditData(null);
    setDiscordAuditError(null);
    setLoadingDiscordAudit(false);
    setNotificationsData(null);
    setNotificationsError(null);
    setLoadingNotifications(false);
    setMembersData(null);
    setMembersError(null);
    setLoadingMembers(false);
    setLoadingMoreMembers(false);
    setAppearanceData(null);
    setAppearanceError(null);
    setLoadingAppearance(false);
    setEmbedsData(null);
    setEmbedsError(null);
    setLoadingEmbeds(false);
    setSocialData(null);
    setSocialError(null);
    setLoadingSocial(false);
    setSelectedAudit(null);
  };

  const loadGuildDetail = async (
    guildId: string,
    options?: { preserveScopedBuffers?: boolean },
  ) => {
    const reqId = ++detailRequestSeqRef.current;
    if (!options?.preserveScopedBuffers) {
      resetGuildScopedBuffers();
      setLoadingDetail(true);
      setGuildDetail(null);
    }
    setViewError(null);
    setActionError(null);
    setRefreshFeedback(null);
    setActionFeedback(null);

    try {
      const detail = await adapter.getGuildDetail(guildId);
      if (reqId !== detailRequestSeqRef.current) return;
      if (detail.guild.id !== guildId) {
        throw new AdapterError(503, 'DISCORD_API_UNAVAILABLE', 'Discord could not verify the requested server.');
      }
      setGuildDetail(detail);
      setGuilds((prev) => mergeGuildSummary(prev, detail.guild));
      const current = routeStateRef.current;
      if (current.guildId === guildId && (hasServerAdministrator(detail.botAccess) || isRecoveryTab(current.tab)) &&
        (!options?.preserveScopedBuffers || (guildDetail?.guild.id === guildId && !hasServerAdministrator(guildDetail.botAccess)))) {
        ensureTabDataLoaded(guildId, current.tab, current.query);
      }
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

  const returnToServerHome = (updateUrl = true) => {
    setPendingStudioLeave(null);
    setRoleAuditTarget(null);
    detailRequestSeqRef.current += 1;
    resetGuildScopedBuffers();
    routeStateRef.current = {
      guildId: null, tab: 'overview', issueId: null, auditId: null,
      memberId: null, templateId: null, ruleId: null, query: {},
    };
    setSelectedGuildId(null);
    setGuildDetail(null);
    setLoadingDetail(false);
    setActiveTab('overview');
    setRouteQuery({});
    setSelectedIssueId(null);
    setDeepLinkedAuditId(null);
    setSelectedMemberId(null);
    setSelectedTemplateId(null);
    setSelectedRuleId(null);
    setNotFoundRoute(false);
    setRouteKind('root');
    setViewError(null);
    setActionError(null);
    setRefreshFeedback(null);
    setActionFeedback(null);
    setInstallReturnNotice(null);
    if (updateUrl) writeBrowserUrl('/app', false);
  };

  const handleHomeLink = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.altKey || event.defaultPrevented || loadingSession || loadingGuilds) return;
    event.preventDefault();
    requestStudioNavigation({kind:'home'},event.currentTarget);
  };

  const loadManagedGuilds = async (explicitId?: string) => {
    const wanted = explicitId ?? recoveredServer.current;
    if (!wanted) return adapter.listGuilds();
    try {
      return await adapter.listGuilds(wanted);
    } catch (error) {
      // A stale remembered lookup must not hide otherwise reachable servers.
      if (explicitId || !(error instanceof AdapterError) || error.code !== 'DISCORD_SERVER_LOOKUP_UNAVAILABLE') throw error;
      return adapter.listGuilds();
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
      const list = await loadManagedGuilds(options?.lookupServerId);
      if (reqId !== guildsRequestSeqRef.current) return;
      setGuilds(list);
      if (options?.lookupServerId) {
        if (!list.some((guild) => guild.id === options.lookupServerId)) {
          setServerLookupError(
            'Discord could not verify that you manage this server or that Intendant is installed there. Double-check the server ID and your Discord account.',
          );
          return;
        }
        recoveredServer.current = options.lookupServerId;
        if (session?.user?.id) {
          try {
            sessionStorage.setItem(
              'intendant:server:' + session.user.id,
              options.lookupServerId,
            );
          } catch {
            // Ignore storage errors
          }
        }
      }

      const current = routeStateRef.current;
      const preferred = options?.preferredGuildId ?? current.guildId;
      const nextId = list.some((guild) => guild.id === preferred) ? preferred : null;

      if (options?.lookupServerId && nextId) {
        navigateToRoute({ guildId: nextId, tab: 'setup' });
        await loadGuildDetail(nextId);
        return;
      }

      if (!options?.fromInviteReturn) {
        // Refresh never chooses a server on the account home.
        if (current.guildId && nextId) await loadGuildDetail(nextId);
        else if (current.guildId) returnToServerHome();
        return;
      }

      if (!nextId) {
        setRefreshFeedback(null);
        setInstallReturnNotice(list.length
          ? 'Servers refreshed. If the new installation appears, open it from Your servers.'
          : 'Discord did not return any manageable servers for this account yet.');
        if (list.length) setInstallDialogOpen(false);
        return;
      }

      // An invite can target a server from the account home; verify it without opening its workspace.
      const detailReqId = detailRequestSeqRef.current;
      const detail = await adapter.getGuildDetail(nextId);
      if (reqId !== guildsRequestSeqRef.current || detailReqId !== detailRequestSeqRef.current || detail.guild.id !== nextId) return;
      const activeRoute = routeStateRef.current;
      setGuilds((prev) => mergeGuildSummary(prev, detail.guild));
      if (activeRoute.guildId === nextId) {
        setGuildDetail(detail);
        if (hasServerAdministrator(detail.botAccess) || isRecoveryTab(activeRoute.tab)) {
          ensureTabDataLoaded(nextId, activeRoute.tab, activeRoute.query);
        }
      }

      if (options?.fromInviteReturn) {
        if (
          detail.botAccess.installationStatus === 'installed' &&
          detail.botAccess.hasAdministratorGrant === false
        ) {
          setRefreshFeedback('Administrator required');
          setInstallReturnNotice(
            'Intendant is installed on ' +
              detail.guild.name +
              ', but Discord has not granted Administrator.',
          );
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
      if (
        options?.lookupServerId &&
        !(err instanceof AdapterError && err.status === 401)
      ) {
        setServerLookupError(
          err instanceof Error
            ? err.message
            : 'Could not check this server with Discord.',
        );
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

  const navigateToPath = async (rawPath: string, options?: { replace?: boolean; updateUrl?: boolean }) => {
    setPendingStudioLeave(null);
    const [pathnameOnly, queryPart] = rawPath.split('?');
    const parsed = parseDashboardUrl(pathnameOnly || '/', queryPart ? `?${queryPart}` : '');
    if (options?.updateUrl !== false) {
      writeBrowserUrl(rawPath, Boolean(options?.replace));
    }

    if (parsed.kind === 'public') {
      setNotFoundRoute(false);
      setRouteKind('public');
      setPublicSlug(parsed.publicSlug ?? '/');
      return;
    }

    if (parsed.kind === 'admin') {
      setNotFoundRoute(false);
      setRouteKind('admin');
      setAdminSection(parsed.adminSection ?? 'access');
      setAdminAccessTab(parsed.adminAccessTab ?? 'applications');
      setAdminPageId(parsed.adminPageId ?? null);
      return;
    }

    if (parsed.kind === 'not_found') {
      setRouteKind('not_found');
      setNotFoundRoute(true);
      return;
    }

    // Dashboard routes (/app or /app/servers/...)
    if (session?.authenticated && session.access && !session.access.allowed && !session.access.isMaster) {
      setRouteKind('public');
      setPublicSlug('/apply');
      writeBrowserUrl('/apply', true);
      return;
    }

    if (parsed.kind === 'root') {
      returnToServerHome(false);
      if (session?.authenticated && guilds.length === 0 && !loadingGuilds && !isFixture) {
        void refreshServersAndSelection();
      }
      return;
    }

    if (parsed.kind === 'server' && parsed.guildId) {
      const targetGuildId = parsed.guildId;
      const guildChanged = targetGuildId !== selectedGuildId;
      navigateToRoute({ ...parsed, guildId: targetGuildId }, { updateUrl: false });
      if (session?.authenticated && guilds.length === 0 && !loadingGuilds && !isFixture) {
        void refreshServersAndSelection({ preferredGuildId: targetGuildId });
      } else if (guildChanged || guildDetail?.guild.id !== targetGuildId) {
        void loadGuildDetail(targetGuildId);
      } else if (hasServerAdministrator(guildDetail.botAccess) || isRecoveryTab(parsed.tab)) {
        ensureTabDataLoaded(targetGuildId, parsed.tab, parsed.query);
      }
    }
  };

  const onWindowReturnRef = useRef<() => void>(() => {});
  useEffect(() => {
    onWindowReturnRef.current = () => {
      if (session?.authenticated && session.access && !session.access.allowed && !session.access.isMaster && !isFixture) {
        void refreshSessionOnly();
      }
      const pending = pendingInviteRef.current;
      const roleSetupGuildId = pendingRoleSetupGuildRef.current;
      pendingRoleSetupGuildRef.current = null;
      if (
        !pending &&
        roleSetupGuildId &&
        roleSetupGuildId === selectedGuildId &&
        session?.authenticated &&
        !isFixture
      ) {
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

  // Browser Back / Forward support
  const popstateHandlerRef = useRef<() => void>(() => {});
  useEffect(() => {
    popstateHandlerRef.current = () => {
      void navigateToPath(`${window.location.pathname}${window.location.search}`, { updateUrl: false });
    };
  });

  useEffect(() => {
    const onPopState = () => popstateHandlerRef.current();
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Initial boot depends on the data source, not on route helper identities.
  const bootDashboard = useEffectEvent(async (
    bootRoute: ReturnType<typeof parseDashboardUrl>,
    isCurrent: () => boolean,
  ) => {
    try {
      const nextSession = await adapter.getSession();
      if (!isCurrent()) return;
      setSession(nextSession);
      if (typeof nextSession.access?.pendingCount === 'number') {
        setPendingReviewCount(nextSession.access.pendingCount);
      }

      if (bootRoute.kind === 'public') {
        setRouteKind('public');
        setPublicSlug(bootRoute.publicSlug ?? '/');
        setGuilds([]);
        setSelectedGuildId(null);
        setGuildDetail(null);
        resetGuildScopedBuffers();
        setLoadingSession(false);
        return;
      }

      if (bootRoute.kind === 'admin') {
        setRouteKind('admin');
        setAdminSection(bootRoute.adminSection ?? 'access');
        setAdminAccessTab(bootRoute.adminAccessTab ?? 'applications');
        setAdminPageId(bootRoute.adminPageId ?? null);
        setLoadingSession(false);
        return;
      }

      if (!nextSession.authenticated) {
        setGuilds([]);
        setSelectedGuildId(null);
        setGuildDetail(null);
        resetGuildScopedBuffers();
        setLoadingSession(false);
        return;
      }

      if (nextSession.access && !nextSession.access.allowed && !nextSession.access.isMaster) {
        setGuilds([]);
        setSelectedGuildId(null);
        setGuildDetail(null);
        resetGuildScopedBuffers();
        setRouteKind('public');
        setPublicSlug('/apply');
        writeBrowserUrl('/apply', true);
        setLoadingSession(false);
        return;
      }

      setLoadingGuilds(true);
      recoveredServer.current = isFixture
        ? undefined
        : getRecoveredServer(nextSession.user?.id);
      const list = await loadManagedGuilds();
      if (!isCurrent()) return;
      setGuilds(list);
      setLoadingGuilds(false);
      setLoadingSession(false);

      if (bootRoute.kind === 'not_found') {
        setRouteKind('not_found');
        setNotFoundRoute(true);
        return;
      }

      if (bootRoute.kind === 'root' || !bootRoute.guildId) {
        returnToServerHome(false);
        if (window.location.pathname !== '/app') writeBrowserUrl('/app', true);
        return;
      }

      const nextId = bootRoute.guildId;
      setRouteKind('server');
      setSelectedGuildId(nextId);
      setLoadingDetail(true);
      const detail = await adapter.getGuildDetail(nextId);
      if (!isCurrent()) return;
      if (detail.guild.id !== nextId) {
        throw new AdapterError(503, 'DISCORD_API_UNAVAILABLE', 'Discord could not verify the requested server.');
      }
      setGuildDetail(detail);
      setGuilds((prev) => mergeGuildSummary(prev, detail.guild));
      setLoadingDetail(false);

      if (bootRoute.kind === 'server' && (hasServerAdministrator(detail.botAccess) || isRecoveryTab(bootRoute.tab))) {
        ensureTabDataLoaded(nextId, bootRoute.tab, bootRoute.query);
      }
    } catch (err) {
      if (!isCurrent()) return;
      setGuildDetail(null);
      resetGuildScopedBuffers();
      setLoadingSession(false);
      setLoadingGuilds(false);
      setLoadingDetail(false);
      if (err instanceof AdapterError && err.code === 'SITE_ACCESS_REQUIRED') {
        setRouteKind('public');
        setPublicSlug('/apply');
        writeBrowserUrl('/apply', true);
        return;
      }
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
  });

  useEffect(() => {
    let cancelled = false;
    const reqId = ++detailRequestSeqRef.current;
    rolesRequestSeqRef.current += 1;
    const bootRoute = parseDashboardUrl(window.location.pathname, window.location.search);
    void bootDashboard(bootRoute, () => !cancelled && reqId === detailRequestSeqRef.current);
    return () => { cancelled = true; };
  }, [adapter, isFixture]);

  // Track active audit dialog record (either clicked directly or deep-linked in URL)
  const resolvedSelectedAudit =
    selectedAudit ??
    (deepLinkedAuditId && guildDetail?.guild.id === selectedGuildId
      ? (guildDetail.auditEvents.find((evt) => evt.id === deepLinkedAuditId) ?? null)
      : null);

  const handleSelectGuild = (guildId: string, tab: NavTab = selectedGuildId ? activeTab : 'overview') => {
    setInstallReturnNotice(null);
    // Switching servers always clears guild-specific filters and detail selections
    navigateToRoute({
      guildId,
      tab,
      issueId: null,
      auditId: null,
      memberId: null,
      templateId: null,
      ruleId: null,
      query: {},
    });
    void loadGuildDetail(guildId);
  };

  const handleSelectTab = (tab: NavTab, studio?: RouteQueryState['studio'], schedule?: string, queryOverride?: RouteQueryState) => {
    if (!selectedGuildId) return;
    const lastQuery = tab === activeTab ? routeQuery : {};
    const studioJump = tab === 'embeds' && studio !== undefined;
    const nextQuery = queryOverride ?? (studioJump ? { ...lastQuery, studio, schedule: studio === 'scheduled' ? schedule : undefined } : lastQuery);
    navigateToRoute({
      guildId: selectedGuildId,
      tab,
      issueId: null,
      auditId: null,
      memberId: null,
      templateId: studioJump && activeTab === 'embeds' ? selectedTemplateId : null,
      ruleId: null,
      query: nextQuery,
    });
    if (
      !loadingSession &&
      !loadingGuilds &&
      !loadingDetail &&
      !viewError
    ) {
      if (tab === 'roles' && rolesData?.guild.id !== selectedGuildId) {
        void loadGuildRoles(selectedGuildId);
      } else if (tab === 'notifications' && notificationsData?.guild.id !== selectedGuildId) {
        void loadNotificationsWorkspace(selectedGuildId);
        if (rolesData?.guild.id !== selectedGuildId) {
          void loadGuildRoles(selectedGuildId);
        }
      } else if (tab === 'members' && membersData?.guild.id !== selectedGuildId) {
        void loadMembersDirectory(selectedGuildId);
      } else if (tab === 'embeds' && embedsData?.guild.id !== selectedGuildId) {
        void loadEmbedsWorkspace(selectedGuildId);
      } else if (tab === 'social' && socialData?.guild.id !== selectedGuildId) {
        void loadSocialWorkspace(selectedGuildId);
      } else if (tab === 'appearance') {
        if (appearanceData?.guild.id !== selectedGuildId) {
          void loadAppearanceWorkspace(selectedGuildId);
        }
        if (embedsData?.guild.id !== selectedGuildId) {
          void loadEmbedsWorkspace(selectedGuildId);
        }
      }
    }
  };

  type StudioLeaveIntent = NonNullable<typeof pendingStudioLeave>['intent'];
  const studioLeaveIntent = pendingStudioLeave?.intent;
  const studioLeaveDestination = studioLeaveIntent?.kind==='home' ? 'Your servers'
    : studioLeaveIntent?.kind==='tab' ? SECTION_LABELS[studioLeaveIntent.tab]
    : studioLeaveIntent?.kind==='guild' ? guilds.find(guild=>guild.id===studioLeaveIntent.guildId)?.name : null;
  const currentDraftGuild = activeTab === 'embeds' ? studioDraftScope?.guildId
    : activeTab === 'campaign-briefs' ? campaignDraftGuild
    : activeTab === 'launch-desk' ? launchDraftGuild : null;
  const canConfirmStudioLeave = Boolean(session?.authenticated && !viewError && selectedGuildId &&
    pendingStudioLeave?.tab===activeTab && pendingStudioLeave.guildId===selectedGuildId && pendingStudioLeave.userId===session.user?.id &&
    currentDraftGuild === selectedGuildId);

  function applyStudioNavigation(intent: StudioLeaveIntent) {
    if (intent.kind==='home') returnToServerHome();
    else if (intent.kind==='guild') handleSelectGuild(intent.guildId);
    else handleSelectTab(intent.tab, intent.studio, intent.schedule, intent.query);
  }

  function requestStudioNavigation(intent: StudioLeaveIntent, trigger?: HTMLElement) {
    const leavesEditor = intent.kind==='home' || (intent.kind==='tab' ? intent.tab!==activeTab : intent.guildId!==selectedGuildId);

    if (!leavesEditor || (activeTab!=='embeds' && activeTab!=='campaign-briefs' && activeTab!=='launch-desk') ||
        !session?.authenticated || !session.user || viewError || !selectedGuildId || currentDraftGuild!==selectedGuildId) {
      applyStudioNavigation(intent);
      return;
    }
    const focused=document.activeElement;
    studioLeaveTrigger.current=trigger ?? (focused instanceof HTMLElement && focused.closest('[data-sidebar]') ? focused : null);
    studioLeaveConfirmed.current=false;
    setPendingStudioLeave({guildId:selectedGuildId,userId:session.user.id,tab:activeTab,intent});
  }

  function confirmStudioNavigation() {
    const pending=pendingStudioLeave;
    const intent=pending?.intent;
    if (!canConfirmStudioLeave || !pending || routeStateRef.current.guildId!==pending.guildId || routeStateRef.current.tab!==pending.tab ||
        (intent?.kind==='guild' && !guilds.some(guild=>guild.id===intent.guildId))) {
      setPendingStudioLeave(null);
      return;
    }
    studioLeaveConfirmed.current=true;
    applyStudioNavigation(pending.intent);
  }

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
      setGuilds((prev) => mergeGuildSummary(prev, updated.guild));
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
      if (notificationsData?.guild.id === targetGuildId) {
        void loadNotificationsWorkspace(targetGuildId);
      }
    } catch (err) {
      if (reqId !== detailRequestSeqRef.current) return;
      setRefreshFeedback(null);
      if (!handleGuildAuthError(err)) {
        setActionError(
          err instanceof Error ? err.message : 'Could not run check right now.',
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
      const updated = await adapter.setDiagnosticsEnabled(targetGuildId, nextEnabled);
      if (reqId !== detailRequestSeqRef.current || updated.guild.id !== targetGuildId) {
        return;
      }
      setGuildDetail(updated);
      setGuilds((prev) => mergeGuildSummary(prev, updated.guild));
      setActionFeedback(nextEnabled ? 'Saved (enabled)' : 'Saved (disabled)');
      toast.success(nextEnabled ? 'Diagnostics enabled' : 'Diagnostics disabled');
    } catch (err) {
      if (reqId !== detailRequestSeqRef.current) return;
      setActionFeedback(null);
      if (!handleGuildAuthError(err)) {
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

  const handleIssueTransition = async (
    issueId: string,
    mode: 'acknowledge' | 'reopen',
  ) => {
    if (!selectedGuildId) return;
    const targetGuildId = selectedGuildId;
    setMutatingIssueId(issueId);
    setActionError(null);
    try {
      const result =
        mode === 'acknowledge'
          ? await adapter.acknowledgeIssue(targetGuildId, issueId)
          : await adapter.reopenIssue(targetGuildId, issueId);
      if (targetGuildId !== selectedGuildId) return;
      setGuildDetail((prev) =>
        prev && prev.guild.id === targetGuildId
          ? {
              ...prev,
              issues: result.issues,
              auditEvents: result.auditEvents,
            }
          : prev,
      );
      toast.success(
        mode === 'acknowledge' ? 'Issue acknowledged' : 'Issue reopened',
      );
    } catch (err) {
      if (!handleGuildAuthError(err)) {
        setActionError(
          err instanceof Error ? err.message : 'Could not update issue status.',
        );
      }
    } finally {
      setMutatingIssueId(null);
    }
  };

  const handleMarkNotificationRead = async (notificationId: string) => {
    if (!selectedGuildId) return;
    const targetGuildId = selectedGuildId;
    try {
      const result = await adapter.markNotificationRead(targetGuildId, notificationId);
      if (targetGuildId !== selectedGuildId) return;
      const nowIso = new Date().toISOString();
      setNotificationsData((prev) =>
        prev && prev.guild.id === targetGuildId
          ? {
              ...prev,
              unreadCount: result.unreadCount,
              inbox: prev.inbox.map((item) =>
                notificationId === 'all' || item.id === notificationId
                  ? { ...item, readAt: item.readAt ?? nowIso }
                  : item,
              ),
            }
          : prev,
      );
      setGuildDetail((prev) =>
        prev && prev.guild.id === targetGuildId
          ? { ...prev, unreadNotificationCount: result.unreadCount }
          : prev,
      );
    } catch (err) {
      if (!handleGuildAuthError(err)) {
        setActionError(
          err instanceof Error ? err.message : 'Could not mark notification read.',
        );
      }
    }
  };

  const handleUpdateNotificationPreferences = async (
    patch: Partial<NotificationPreferences>,
  ) => {
    if (!selectedGuildId) return;
    const targetGuildId = selectedGuildId;
    setSavingNotificationPrefs(true);
    setActionError(null);
    try {
      const res = await adapter.updateNotificationPreferences(targetGuildId, patch);
      if (targetGuildId !== selectedGuildId) return;
      setNotificationsData((prev) =>
        prev && prev.guild.id === targetGuildId
          ? { ...prev, preferences: res.preferences }
          : prev,
      );
      toast.success('Notification preferences saved');
      void loadNotificationsWorkspace(targetGuildId);
    } catch (err) {
      if (!handleGuildAuthError(err)) {
        setActionError(
          err instanceof Error ? err.message : 'Could not save preferences.',
        );
      }
    } finally {
      setSavingNotificationPrefs(false);
    }
  };

  const handleSendStaffNotification = async (
    category: 'test' | 'digest',
    payload?: {
      channelId?: string;
      reconcileAction?: 'mark_confirmed' | 'retry_after_reconcile';
      reconcileDeliveryId?: string;
    },
  ) => {
    if (!selectedGuildId) return;
    const targetGuildId = selectedGuildId;
    setSendingNotificationCat(category);
    setActionError(null);
    try {
      const res = await adapter.sendStaffNotification(
        targetGuildId,
        category,
        payload,
      );
      if (targetGuildId !== selectedGuildId) return;
      setNotificationsData((prev) =>
        prev && prev.guild.id === targetGuildId
          ? { ...prev, deliveries: res.deliveries }
          : prev,
      );
      if (res.ok) {
        toast.success(
          payload?.reconcileAction
            ? 'Delivery reconciliation updated'
            : category === 'test'
              ? 'Test notification sent'
              : 'Digest sent to staff channel',
        );
      } else {
        toast.error(res.error ?? 'Discord delivery could not be completed');
      }
    } catch (err) {
      if (!handleGuildAuthError(err)) {
        const msg =
          err instanceof Error ? err.message : 'Could not send notification.';
        setActionError(msg);
        toast.error(msg);
      }
    } finally {
      setSendingNotificationCat(null);
    }
  };

  const handleSaveAppearance = async (
    patch: Partial<GuildAppearanceSettings> & {
      botNickname?: string | null;
      botProfile?: {
        nick?: string | null;
        bio?: string | null;
        avatarDataUri?: string | null;
        bannerDataUri?: string | null;
        avatarAssetId?: string | null;
        bannerAssetId?: string | null;
      };
    },
  ) => {
    if (!selectedGuildId) return;
    const targetGuildId = selectedGuildId;
    setSavingAppearance(true);
    setActionError(null);
    try {
      const updated = await adapter.updateGuildAppearance(targetGuildId, patch);
      if (targetGuildId !== selectedGuildId) return;
      setAppearanceData(updated);
      toast.success(
        patch.botProfile !== undefined
          ? 'Bot profile updated in Discord'
          : patch.botNickname !== undefined
            ? 'Bot nickname updated in Discord'
            : 'Workspace appearance saved',
      );
      void loadGuildDetail(targetGuildId, { preserveScopedBuffers: true });
    } catch (err) {
      if (!handleGuildAuthError(err)) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not update appearance settings.';
        setActionError(msg);
        toast.error(msg);
      }
    } finally {
      setSavingAppearance(false);
    }
  };

  const handleSaveSenderProfile = async (input: {
    id?: string;
    name: string;
    avatarUrl?: string | null;
    defaultWebhookId?: string | null;
  }) => {
    if (!selectedGuildId) return false;
    const targetGuildId = selectedGuildId;
    setSavingAppearance(true);
    setActionError(null);
    try {
      const res = await adapter.saveSenderProfile(targetGuildId, input);
      if (targetGuildId !== routeStateRef.current.guildId) return false;
      setAppearanceData((prev) =>
        prev && prev.guild.id === targetGuildId
          ? { ...prev, senderProfiles: res.senderProfiles }
          : prev,
      );
      setEmbedsData((prev) =>
        prev && prev.guild.id === targetGuildId
          ? { ...prev, senderProfiles: res.senderProfiles }
          : prev,
      );
      toast.success('Webhook sender identity saved');
      return true;
    } catch (err) {
      if (!handleGuildAuthError(err)) {
        const msg =
          err instanceof Error ? err.message : 'Could not save sender identity.';
        setActionError(msg);
        toast.error(msg);
      }
      return false;
    } finally {
      setSavingAppearance(false);
    }
  };

  const handleDeleteSenderProfile = async (profileId: string) => {
    if (!selectedGuildId) return;
    const targetGuildId = selectedGuildId;
    setSavingAppearance(true);
    setActionError(null);
    try {
      const res = await adapter.deleteSenderProfile(targetGuildId, profileId);
      if (targetGuildId !== selectedGuildId) return;
      setAppearanceData((prev) =>
        prev && prev.guild.id === targetGuildId
          ? { ...prev, senderProfiles: res.senderProfiles }
          : prev,
      );
      setEmbedsData((prev) =>
        prev && prev.guild.id === targetGuildId
          ? { ...prev, senderProfiles: res.senderProfiles }
          : prev,
      );
      toast.success('Webhook sender identity removed');
    } catch (err) {
      if (!handleGuildAuthError(err)) {
        const msg =
          err instanceof Error ? err.message : 'Could not delete sender identity.';
        setActionError(msg);
        toast.error(msg);
      }
    } finally {
      setSavingAppearance(false);
    }
  };

  const handleResetAppearance = async () => {
    if (!selectedGuildId) return;
    const targetGuildId = selectedGuildId;
    setSavingAppearance(true);
    setActionError(null);
    try {
      const updated = await adapter.resetGuildAppearance(targetGuildId);
      if (targetGuildId !== selectedGuildId) return;
      setAppearanceData(updated);
      toast.success('Workspace appearance reset to defaults');
    } catch (err) {
      if (!handleGuildAuthError(err)) {
        setActionError(
          err instanceof Error
            ? err.message
            : 'Could not reset appearance settings.',
        );
      }
    } finally {
      setSavingAppearance(false);
    }
  };

  const handleSignOut = async (scope?: 'account') => {
    await adapter.signOut(scope);
    setPendingStudioLeave(null);
    guildsRequestSeqRef.current += 1;
    detailRequestSeqRef.current += 1;
    recoveredServer.current = undefined;
    pendingInviteRef.current = null;
    setServerLookupError(null);
    // Remove only this account's public-site recovery copies after sign-out.
    // Legacy unscoped copies are never loaded by the account-scoped editor.
    if (session?.user?.id) {
      try {
        const prefix = `intendant:site-page-draft:${isFixture ? 'fixture' : 'live'}:${session.user.id}:default:`;
        for (const key of Object.keys(window.localStorage)) if (key.startsWith(prefix)) window.localStorage.removeItem(key);
      } catch { /* Sign-out still succeeds when device storage is unavailable. */ }
    }
    setSession({
      authenticated: false,
      configured: session?.configured ?? true,
      user: null,
      csrfToken: null,
    });
    setPendingReviewCount(null);
    setGuilds([]);
    setSelectedGuildId(null);
    setGuildDetail(null);
    resetGuildScopedBuffers();
    setViewError(null);
    setActionError(null);
    setRefreshFeedback(null);
    setActionFeedback(null);
    setInstallReturnNotice(null);
    setAwaitingInviteReturn(false);
    setRouteKind('public');
    setPublicSlug('/');
    writeBrowserUrl('/', true);
  };

  const selectedGuildSummary =
    guilds.find((g) => g.id === selectedGuildId) ?? null;
  const scopedDetail = selectedGuildId && guildDetail?.guild.id === selectedGuildId ? guildDetail : null;
  const recoveryOnly = Boolean(selectedGuildId && (!scopedDetail || !hasServerAdministrator(scopedDetail.botAccess)));
  const refreshPermissionsOnFocus = useEffectEvent((guildId: string) => {
    void loadGuildDetail(guildId, { preserveScopedBuffers: true });
  });
  useEffect(() => {
    if (!selectedGuildId || isFixture) return;
    let checked = Date.now();
    const recheck = () => {
      if (document.visibilityState !== 'visible' || Date.now() - checked < 15_000) return;
      checked = Date.now();
      refreshPermissionsOnFocus(selectedGuildId);
    };
    let rejected = 0;
    const recheckDenied = (event: Event) => {
      if (!(event instanceof CustomEvent) || event.detail !== selectedGuildId || Date.now() - rejected < 5_000) return;
      checked = rejected = Date.now();
      refreshPermissionsOnFocus(selectedGuildId);
    };
    window.addEventListener('intendant:server-permissions', recheckDenied);
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('intendant:server-permissions', recheckDenied);
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [selectedGuildId, isFixture]);
  const currentIssueCount =
    !viewError && guildDetail?.guild.id === selectedGuildId
      ? guildDetail?.attention.length ?? 0
      : 0;
  const currentUnreadNotifCount =
    !viewError && notificationsData?.guild.id === selectedGuildId
      ? notificationsData.unreadCount
      : !viewError && guildDetail?.guild.id === selectedGuildId
        ? guildDetail?.unreadNotificationCount ?? 0
        : 0;

  // Bind deep link as safe OAuth returnTo when unauthenticated on a /app/servers/... route
  const currentRelativeUrl = `${window.location.pathname}${window.location.search}`;
  const sanitizedReturn = sanitizeAppReturnPath(currentRelativeUrl);
  const effectiveSignInUrl =
    sanitizedReturn !== '/'
      ? (adapter.buildSignInUrl(sanitizedReturn) ?? adapter.signInUrl)
      : adapter.signInUrl;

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
    if (loadingSession || loadingGuilds || loadingDetail || refreshingServers) {
      return <DashboardLoadingSkeleton label={selectedGuildId ? 'Loading server diagnostics' : 'Loading your servers'} />;
    }

    if (
      viewError &&
      (viewError.code === 'DISCORD_SESSION_REVOKED' ||
        viewError.code === 'UNAUTHENTICATED')
    ) {
      return (
        <LiveSignInScreen
          configured={session?.configured ?? true}
          signInUrl={effectiveSignInUrl}
          onOpenAddToDiscord={() => openAddToDiscord(null)}
        />
      );
    }

    if (notFoundRoute) {
      return (
        <NotFoundRouteState
          onBackToOverview={() => {
            if (selectedGuildId) {
              navigateToRoute({ guildId: selectedGuildId, tab: 'overview' });
              void loadGuildDetail(selectedGuildId);
            } else {
              returnToServerHome();
            }
          }}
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

    if (viewError) {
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

    if (!selectedGuildId) {
      return (
        <ServerHome
          guilds={guilds}
          isFixture={isFixture}
          accountId={session?.user?.id}
          refreshing={refreshingServers}
          lookupError={serverLookupError}
          onRefresh={() => void refreshServersAndSelection()}
          onSignOutEverywhere={() => handleSignOut('account')}
          onOpen={handleSelectGuild}
          onInstall={(guild) => openAddToDiscord(guild ? { id: guild.id, name: guild.name } : null)}
          onLookup={(serverId) =>
            void refreshServersAndSelection({
              lookupServerId: serverId,
              preferredGuildId: serverId,
            })
          }
        />
      );
    }

    if (recoveryOnly && !isRecoveryTab(activeTab) && !scopedDetail) {
      return <DashboardLoadingSkeleton label="Checking server access" />;
    }
    if (scopedDetail && recoveryOnly && !isRecoveryTab(activeTab)) {
      if (!scopedDetail.userAuthority.authorized) {
        return <AccessDeniedState serverLabel={scopedDetail.guild.name} message="You need permission to manage this server." />;
      }
      const missing = scopedDetail.botAccess.hasAdministratorGrant === false;
      const uninstalled = scopedDetail.botAccess.installationStatus === 'not_installed';
      return (
        <section className="mx-auto w-full max-w-3xl space-y-3 rounded-lg border bg-card p-4 sm:p-6" aria-labelledby="server-permissions-heading">
          <p className="text-sm font-medium text-muted-foreground">{scopedDetail.guild.name}</p>
          <h1 className="text-lg font-semibold" id="server-permissions-heading">
            {missing ? 'Administrator permission required' : uninstalled ? 'Intendant is not installed' : 'Bot permissions not verified'}
          </h1>
          <p className="text-sm text-muted-foreground">
            {missing ? administratorRequiredCopy : uninstalled ? 'Reconnect Intendant with Administrator from Setup.' :
              'Intendant could not verify its permissions with Discord. Recheck in Setup.'}
          </p>
          <p className="text-sm text-muted-foreground">Features are paused for this server. Your settings are unchanged.</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => requestStudioNavigation({ kind: 'tab', tab: 'setup' })}>Open Setup</Button>
            <Button variant="outline" onClick={() => requestStudioNavigation({ kind: 'tab', tab: 'issues' })}>View Issues</Button>
          </div>
        </section>
      );
    }

    if (activeTab === 'server-operations') {
      if (!guildDetail || guildDetail.guild.id !== selectedGuildId) return <DashboardLoadingSkeleton label="Checking server access" />;
      if (!guildDetail.userAuthority.authorized) return <AccessDeniedState serverLabel={guildDetail.guild.name} message="You need permission to manage this server." />;
      return <ServerOperationsView key={String(session?.user?.id) + ':' + selectedGuildId + ':' + String(isFixture)}
        guild={guildDetail.guild} guilds={guilds} inventory={rolesData?.guild.id === selectedGuildId ? rolesData : null}
        loading={loadingRoles} error={rolesError} fixture={isFixture} accountId={session?.user?.id} csrfToken={session?.csrfToken ?? null} adapter={adapter}
        view={routeQuery.ops ?? 'display'} onViewChange={ops => updateRouteQuery({ ops: ops === 'display' ? undefined : ops })}
        onRead={() => void loadGuildRoles(selectedGuildId)}
        onOpenWorkspace={(guildId, tab) => {
          if (guildId === selectedGuildId) requestStudioNavigation({ kind: 'tab', tab });
          else if (guilds.some(guild => guild.id === guildId)) handleSelectGuild(guildId, tab);
        }} />;
    }

    if (activeTab === 'channel-directory' || activeTab === 'launch-desk' || activeTab === 'publishing-calendar') {
      if (!guildDetail || guildDetail.guild.id !== selectedGuildId) {
        return <DashboardLoadingSkeleton label="Checking server access" />;
      }
      if (!guildDetail.userAuthority.authorized) {
        return <AccessDeniedState serverLabel={guildDetail.guild.name} message="You need permission to manage this server." />;
      }
      const scope = String(session?.user?.id) + ':' + selectedGuildId + ':' + String(isFixture);
      if (activeTab === 'channel-directory') {
        return <ChannelDirectoryView key={scope + ':' + (routeQuery.channelCheck ?? 'all')} initialPermission={routeQuery.channelCheck} guildId={selectedGuildId} guildName={guildDetail.guild.name} adapter={adapter} stickyCsrfToken={!isFixture && ['owner', 'administrator'].includes(guildDetail.userAuthority.reason) ? session?.csrfToken : undefined} />;
      }
      if (activeTab === 'launch-desk') {
        return <LaunchDeskView key={scope} guildId={selectedGuildId} accountId={session?.user?.id} isFixture={isFixture} onDirtyChange={reportLaunchDraft}
          onOpenWorkspace={(tab, query) => requestStudioNavigation({ kind: 'tab', tab, query })} />;
      }
      return <PublishingCalendarView key={scope}
        viewMode={routeQuery.calendar === 'conflicts' ? 'conflicts' : 'list'}
        onViewMode={mode => updateRouteQuery({ calendar: mode === 'conflicts' ? mode : undefined })}
        workspace={embedsData?.guild.id === selectedGuildId ? embedsData : null} loading={loadingEmbeds} error={embedsError}
        onLoad={() => void loadEmbedsWorkspace(selectedGuildId)}
        onOpenStudio={schedule => requestStudioNavigation({ kind: 'tab', tab: 'embeds', studio: 'scheduled', schedule })} />;
    }

    if (activeTab === 'campaign-briefs') {
      return <CampaignBriefsView key={`${session?.user?.id}:${selectedGuildId}`} guildId={selectedGuildId} accountId={session?.user?.id} isFixture={isFixture} onDirtyChange={reportCampaignDraft} />;
    }

    if (activeTab === 'creator-sources') {
      return <CreatorSourcesView onPrepare={tab => requestStudioNavigation({ kind: 'tab', tab })} filterView={routeQuery.sourceView ?? 'all'}
        onFilterView={view => updateRouteQuery({ sourceView: view === 'all' ? undefined : view })}
        key={String(session?.user?.id) + ':' + selectedGuildId} guildId={selectedGuildId} isFixture={isFixture} adapter={adapter} />;
    }
    if (activeTab === 'fan-subscriptions') {
      return <FanSubscriptionsView key={selectedGuildId} guildId={selectedGuildId} csrfToken={session?.csrfToken ?? null} fixture={isFixture} />;
    }
    if (activeTab === 'creator-teams') {
      return <CreatorTeamsView key={selectedGuildId} guildId={selectedGuildId} csrfToken={session?.csrfToken ?? null} fixture={isFixture} />;
    }
    if (activeTab === 'creator-hub') {
      return <CreatorHubView key={selectedGuildId} guildId={selectedGuildId} accountId={session?.user?.id} csrfToken={session?.csrfToken ?? null} isFixture={isFixture}
        onOpenBundles={() => requestStudioNavigation({ kind: 'tab', tab: 'content-bundles' })}
        onBrowseSources={() => requestStudioNavigation({ kind: 'tab', tab: 'creator-sources' })}
        transferDestinations={guilds.filter(guild => guild.id !== selectedGuildId && guild.installationStatus === 'installed')}
        onOpenTransferStudio={(guildId, seed) => {
          const accountId = session?.user?.id;
          if (!accountId || !guilds.some(guild => guild.id === guildId && guild.installationStatus === 'installed')) return;
          setCreatorStudioSeed({ guildId, accountId, isFixture, seed });
          handleSelectGuild(guildId, 'embeds');
        }}
        onOpenTransferDestination={guildId => {
          if (guilds.some(guild => guild.id === guildId && guild.installationStatus === 'installed')) {
            handleSelectGuild(guildId, 'creator-hub');
          }
        }} />;
    }

    if (activeTab === 'networks') {
      return <NetworkConsoleView key={selectedGuildId} guildId={selectedGuildId} accountId={session?.user?.id} csrfToken={session?.csrfToken ?? null} fixture={isFixture}
        managedGuilds={guilds} onOpenPeer={guildId => requestStudioNavigation({ kind: 'guild', guildId })} />;
    }

    if (activeTab === 'role-panels') {
      return (
        <RolePanelsView
          key={selectedGuildId}
          guildId={selectedGuildId}
          csrfToken={session?.csrfToken ?? null}
          fixture={isFixture}
          panelTab={routeQuery.panelTab ?? 'role-panels'}
          onPanelTabChange={(panelTab) => updateRouteQuery({ panelTab: panelTab === 'color-roles' ? 'color-roles' : undefined })}
        />
      );
    }

    if (activeTab === 'content-bundles') {
      return <ContentBundlesView key={`${session?.user?.id}:${selectedGuildId}`} guildId={selectedGuildId} accountId={session?.user?.id} csrfToken={session?.csrfToken ?? null} isFixture={isFixture}
        onOpenInStudio={draft => {
          const accountId = session?.user?.id;
          if (!accountId) return;
          setBundleStudioSeed({ guildId: selectedGuildId, accountId, isFixture, draft });
          requestStudioNavigation({ kind: 'tab', tab: 'embeds', studio: 'compose' });
        }} />;
    }
    if (activeTab === 'member-perks') {
      return <MemberPerksView key={selectedGuildId} guildId={selectedGuildId} csrfToken={session?.csrfToken ?? null} fixture={isFixture} />;
    }
    if (activeTab === 'multi-server-publish') {
      return <MultiServerPublishView key={selectedGuildId} guilds={guilds.filter((guild) => guild.installationStatus === 'installed')} isFixture={isFixture}
        planScope={session?.user?.id ? session.user.id + ':' + selectedGuildId : undefined}
        onLoadDestinations={(guildId) => adapter.getEmbedsWorkspace(guildId)}
        onPublish={(guildId, input) => adapter.publishEmbedToDiscord(guildId, input)} />;
    }
    if (activeTab === 'blueprints') {
      return <BlueprintsView key={selectedGuildId} guildId={selectedGuildId} guildName={selectedGuildSummary?.name ?? 'Server'} csrfToken={session?.csrfToken ?? null} isFixture={isFixture} />;
    }
    if (activeTab === 'brand-kits') {
      return <BrandKitsView key={selectedGuildId} guildId={selectedGuildId} csrfToken={session?.csrfToken ?? null} isFixture={isFixture} />;
    }

    if (activeTab === 'roles') {
      const activeRolesData =
        rolesData && rolesData.guild.id === selectedGuildId ? rolesData : null;
      const isRoleConfigurationPaused = loadingRoles || Boolean(rolesError) ||
        activeRolesData?.installationStatus !== 'installed' || activeRolesData.rateLimited;
      return (
        <>
          <RolesPermissionsView
            key={'role-inspector:' + String(session?.user?.id) + ':' + selectedGuildId}
            accountId={session?.user?.id}
            onRoleViewChange={({ filter, searchQuery }) => updateRouteQuery({ filter: filter === 'all' ? undefined : filter, q: searchQuery || undefined })}
            guildName={
              guildDetail?.guild.name ?? selectedGuildSummary?.name ?? 'Server'
            }
            rolesData={activeRolesData}
            loading={loadingRoles}
            isRefreshing={loadingRoles}
            error={rolesError}
            isFixture={isFixture}
            filter={routeQuery.filter ?? 'all'}
            searchQuery={routeQuery.q ?? ''}
            onFilterChange={(filter) =>
              updateRouteQuery({ filter: filter === 'all' ? undefined : filter })
            }
            onSearchChange={(q) => updateRouteQuery({ q: q || undefined })}
            onRefresh={() => {
              if (selectedGuildId) {
                void loadGuildRoles(selectedGuildId);
              }
            }}
            onNavigateSetup={() => handleSelectTab('setup')}
            onOpenRoleOrder={() => navigateToRoute({ guildId: selectedGuildId, tab: 'server-operations', query: { ops: 'order' } })}
            onReviewRoleAudit={(roleId) => {
              if (!selectedGuildId || !activeRolesData?.userAuthority.authorized ||
                activeRolesData.installationStatus !== 'installed' || isRoleConfigurationPaused ||
                !activeRolesData.roles.some((role) => role.id === roleId)) return;
              navigateToRoute({guildId:selectedGuildId, tab:'activity', query:{source:'discord'}});
              setRoleAuditTarget({guildId:selectedGuildId, roleId});
              void loadDiscordAudit(selectedGuildId);
            }}
          />
          {selectedGuildId && activeRolesData?.userAuthority.authorized && activeRolesData.userAuthority.reason === 'owner' && (
            <section key={'role-automation:' + selectedGuildId} aria-label="Role automation">
              {isRoleConfigurationPaused && (
                <Alert className="mt-4">
                  <AlertTitle>Role editing paused</AlertTitle>
                  <AlertDescription>Refresh Roles &amp; Permissions to verify current role access before editing settings. Saved settings have not changed.</AlertDescription>
                </Alert>
              )}
              <div inert={isRoleConfigurationPaused}>
                <AutoRolesCard guildId={selectedGuildId} roles={activeRolesData.roles}
                  csrfToken={session?.csrfToken ?? null} fixture={isFixture} />
              </div>
            </section>
          )}
        </>
      );
    }

    if (activeTab === 'notifications') {
      const activeWorkspace =
        notificationsData && notificationsData.guild.id === selectedGuildId
          ? notificationsData
          : null;
      const activeRoles =
        rolesData && rolesData.guild.id === selectedGuildId ? rolesData.roles : undefined;
      return (
        <NotificationsView
          key={selectedGuildId ?? 'none'}
          workspace={activeWorkspace}
          loading={loadingNotifications}
          error={notificationsError}
          roles={activeRoles}
          subTab={routeQuery.tab ?? 'inbox'}
          unreadOnly={Boolean(routeQuery.unread)}
          isFixture={isFixture}
          savingPrefs={savingNotificationPrefs}
          sendingCategory={sendingNotificationCat}
          actionError={actionError}
          onSubTabChange={(tab) =>
            updateRouteQuery({ tab: tab === 'inbox' ? undefined : tab })
          }
          onUnreadOnlyChange={(unread) =>
            updateRouteQuery({ unread: unread ? true : undefined })
          }
          onRefresh={() => {
            if (selectedGuildId) void loadNotificationsWorkspace(selectedGuildId);
          }}
          onMarkRead={(id) => void handleMarkNotificationRead(id)}
          onUpdatePreferences={handleUpdateNotificationPreferences}
          onSendNotification={handleSendStaffNotification}
          onOpenIssue={(issueId) => {
            if (selectedGuildId) {
              navigateToRoute({
                guildId: selectedGuildId,
                tab: 'issues',
                issueId,
              });
            }
          }}
          onOpenAudit={(auditId) => {
            if (!selectedGuildId) return;
            const match = guildDetail?.auditEvents.find((e) => e.id === auditId);
            if (match) setSelectedAudit(match);
            navigateToRoute({
              guildId: selectedGuildId,
              tab: 'activity',
              auditId,
            });
          }}
        />
      );
    }

    if (activeTab === 'members' && selectedGuildId) {
      const activeMembers =
        membersData && membersData.guild.id === selectedGuildId
          ? membersData
          : null;
      return (
        <MembersView
          key={String(session?.user?.id) + ':' + selectedGuildId}
          memberRoleCsrf={session?.csrfToken ?? null}
          onLoadRoleInventory={async () => {
            try { return await adapter.getGuildRoles(selectedGuildId); }
            catch (err) {
              if (routeStateRef.current.guildId === selectedGuildId && routeStateRef.current.tab === 'members') handleGuildAuthError(err);
              throw err;
            }
          }}
          guildId={selectedGuildId}
          guildName={
            guildDetail?.guild.name ?? selectedGuildSummary?.name ?? 'Server'
          }
          membersData={activeMembers}
          loading={loadingMembers}
          loadingMore={loadingMoreMembers}
          error={membersError}
          isFixture={isFixture}
          searchQuery={routeQuery.q ?? ''}
          typeFilter={routeQuery.type ?? 'all'}
          roleFilter={routeQuery.role ?? ''}
          page={routeQuery.page ?? 1}
          selectedMemberId={selectedMemberId}
          auditEvents={guildDetail?.guild.id === selectedGuildId ? guildDetail.auditEvents : []}
          onSearchChange={(q) => updateRouteQuery({ q: q || undefined, page: undefined })}
          onTypeFilterChange={(type) =>
            updateRouteQuery({ type: type === 'all' ? undefined : type, page: undefined })
          }
          onRoleFilterChange={(role) =>
            updateRouteQuery({ role: role || undefined, page: undefined })
          }
          onPageChange={(page) =>
            updateRouteQuery({ page: page > 1 ? page : undefined })
          }
          onSelectMember={(memberId) =>
            navigateToRoute({
              guildId: selectedGuildId,
              tab: 'members',
              memberId,
              query: routeQuery,
            })
          }
          onRefresh={() => void loadMembersDirectory(selectedGuildId)}
          onLoadMore={
            activeMembers?.nextAfter
              ? () =>
                  void loadMembersDirectory(selectedGuildId, {
                    after: activeMembers.nextAfter,
                    append: true,
                  })
              : undefined
          }
          onExplainChannelAccess={(memberId, channelId) =>
            adapter.getMemberChannelAccess(selectedGuildId, memberId, channelId)
          }
          onSelectAudit={(record) => setSelectedAudit(record)}
          onModerateMember={(memberId) =>
            navigateToRoute({
              guildId: selectedGuildId,
              tab: 'moderation',
              query: { target: memberId },
            })
          }
        />
      );
    }

    if (activeTab === 'moderation' && selectedGuildId) {
      return (
        <ModerationView
          key={selectedGuildId}
          guildId={selectedGuildId}
          client={moderationClient}
          initialActionFilter={routeQuery.action ?? 'all'}
          initialSearchQuery={routeQuery.q ?? ''}
          initialTargetUserId={routeQuery.target}
          onFiltersChange={(next) =>
            updateRouteQuery({
              action: next.action && next.action !== 'all' ? next.action : undefined,
              q: next.q || undefined,
              target: next.target,
            })
          }
        />
      );
    }

    if ((activeTab === 'stats' || activeTab === 'statistics-channels') && selectedGuildId) {
      if (guildDetail?.guild.id !== selectedGuildId || guildDetail.userAuthority.reason !== 'owner') {
        return <section className="p-6"><h1 className="text-2xl font-semibold">{SECTION_LABELS[activeTab]}</h1>
          <p className="mt-3">Only the server owner can manage community statistics.</p></section>;
      }
      return activeTab === 'stats' ? <CommunityStatsView guildId={selectedGuildId} client={statsClient} />
        : <StatisticsChannelsView guildId={selectedGuildId} client={statsClient} />;
    }

    if (activeTab === 'announcements' && selectedGuildId) {
      return <DashboardRouteBoundary key={selectedGuildId + ":Announcements"} label="Announcements">
        <AnnouncementsView key={selectedGuildId} guildId={selectedGuildId} adapter={adapter}
          owner={guildDetail?.guild.id === selectedGuildId && guildDetail.userAuthority.reason === 'owner'} />
      </DashboardRouteBoundary>;
    }

    if (activeTab === 'embeds' && selectedGuildId) {
      const activeEmbeds =
        embedsData && embedsData.guild.id === selectedGuildId ? embedsData : null;
      return <DashboardRouteBoundary key={selectedGuildId + ":EmbedStudioView"} label="Embed Studio">
        <EmbedStudioView
          key={selectedGuildId}
          accountId={session?.user?.id}
          bundleSeed={bundleStudioSeed?.guildId === selectedGuildId && bundleStudioSeed.accountId === session?.user?.id &&
            bundleStudioSeed.isFixture === isFixture ? bundleStudioSeed.draft : null}
          onClearBundleSeed={() => setBundleStudioSeed(null)}
          creatorHubSeed={creatorStudioSeed?.guildId === selectedGuildId && creatorStudioSeed.accountId === session?.user?.id &&
            creatorStudioSeed.isFixture === isFixture ? creatorStudioSeed.seed : null}
          onClearCreatorHubSeed={() => setCreatorStudioSeed(null)}
          onOpenManagedWorkspace={(tab, trigger) => requestStudioNavigation({ kind: 'tab', tab }, trigger)}
          workspace={activeEmbeds}
          section={routeQuery.studio ?? (selectedTemplateId ? 'templates' : 'compose')}
          focusedScheduleId={routeQuery.schedule}
          onClearScheduleFocus={() => updateRouteQuery({ schedule: undefined })}
          onSectionChange={(studio) => updateRouteQuery({ studio, schedule: undefined })}
          onUnsavedDraftsChange={reportStudioDrafts}
          loading={loadingEmbeds}
          error={embedsError}
          selectedTemplateId={selectedTemplateId}
          searchQuery={routeQuery.q ?? ''}
          showArchived={Boolean(routeQuery.archived)}
          previewWidth={routeQuery.preview ?? 'desktop'}
          isFixture={isFixture}
          botHasAdministrator={
            guildDetail?.guild.id === selectedGuildId
              ? guildDetail.botAccess.hasAdministratorGrant
              : null
          }
          actionError={actionError}
          mutating={mutatingEmbeds}
          onSelectTemplate={(templateId) =>
            navigateToRoute({
              guildId: selectedGuildId,
              tab: 'embeds',
              templateId,
              query: routeQuery,
            })
          }
          onSearchChange={(q) => updateRouteQuery({ q: q || undefined })}
          onShowArchivedChange={(archived) =>
            updateRouteQuery({ archived: archived ? true : undefined })
          }
          onPreviewWidthChange={(preview) =>
            updateRouteQuery({ preview: preview === 'mobile' ? 'mobile' : undefined })
          }
          onRefresh={() => void loadEmbedsWorkspace(selectedGuildId)}
          onCreateTemplate={async (input) => {
            setMutatingEmbeds(true);
            setActionError(null);
            try {
              const res = await adapter.createEmbedTemplate(selectedGuildId, input);
              setEmbedsData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, templates: res.templates }
                  : prev,
              );
              toast.success(`Template "${res.template.name}" created`);
              return res.template;
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                const msg = err instanceof Error ? err.message : 'Could not create template.';
                setActionError(msg);
                toast.error(msg);
              }
              return null;
            } finally {
              setMutatingEmbeds(false);
            }
          }}
          onUpdateTemplate={async (templateId, patch) => {
            setMutatingEmbeds(true);
            setActionError(null);
            try {
              const res = await adapter.updateEmbedTemplate(selectedGuildId, templateId, patch);
              setEmbedsData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, templates: res.templates }
                  : prev,
              );
              toast.success('Template draft saved');
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                const msg = err instanceof Error ? err.message : 'Could not save template.';
                setActionError(msg);
                toast.error(msg);
              }
            } finally {
              setMutatingEmbeds(false);
            }
          }}
          onPublishRevision={async (templateId, input) => {
            setMutatingEmbeds(true);
            setActionError(null);
            try {
              const res = await adapter.publishTemplateRevision(selectedGuildId, templateId, input);
              setEmbedsData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, templates: res.templates }
                  : prev,
              );
              toast.success(`Published revision v${res.revision.version}`);
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                const msg = err instanceof Error ? err.message : 'Could not publish revision.';
                setActionError(msg);
                toast.error(msg);
              }
            } finally {
              setMutatingEmbeds(false);
            }
          }}
          onDuplicateTemplate={async (templateId) => {
            setMutatingEmbeds(true);
            setActionError(null);
            try {
              const res = await adapter.duplicateEmbedTemplate(selectedGuildId, templateId);
              setEmbedsData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, templates: res.templates }
                  : prev,
              );
              toast.success(`Duplicated as "${res.template.name}"`);
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                const msg = err instanceof Error ? err.message : 'Could not duplicate template.';
                setActionError(msg);
                toast.error(msg);
              }
            } finally {
              setMutatingEmbeds(false);
            }
          }}
          onExportTemplate={async (templateId) => {
            try {
              return await adapter.exportEmbedTemplate(selectedGuildId, templateId);
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                toast.error(err instanceof Error ? err.message : 'Could not export template.');
              }
              return null;
            }
          }}
          onPublishToDiscord={async (input) => {
            setMutatingEmbeds(true);
            setActionError(null);
            try {
              const res = await adapter.publishEmbedToDiscord(selectedGuildId, input);
              setEmbedsData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, publications: res.publications }
                  : prev,
              );
              if (res.ok) {
                toast.success(
                  res.deduplicated
                    ? 'Skipped duplicate send'
                    : input.isTest
                      ? 'Test message sent to Discord'
                      : 'Published message to Discord',
                );
                if (!input.draft) void loadGuildDetail(selectedGuildId, { preserveScopedBuffers: true });
              } else if (res.error) {
                toast.error(res.error);
              }
              return { ok: res.ok, error: res.error, code: res.code, publicationStatus: res.publication?.status };
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                const msg = err instanceof Error ? err.message : 'Publish failed.';
                toast.error(msg);
                return { ok: false, error: msg, code: err instanceof AdapterError ? err.code : undefined };
              }
              return { ok: false };
            } finally {
              setMutatingEmbeds(false);
            }
          }}
          onEditPublication={async (publicationId, revisionId) => {
            setMutatingEmbeds(true);
            setActionError(null);
            try {
              const res = await adapter.editEmbedPublication(selectedGuildId, publicationId, {
                revisionId,
              });
              setEmbedsData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, publications: res.publications }
                  : prev,
              );
              if (res.ok) {
                toast.success('Discord message updated in place');
              } else if (res.error) {
                toast.error(res.error);
              }
              return { ok: res.ok, error: res.error };
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                const msg = err instanceof Error ? err.message : 'Could not edit message.';
                setActionError(msg);
                toast.error(msg);
                return { ok: false, error: msg };
              }
              return { ok: false };
            } finally {
              setMutatingEmbeds(false);
            }
          }}
          onDeletePublication={async (publicationId) => {
            setMutatingEmbeds(true);
            setActionError(null);
            try {
              const res = await adapter.deleteEmbedPublication(selectedGuildId, publicationId);
              setEmbedsData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, publications: res.publications }
                  : prev,
              );
              toast.success('Published Discord message deleted');
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                toast.error(err instanceof Error ? err.message : 'Could not delete message.');
              }
            } finally {
              setMutatingEmbeds(false);
            }
          }}
          onReconcilePublication={async (publicationId) => {
            setMutatingEmbeds(true);
            try {
              const res = await adapter.reconcileEmbedPublication(selectedGuildId, publicationId);
              setEmbedsData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, publications: res.publications }
                  : prev,
              );
              toast.success('Delivery status reconciled');
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                toast.error(err instanceof Error ? err.message : 'Could not reconcile delivery.');
              }
            } finally {
              setMutatingEmbeds(false);
            }
          }}
          onSchedulePublication={async (input) => {
            setMutatingEmbeds(true);
            try {
              const res = await adapter.scheduleEmbedPublication(selectedGuildId, input);
              if (!res.ok) return { ok: false };
              setEmbedsData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, scheduledJobs: res.scheduledJobs }
                  : prev,
              );
              toast.success('Scheduled send created');
              return { ok: true };
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                const error = err instanceof Error ? err.message : 'Could not create schedule.';
                toast.error(error);
                return { ok: false, error };
              }
              return { ok: false };
            } finally {
              setMutatingEmbeds(false);
            }
          }}
          onToggleScheduledJob={async (jobId, nextStatus) => {
            setMutatingEmbeds(true);
            try {
              const res = await adapter.updateScheduledPublication(selectedGuildId, jobId, nextStatus);
              setEmbedsData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, scheduledJobs: res.scheduledJobs }
                  : prev,
              );
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                toast.error(err instanceof Error ? err.message : 'Could not update schedule.');
              }
            } finally {
              setMutatingEmbeds(false);
            }
          }}
          onDeleteScheduledJob={async (jobId) => {
            setMutatingEmbeds(true);
            try {
              const res = await adapter.deleteScheduledPublication(selectedGuildId, jobId);
              setEmbedsData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, scheduledJobs: res.scheduledJobs }
                  : prev,
              );
              toast.success('Scheduled job deleted');
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                toast.error(err instanceof Error ? err.message : 'Could not delete schedule.');
              }
            } finally {
              setMutatingEmbeds(false);
            }
          }}
          onCreateManagedWebhook={async (input) => {
            setMutatingEmbeds(true);
            try {
              const res = await adapter.createManagedWebhook(selectedGuildId, input);
              setEmbedsData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, webhooks: res.webhooks }
                  : prev,
              );
              toast.success(`Managed webhook "${res.webhook.name}" created`);
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                toast.error(err instanceof Error ? err.message : 'Could not create webhook.');
              }
            } finally {
              setMutatingEmbeds(false);
            }
          }}
          onVerifyExistingWebhook={async (input) => {
            setMutatingEmbeds(true);
            try {
              const res = await adapter.verifyExistingWebhook(selectedGuildId, input);
              setEmbedsData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, webhooks: res.webhooks }
                  : prev,
              );
              toast.success(`Verified webhook "${res.webhook.name}"`);
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                toast.error(err instanceof Error ? err.message : 'Webhook verification failed.');
              }
            } finally {
              setMutatingEmbeds(false);
            }
          }}
          onUploadMedia={async (input) => {
            setMutatingEmbeds(true);
            try {
              const res = await adapter.uploadGuildMedia(selectedGuildId, input);
              setEmbedsData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, mediaAssets: res.mediaAssets }
                  : prev,
              );
              toast.success(`Media asset "${res.asset.name}" added`);
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                toast.error(err instanceof Error ? err.message : 'Could not add media.');
              }
            } finally {
              setMutatingEmbeds(false);
            }
          }}
          onDeleteMedia={async (assetId) => {
            setMutatingEmbeds(true);
            try {
              const res = await adapter.deleteGuildMedia(selectedGuildId, assetId);
              setEmbedsData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, mediaAssets: res.mediaAssets }
                  : prev,
              );
              toast.success('Media asset removed');
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                toast.error(err instanceof Error ? err.message : 'Could not remove media.');
              }
            } finally {
              setMutatingEmbeds(false);
            }
          }}
        />
      </DashboardRouteBoundary>;
    }

    if (activeTab === 'social' && selectedGuildId) {
      const activeSocial =
        socialData && socialData.guild.id === selectedGuildId ? socialData : null;
      return <DashboardRouteBoundary key={selectedGuildId + ":SocialAlertsView"} label="Social Alerts">
        <SocialAlertsView
          key={selectedGuildId}
          onBrowseSources={() => requestStudioNavigation({ kind: 'tab', tab: 'creator-sources' })}
          networkSocialAdapter={adapter}
          workspace={activeSocial}
          loading={loadingSocial}
          error={socialError}
          actionError={actionError}
          providerFilter={routeQuery.provider}
          selectedRuleId={selectedRuleId}
          isFixture={isFixture}
          mutating={mutatingSocial}
          onProviderFilterChange={(provider) => updateRouteQuery({ provider })}
          onSelectRule={(ruleId) =>
            navigateToRoute({
              guildId: selectedGuildId,
              tab: 'social',
              ruleId,
              query: routeQuery,
            })
          }
          onRefresh={() => void loadSocialWorkspace(selectedGuildId)}
          onCreateManagedSender={async (channelId) => {
            const existing = socialData?.webhooks.find((item) => item.status === 'active' &&
              item.managedByIntendant && item.channelId === channelId && item.name === 'YouTube Alerts');
            if (existing) return existing;
            const res = await adapter.createManagedWebhook(selectedGuildId, { channelId, name: 'YouTube Alerts' });
            setSocialData((prev) => prev && prev.guild.id === selectedGuildId ? { ...prev, webhooks: res.webhooks } : prev);
            setEmbedsData((prev) => prev && prev.guild.id === selectedGuildId ? { ...prev, webhooks: res.webhooks } : prev);
            return res.webhook;
          }}
          onCreateRule={async (input) => {
            setMutatingSocial(true);
            setActionError(null);
            try {
              const res = await adapter.createSocialRule(selectedGuildId, input);
              setSocialData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, rules: res.rules }
                  : prev,
              );
              toast.success(`Created alert "${res.rule.name}"`);
              return res.rule;
            } catch (err) {
              if (!handleGuildAuthError(err) && !(err instanceof AdapterError && ['INVALID_SOCIAL_SOURCE', 'SOCIAL_LOOKUP_UNAVAILABLE'].includes(err.code))) {
                const msg = err instanceof Error ? err.message : 'Could not create alert.';
                setActionError(msg);
                toast.error(msg);
              }
              throw err;
            } finally {
              setMutatingSocial(false);
            }
          }}
          onUpdateRule={async (ruleId, patch) => {
            setMutatingSocial(true);
            setActionError(null);
            try {
              const res = await adapter.updateSocialRule(selectedGuildId, ruleId, patch);
              setSocialData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, rules: res.rules }
                  : prev,
              );
              toast.success(
                patch.message
                  ? 'Alert message saved'
                  : patch.enabled !== undefined
                    ? patch.enabled
                      ? 'Alert resumed'
                      : 'Alert paused'
                    : 'Alert updated',
              );
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                const msg = err instanceof Error ? err.message : 'Could not update alert.';
                setActionError(msg);
                toast.error(msg);
              }
              if (patch.message || patch.channelId || patch.allowRoleMentions || patch.youtubeSenderName !== undefined) throw err;
            } finally {
              setMutatingSocial(false);
            }
          }}
          onDeleteRule={async (ruleId) => {
            setMutatingSocial(true);
            try {
              const res = await adapter.deleteSocialRule(selectedGuildId, ruleId);
              setSocialData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, rules: res.rules }
                  : prev,
              );
              toast.success('Alert deleted');
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                toast.error(err instanceof Error ? err.message : 'Could not delete alert.');
              }
            } finally {
              setMutatingSocial(false);
            }
          }}
          onLoadUploads={async (ruleId) => {
            if (!adapter.getYouTubeUploads) throw new Error('Recent uploads are unavailable.');
            return adapter.getYouTubeUploads(selectedGuildId, ruleId);
          }}
          onLoadDeliveries={adapter.getSocialDeliveries ? (page, provider, includeRemoved) =>
            adapter.getSocialDeliveries!(selectedGuildId, page, provider, includeRemoved) : undefined}
          onLoadDeliveryMessage={adapter.getSocialDeliveryMessage ? (id) =>
            adapter.getSocialDeliveryMessage!(selectedGuildId, id) : undefined}
          onRefreshDeliveryMessage={adapter.refreshSocialDeliveryMessage ? (id) =>
            adapter.refreshSocialDeliveryMessage!(selectedGuildId, id) : undefined}
          onSaveDeliveryMessage={adapter.updateSocialDeliveryMessage ? (id, message) =>
            adapter.updateSocialDeliveryMessage!(selectedGuildId, id, message) : undefined}
          onRemoveDeliveryMessages={adapter.removeSocialDeliveryMessages ? (ids) =>
            adapter.removeSocialDeliveryMessages!(selectedGuildId, ids) : undefined}
          onRemoveDeliveryMessage={adapter.deleteSocialDeliveryMessage ? async (deliveryId) => {
            const res = await adapter.deleteSocialDeliveryMessage!(selectedGuildId, deliveryId);
            if (!res.ok) throw new Error('Could not remove the Discord message.');
            setSocialData((prev) => prev && prev.guild.id === selectedGuildId ? { ...prev, deliveries: res.deliveries } : prev);
          } : undefined}
          onSendUpload={async (ruleId, input) => {
            if (!adapter.sendYouTubeUpload) throw new Error('Upload delivery is unavailable.');
            const res = await adapter.sendYouTubeUpload(selectedGuildId, ruleId, input);
            setSocialData((prev) => prev && prev.guild.id === selectedGuildId
              ? { ...prev, rules: res.rules, deliveries: res.deliveries } : prev);
            return res;
          }}
          onTestRule={async (ruleId) => {
            setMutatingSocial(true);
            try {
              const res = await adapter.testSocialRule(selectedGuildId, ruleId);
              setSocialData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, rules: res.rules, deliveries: res.deliveries }
                  : prev,
              );
              toast.success('Test social alert sent');
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                toast.error(err instanceof Error ? err.message : 'Test send failed.');
              }
            } finally {
              setMutatingSocial(false);
            }
          }}
          onCheckRuleNow={async (ruleId) => {
            setMutatingSocial(true);
            try {
              const res = await adapter.checkSocialRuleNow(selectedGuildId, ruleId);
              setSocialData((prev) =>
                prev && prev.guild.id === selectedGuildId
                  ? { ...prev, rules: res.rules, deliveries: res.deliveries }
                  : prev,
              );
              toast.success(res.message);
              return { ok: res.ok, message: res.message };
            } catch (err) {
              if (!handleGuildAuthError(err)) {
                toast.error(err instanceof Error ? err.message : 'Manual check failed.');
              }
              return null;
            } finally {
              setMutatingSocial(false);
            }
          }}
        />
      </DashboardRouteBoundary>;
    }

    if (activeTab === 'appearance' && selectedGuildId) {
      const activeAppearance =
        appearanceData && appearanceData.guild.id === selectedGuildId
          ? appearanceData
          : null;
      return (
        <AppearanceView
          key={selectedGuildId}
          appearance={activeAppearance}
          loading={loadingAppearance}
          saving={savingAppearance}
          error={appearanceError}
          actionError={actionError}
          isFixture={isFixture}
          previewMode={routeQuery.preview ?? 'desktop'}
          onPreviewModeChange={(preview) =>
            updateRouteQuery({ preview: preview === 'mobile' ? 'mobile' : undefined })
          }
          onRefresh={() => void loadAppearanceWorkspace(selectedGuildId)}
          onSave={handleSaveAppearance}
          onSaveSenderProfile={handleSaveSenderProfile}
          onDeleteSenderProfile={handleDeleteSenderProfile}
          onReset={handleResetAppearance}
        />
      );
    }

    if (loadingDetail || !guildDetail || guildDetail.guild.id !== selectedGuildId) {
      return <DashboardLoadingSkeleton />;
    }

    if (
      activeTab === 'activity' &&
      deepLinkedAuditId &&
      !guildDetail.auditEvents.some((evt) => evt.id === deepLinkedAuditId)
    ) {
      return (
        <NotFoundRouteState
          title="Audit record not found"
          description={`Audit record ${deepLinkedAuditId} does not exist for ${guildDetail.guild.name}.`}
          onBackToOverview={() =>
            navigateToRoute({ guildId: guildDetail.guild.id, tab: 'activity' })
          }
        />
      );
    }

    if (activeTab === 'operator-review') {
      if (!guildDetail.userAuthority.authorized) return <AccessDeniedState serverLabel={guildDetail.guild.name} message="The Review Queue is available only to people who can manage this server." />;
      const accountId = session?.user?.id;
      return <OperatorReviewView key={String(accountId) + ':' + guildDetail.guild.id + ':' + String(isFixture)}
        guildId={guildDetail.guild.id} accountId={accountId} isFixture={isFixture} issues={guildDetail.issues}
        onOpen={item => {
          if (item.issueId) navigateToRoute({ guildId: guildDetail.guild.id, tab: 'issues', issueId: item.issueId });
          else requestStudioNavigation({ kind: 'tab', tab: item.destination });
        }}
        onOpenDiagnostics={() => requestStudioNavigation({ kind: 'tab', tab: 'issues' })}
        onOpenCampaigns={() => requestStudioNavigation({ kind: 'tab', tab: 'campaign-briefs' })} />;
    }

    if (activeTab === 'overview') {
      return (
        <Suspense fallback={<DashboardLoadingSkeleton />}>
          <OverviewView
            key={guildDetail.guild.id}
            detail={guildDetail}
            isFixture={isFixture}
            isRefreshing={refreshing}
            actionError={actionError}
            onRefreshDiagnostics={() => void handleRefreshDiagnostics()}
            onNavigate={(tab, query) => requestStudioNavigation({ kind: 'tab', tab, studio: query?.studio, query })}
            onOpenIssue={(issueId) =>
              navigateToRoute({
                guildId: guildDetail.guild.id,
                tab: 'issues',
                issueId,
              })
            }
            onSelectAudit={setSelectedAudit}
            onInviteBot={() =>
              openAddToDiscord({
                id: guildDetail.guild.id,
                name: guildDetail.guild.name,
              })
            }
          />
        </Suspense>
      );
    }

    if (activeTab === 'setup') {
      return (
        <Suspense fallback={<DashboardLoadingSkeleton />}>
          <SetupView
            key={guildDetail.guild.id}
            detail={guildDetail}
            isFixture={isFixture}
            accountId={session?.user?.id}
            isRefreshing={refreshing}
            isToggling={toggling}
            actionError={actionError}
            refreshFeedback={refreshFeedback}
            actionFeedback={actionFeedback}
            onRefreshDiagnostics={() => void handleRefreshDiagnostics()}
            onToggleDiagnostics={(next) => void handleToggleDiagnostics(next)}
            onInviteOpened={(mode, guildId) => handleInviteOpened(mode, guildId)}
            onRoleSetupOpened={() => {
              pendingRoleSetupGuildRef.current = guildDetail.guild.id;
            }}
          />
        </Suspense>
      );
    }

    if (activeTab === 'issues') {
      return (
        <DashboardRouteBoundary key={selectedGuildId + ":Diagnostics"} label="Diagnostics">
          <IssuesView
            detail={guildDetail}
            accountId={session?.user?.id}
            isFixture={isFixture}
            isRefreshing={refreshing}
            actionError={actionError}
            searchQuery={routeQuery.q ?? ''}
            statusFilter={routeQuery.status ?? 'all'}
            severityFilter={routeQuery.severity ?? 'all'}
            selectedIssueId={selectedIssueId}
            mutatingIssueId={mutatingIssueId}
            onSearchChange={(q) => updateRouteQuery({ q: q || undefined })}
            onStatusFilterChange={(status) =>
              updateRouteQuery({ status: status === 'all' ? undefined : status })
            }
            onSeverityFilterChange={(severity) =>
              updateRouteQuery({
                severity: severity === 'all' ? undefined : severity,
              })
            }
            onSelectIssue={(issueId) =>
              navigateToRoute({
                guildId: guildDetail.guild.id,
                tab: 'issues',
                issueId,
                query: routeQuery,
              })
            }
            onAcknowledgeIssue={(issueId) =>
              void handleIssueTransition(issueId, 'acknowledge')
            }
            onReopenIssue={(issueId) =>
              void handleIssueTransition(issueId, 'reopen')
            }
            onSelectAudit={(record) => setSelectedAudit(record)}
            onRefresh={() => void handleRefreshDiagnostics()}
            onOpenSetup={() => handleSelectTab('setup')}
            onOpenActivity={() => handleSelectTab('activity')}
          />
        </DashboardRouteBoundary>
      );
    }

    return (
      <ActivityView
        key={guildDetail.guild.id}
        detail={guildDetail}
        isFixture={isFixture}
        source={routeQuery.source ?? 'intendant'}
        outcomeFilter={routeQuery.outcome ?? 'all'}
        searchQuery={routeQuery.q ?? ''}
        initialRoleAuditTarget={roleAuditTarget?.guildId === guildDetail.guild.id ? roleAuditTarget.roleId : undefined}
        page={routeQuery.page ?? 1}
        discordAudit={
          discordAuditData?.guildId === guildDetail.guild.id
            ? discordAuditData
            : null
        }
        renderNativeAuditAccessory={isFixture ? renderNativeAuditAccessory : undefined}
        loadingDiscordAudit={loadingDiscordAudit}
        discordAuditError={discordAuditError}
        onSourceChange={(source) => {
          updateRouteQuery({
            source: source === 'intendant' ? undefined : source,
            page: undefined,
          });
          if (
            source === 'discord' &&
            discordAuditData?.guildId !== guildDetail.guild.id
          ) {
            void loadDiscordAudit(guildDetail.guild.id);
          }
        }}
        onOutcomeFilterChange={(outcome) =>
          updateRouteQuery({
            outcome: outcome === 'all' ? undefined : outcome,
            page: undefined,
          })
        }
        onSearchChange={(q) =>
          updateRouteQuery({ q: q || undefined, page: undefined })
        }
        onPageChange={(page) =>
          updateRouteQuery({ page: page > 1 ? page : undefined })
        }
        onRefreshDiscordAudit={() => void loadDiscordAudit(guildDetail.guild.id)}
        onSelectAudit={(record) => {
          setSelectedAudit(record);
          navigateToRoute({
            guildId: guildDetail.guild.id,
            tab: 'activity',
            auditId: record.id,
            query: routeQuery,
          });
        }}
      />
    );
  };

  if (routeKind === 'public') {
    return (
      <TooltipProvider>
        <Suspense fallback={<div className="min-h-svh bg-background p-6"><DashboardLoadingSkeleton label="Loading public website" /></div>}>
          <PublicSiteShell
            adapter={adapter}
            slug={publicSlug}
            session={session}
            pendingReviewCount={pendingReviewCount}
            theme={theme}
            isFixture={isFixture}
            onNavigate={(path, options) => void navigateToPath(path, options)}
            onRefreshSession={refreshSessionOnly}
            onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            onSignOut={() => void handleSignOut()}
            fixtureBanner={fixtureBanner}
            fixtureToolbar={fixtureToolbar}
          />
        </Suspense>
        <Toaster theme={theme} />
      </TooltipProvider>
    );
  }

  if (routeKind === 'admin') {
    if (!loadingSession && session && !session.authenticated) {
      return (
        <TooltipProvider>
          <div className="min-h-svh bg-background text-foreground flex flex-col">
            {fixtureBanner}
            <header className="border-b border-border bg-background">
              <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
                <a href="/" onClick={(e) => { e.preventDefault(); void navigateToPath('/'); }} className="select-none text-lg font-semibold text-foreground">
                  Intendant
                </a>
                {themeToggleButton}
              </div>
            </header>
            <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 sm:px-6">
              <LiveSignInScreen
                configured={session.configured}
                signInUrl={effectiveSignInUrl}
                onOpenAddToDiscord={() => openAddToDiscord(null)}
              />
            </main>
            {installDialog}
            <Toaster theme={theme} />
          </div>
        </TooltipProvider>
      );
    }

    return (
      <TooltipProvider>
        <Suspense fallback={<div className="min-h-svh bg-background p-6"><DashboardLoadingSkeleton label="Loading site administration" /></div>}>
          <SiteAdminView
            adapter={adapter}
            session={session}
            section={adminSection}
            accessTab={adminAccessTab}
            pageId={adminPageId}
            pendingReviewCount={pendingReviewCount}
            theme={theme}
            isFixture={isFixture}
            onNavigate={(path) => void navigateToPath(path)}
            onRefreshSession={refreshSessionOnly}
            onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            onSignOut={() => void handleSignOut()}
            fixtureBanner={fixtureBanner}
            fixtureToolbar={fixtureToolbar}
          />
        </Suspense>
        <Toaster theme={theme} />
      </TooltipProvider>
    );
  }

  // Unauthenticated live sign-in shell (no empty sidebar chrome)
  if (!loadingSession && session && !session.authenticated) {
    return (
      <TooltipProvider>
        <div className="min-h-svh bg-background text-foreground flex flex-col">
          {fixtureBanner}
          <header className="border-b border-border bg-background">
            <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
              <a href="/app" aria-label="Intendant home" className="select-none text-lg font-semibold text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/30">
                Intendant
              </a>
              {themeToggleButton}
            </div>
          </header>
          <main
            id="main-content"
            tabIndex={-1}
            className="mx-auto w-full max-w-5xl flex-1 px-4 sm:px-6"
          >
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
              signInUrl={effectiveSignInUrl}
              onOpenAddToDiscord={() => openAddToDiscord(null)}
            />
          </main>
          {installDialog}
          <Toaster theme={theme} />
        </div>
      </TooltipProvider>
    );
  }

  const activeAppearanceSettings =
    appearanceData?.guild.id === selectedGuildId ? appearanceData.settings : null;

  return (
    <TooltipProvider>
      <div className="flex min-h-svh flex-col bg-background text-foreground">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
        >
          Skip to main content
        </a>

        <SidebarProvider className="min-h-0 flex-1">
          <AppSidebar
            guilds={guilds}
            accountId={guildDetail?.guild.id === selectedGuildId && guildDetail.userAuthority.authorized ? session?.user?.id : undefined}
            selectedGuildId={selectedGuildId}
            recoveryOnly={recoveryOnly}
            activeTab={activeTab}
            isFixture={isFixture}
            isRefreshingServers={refreshingServers}
            issueCount={currentIssueCount}
            unreadNotificationCount={currentUnreadNotifCount}
            onSelectGuild={guildId=>requestStudioNavigation({kind:'guild',guildId})}
            onHomeLink={handleHomeLink}
            onSelectTab={tab=>requestStudioNavigation({kind:'tab',tab})}
            onRefreshServers={() => void refreshServersAndSelection()}
            onOpenAddToDiscord={() => openAddToDiscord(null)}
            onInviteGuild={(guild) =>
              openAddToDiscord({ id: guild.id, name: guild.name })
            }
          />

          <SidebarInset className="min-w-0 peer-data-[state=collapsed]:[&_[data-header-wordmark]]:inline-flex">
            {fixtureBanner}
            <header className="sticky top-0 z-20 flex h-13 shrink-0 items-center justify-between gap-2 border-b border-border bg-background/95 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/85 sm:px-4">
              <div className="flex min-w-0 select-none items-center gap-2">
                <SidebarTrigger className="-ml-1 shrink-0" />
                <a
                  href="/app"
                  data-header-wordmark
                  aria-label="Intendant home"
                  onClick={handleHomeLink}
                  className={
                    selectedGuildSummary
                      ? 'sr-only shrink-0 select-none text-sm font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/30 sm:not-sr-only md:hidden'
                      : 'shrink-0 select-none text-sm font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/30 md:hidden'
                  }
                >
                  Intendant
                </a>
                <Separator
                  orientation="vertical"
                  className={selectedGuildSummary ? 'mr-1 hidden h-4 shrink-0 sm:block' : 'mr-1 h-4 shrink-0'}
                />
                {selectedGuildSummary ? (
                  <div className="flex min-w-0 items-center gap-2">
                    <GuildAvatar
                      name={selectedGuildSummary.name}
                      guildId={selectedGuildSummary.id}
                      iconHash={selectedGuildSummary.iconHash}
                      size="sm"
                      frame={activeAppearanceSettings?.avatarFrame ?? 'rounded'}
                      className="md:hidden"
                    />
                    <span className="truncate text-sm font-medium text-foreground">
                      {selectedGuildSummary.name}
                    </span>
                    <span
                      className="hidden sm:inline text-muted-foreground"
                      aria-hidden="true"
                    >
                      /
                    </span>
                    <span className="hidden sm:inline text-sm text-muted-foreground whitespace-nowrap">
                      {SECTION_LABELS[activeTab]}
                    </span>
                  </div>
                ) : (
                  <span className="text-sm font-medium text-muted-foreground">
                    {selectedGuildId ? SECTION_LABELS[activeTab] : 'Your servers'}
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {!recoveryOnly && <WorkspaceFinder labels={SECTION_LABELS} guilds={guilds} guildId={selectedGuildId} activeTab={activeTab}
                  accountId={session?.user?.id} fixture={isFixture}
                  onSelectTab={(tab, trigger) => requestStudioNavigation({ kind: 'tab', tab }, trigger)}
                  onSelectTask={(tab, query, trigger) => requestStudioNavigation({ kind: 'tab', tab, studio: query.studio, query }, trigger)}
                  onSelectGuild={(guildId, trigger) => requestStudioNavigation({ kind: 'guild', guildId }, trigger)} />}
                {!recoveryOnly && selectedGuildId && guildDetail?.guild.id === selectedGuildId && guildDetail.userAuthority.authorized &&
                  <RelatedWorkspaces guildId={selectedGuildId} tab={activeTab} labels={SECTION_LABELS}
                    onNavigate={(tab, trigger, query) => requestStudioNavigation({ kind: 'tab', tab, query }, trigger)} />}
                {selectedGuildSummary && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="relative"
                        aria-label={
                          currentIssueCount
                            ? `Server diagnostics (${currentIssueCount})`
                            : 'Server diagnostics'
                        }
                        onClick={event => requestStudioNavigation({kind:'tab',tab:'issues'},event.currentTarget)}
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
                    <TooltipContent>Server diagnostics</TooltipContent>
                  </Tooltip>
                )}
                {themeToggleButton}

                {session?.authenticated && session.user ? (
                  <DiscordAccountMenu
                    user={session.user}
                    access={session.access}
                    pendingReviewCount={pendingReviewCount}
                    theme={theme}
                    isFixture={isFixture}
                    onMenuOpen={() => {
                      if (session.access?.isMaster) {
                        void refreshSessionOnly({ includePendingCount: true });
                      }
                    }}
                    onNavigate={(path) => void navigateToPath(path)}
                    onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
                    onSignOut={() => void handleSignOut()}
                  />
                ) : null}
              </div>
            </header>

            {fixtureToolbar}
            {isFixture && renderFixtureWorkspaceTools && !viewError && !loadingDetail &&
              selectedGuildId && guildDetail?.guild.id === selectedGuildId &&
              guildDetail.userAuthority.authorized && (
                <div className="mx-auto flex w-full min-w-0 max-w-5xl justify-end px-4 pt-3 sm:px-6">
                  {renderFixtureWorkspaceTools({ guildId: guildDetail.guild.id, guildName: guildDetail.guild.name })}
                </div>
              )}

            <main
              id="main-content"
              tabIndex={-1}
              data-appearance-preset={activeAppearanceSettings?.presetId ?? 'neutral_graphite'}
              className={activeTab==='announcements'?'w-full min-w-0 flex-1 space-y-4':'mx-auto w-full min-w-0 max-w-5xl flex-1 px-4 py-6 sm:px-6 space-y-4'}
            >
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

        <AlertDialog open={canConfirmStudioLeave} onOpenChange={open=>{if(!open)setPendingStudioLeave(null);}}>
          <AlertDialogContent onCloseAutoFocus={event=>{
            event.preventDefault();
            const trigger=studioLeaveTrigger.current;
            if (!studioLeaveConfirmed.current && trigger?.isConnected) trigger.focus();
            if (studioLeaveConfirmed.current || !trigger || document.activeElement!==trigger) {
              document.getElementById('main-content')?.focus();
            }
            studioLeaveTrigger.current=null;
            studioLeaveConfirmed.current=false;
          }}>
            <AlertDialogHeader>
              <AlertDialogTitle>{activeTab==='launch-desk' ? 'Leave Launch Desk?' : activeTab==='campaign-briefs' ? 'Leave Campaign Briefs?' : 'Leave Embed Studio?'}</AlertDialogTitle>
              <AlertDialogDescription>
                {studioLeaveDestination ? `Going to ${studioLeaveDestination} discards ` : 'Leaving discards '}
                {activeTab==='launch-desk' ? 'unsaved changes to this launch. Your saved launches stay unchanged.'
                  : activeTab==='campaign-briefs' ? 'unsaved changes to this brief. Your saved briefs stay unchanged.'
                  : `${studioDraftScope?.count===1 ? 'one unsaved draft' : `changes in ${studioDraftScope?.count ?? 0} unsaved drafts`} from this Studio. Saved drafts and published revisions stay unchanged.`}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep editing</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={confirmStudioNavigation}>Leave and discard edits</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AuditDetailDialog
          record={resolvedSelectedAudit}
          guildName={
            guildDetail?.guild.name ??
            selectedGuildSummary?.name ??
            'Unknown server'
          }
          isFixture={isFixture}
          onOpenChange={(open) => {
            if (!open) {
              setSelectedAudit(null);
              if (deepLinkedAuditId && selectedGuildId) {
                navigateToRoute(
                  {
                    guildId: selectedGuildId,
                    tab: activeTab,
                    query: routeQuery,
                  },
                  { replace: true },
                );
              }
            }
          }}
        />

        <Toaster theme={theme} />
      </div>
    </TooltipProvider>
  );
}
