import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import {
  IconArrowLeft as ArrowLeft,
  IconBell as Bell,
  IconCheck as Check,
  IconFileCode as FileCode,
  IconGlobe as Globe,
  IconRefresh as RefreshCw,
  IconServer as ServerIcon,
  IconShieldCheck as ShieldCheck,
  IconUsers as Users,
} from '@tabler/icons-react';
import { toast } from 'sonner';
import {
  buildDefaultReviewCardTemplate,
  OWNER_LINK_PLATFORMS,
  type SiteOwnerLink,
  type SiteAccessApplicationRecord,
  type SiteAccessGrantRecord,
  type SiteAccessNotificationDeliveryRecord,
  type SiteAdminCutoverReadiness,
  type SiteAdminServerRow,
  type SiteOwnerPublicProfile,
  type SiteReviewCardTemplate,
} from '../../shared/site-access';
import type { SessionResponse } from '../../shared/types';
import { DiscordAccountMenu } from '@/components/DiscordAccount';
import { SiteEditorSelect } from '@/components/SiteEditorSelect';
import { OwnerProfileCard } from '@/components/OwnerProfileCard';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { IntendantAdapter } from '@/lib/data-adapter';
import { buildAdminPath, type AdminAccessTab, type AdminSection } from '@/lib/routing';

const SitePagesEditor = lazy(() =>
  import('@/components/SitePagesEditor').then((m) => ({ default: m.SitePagesEditor })),
);

export interface SiteAdminViewProps {
  adapter: IntendantAdapter;
  session: SessionResponse | null;
  section: AdminSection;
  accessTab: AdminAccessTab;
  pageId: string | null;
  pendingReviewCount?: number | null;
  theme: 'dark' | 'light';
  isFixture: boolean;
  onNavigate: (path: string) => void;
  onRefreshSession: (options?: { includePendingCount?: boolean }) => Promise<SessionResponse | null>;
  onToggleTheme: () => void;
  onSignOut: () => void;
  fixtureBanner?: React.ReactNode;
  fixtureToolbar?: React.ReactNode;
}

export function SiteAdminView({
  adapter,
  session,
  section,
  accessTab,
  pageId,
  pendingReviewCount,
  theme,
  isFixture,
  onNavigate,
  onRefreshSession,
  onToggleTheme,
  onSignOut,
  fixtureBanner,
  fixtureToolbar,
}: SiteAdminViewProps) {
  const [error, setError] = useState<string | null>(null);

  // Servers tab state
  const [serverRows, setServerRows] = useState<SiteAdminServerRow[]>([]);
  const [serverSearch, setServerSearch] = useState('');
  const [serverTotal, setServerTotal] = useState(0);
  const [serverPage, setServerPage] = useState(1);
  const [loadingServers, setLoadingServers] = useState(false);
  const [inspectedServer, setInspectedServer] = useState<{
    server: SiteAdminServerRow;
    summary: string;
    roleHierarchy: { highestBotRoleName: string | null; highestServerRoleName: string | null; rolesAboveBot: number } | null;
  } | null>(null);

  // Applications tab state
  const [appStatusFilter, setAppStatusFilter] = useState<string>('all');
  const [appSearch, setAppSearch] = useState('');
  const [applications, setApplications] = useState<SiteAccessApplicationRecord[]>([]);
  const [appCounts, setAppCounts] = useState<Record<string, number>>({});
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; revision: number } | null>(null);
  const [deletingApplication, setDeletingApplication] = useState(false);
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);
  const [reviewDraft, setReviewDraft] = useState<{ id: string; internalNote?: string; publicReason?: string; allowReapply?: boolean } | null>(null);
  const [deciding, setDeciding] = useState(false);

  // Users tab state
  const [users, setUsers] = useState<SiteAccessGrantRecord[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [allowlistId, setAllowlistId] = useState('');
  const [allowlistNote, setAllowlistNote] = useState('');
  const [savingUser, setSavingUser] = useState(false);

  // Notifications tab state
  const [recentDeliveries, setRecentDeliveries] = useState<SiteAccessNotificationDeliveryRecord[]>([]);
  const [notifGuildId, setNotifGuildId] = useState('');
  const [notifChannelId, setNotifChannelId] = useState('');
  const [notifChannels, setNotifChannels] = useState<
    Array<{ id: string; name: string; type: number; parentId: string | null; privacyStatus: 'private' | 'public_warning' }>
  >([]);
  const [privacyAck, setPrivacyAck] = useState(false);
  const [cardTemplate, setCardTemplate] = useState<SiteReviewCardTemplate>(buildDefaultReviewCardTemplate());
  const [savingNotifs, setSavingNotifs] = useState(false);

  // Cutover & Owner tab state
  const [readiness, setReadiness] = useState<SiteAdminCutoverReadiness | null>(null);
  const [ownerProfile, setOwnerProfile] = useState<SiteOwnerPublicProfile | null>(null);
  const [savingOwnerProfile, setSavingOwnerProfile] = useState(false);
  const saveOwnerProfile = async (syncFromSession = false) => {
    if (!ownerProfile || savingOwnerProfile) return;
    setSavingOwnerProfile(true);
    try {
      const result = await adapter.updateAdminOwnerProfile({ ...ownerProfile, ...(syncFromSession ? { syncFromSession: true } : {}) });
      setOwnerProfile(result.ownerProfile);
      toast.success(syncFromSession ? 'Discord profile synced.' : 'Public administrator card saved.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save the administrator card.');
    } finally {
      setSavingOwnerProfile(false);
    }
  };
  const updateOwnerLink = (index: number, patch: Partial<SiteOwnerLink>) =>
    setOwnerProfile(current => current ? { ...current, socialLinks: (current.socialLinks ?? []).map((link, i) => i === index ? { ...link, ...patch } : link) } : current);
  const [confirmCutoverTarget, setConfirmCutoverTarget] = useState<boolean | null>(null);
  const [savingCutover, setSavingCutover] = useState(false);

  const isMaster = Boolean(session?.authenticated && session.access?.isMaster);

  const loadServers = useCallback(async () => {
    setLoadingServers(true);
    setError(null);
    try {
      const res = await adapter.listAdminServers({ q: serverSearch.trim() || undefined, page: serverPage });
      setServerRows(res.servers);
      setServerTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load bot servers.');
    } finally {
      setLoadingServers(false);
    }
  }, [adapter, serverSearch, serverPage]);

  const loadApplications = useCallback(async () => {
    setError(null);
    try {
      const res = await adapter.listAdminApplications({
        status: appStatusFilter === 'all' ? undefined : appStatusFilter,
        q: appSearch.trim() || undefined,
      });
      setApplications(res.applications);
      setAppCounts(res.counts);

    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load access applications.');
    }
  }, [adapter, appStatusFilter, appSearch]);

  const loadUsers = useCallback(async () => {
    setError(null);
    try {
      const res = await adapter.listAdminUsers({ q: userSearch.trim() || undefined });
      setUsers(res.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load approved users.');
    }
  }, [adapter, userSearch]);

  const loadNotifications = useCallback(async () => {
    setError(null);
    try {
      const [notifRes, srvRes] = await Promise.all([
        adapter.getAdminNotifications(),
        adapter.listAdminServers({ page: 1 }),
      ]);
      setRecentDeliveries(notifRes.recentDeliveries);
      setNotifGuildId(notifRes.config.guildId ?? srvRes.servers[0]?.id ?? '');
      setNotifChannelId(notifRes.config.channelId ?? '');
      setPrivacyAck(notifRes.config.privacyAcknowledged);
      setCardTemplate(notifRes.config.template);
      if (srvRes.servers.length) setServerRows(srvRes.servers);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notification settings.');
    }
  }, [adapter]);

  const loadOverview = useCallback(async () => {
    setError(null);
    try {
      const res = await adapter.getAdminOverview();
      setReadiness(res.readiness);
      setOwnerProfile(res.ownerProfile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load cutover overview.');
    }
  }, [adapter]);

  useEffect(() => {
    if (!isMaster) return;
    const request = window.setTimeout(() => {
      if (section === 'servers') void loadServers();
      else if (section === 'access') {
        if (accessTab === 'applications') void loadApplications();
        else if (accessTab === 'users') void loadUsers();
        else if (accessTab === 'notifications') void loadNotifications();
        else if (accessTab === 'cutover') void loadOverview();
      }
    }, 0);
    return () => window.clearTimeout(request);
  }, [isMaster, section, accessTab, loadServers, loadApplications, loadUsers, loadNotifications, loadOverview]);

  useEffect(() => {
    if (section === 'access' && accessTab === 'notifications' && notifGuildId && isMaster) {
      void adapter
        .getAdminNotificationChannels(notifGuildId)
        .then((res) => setNotifChannels(res.channels))
        .catch(() => setNotifChannels([]));
    }
  }, [adapter, section, accessTab, notifGuildId, isMaster]);

  const selectedApp = applications.find((a) => a.id === selectedAppId) ?? applications[0] ?? null;

  const edit = reviewDraft?.id === selectedApp?.id ? reviewDraft : null;
  const internalNote = edit?.internalNote ?? selectedApp?.internalNote ?? '';
  const publicReason = edit?.publicReason ?? selectedApp?.publicReason ?? '';
  const allowReapply = edit?.allowReapply ?? selectedApp?.canReapply ?? false;
  const updateReviewDraft = (patch: { internalNote?: string; publicReason?: string; allowReapply?: boolean }) => {
    if (selectedApp) setReviewDraft((previous) => ({
      ...(previous?.id === selectedApp.id ? previous : { id: selectedApp.id }),
      ...patch,
    }));
  };

  if (!isMaster) {
    return (
      <div className="min-h-svh bg-background text-foreground">
        {fixtureBanner}
        {fixtureToolbar}
        <main className="mx-auto max-w-lg px-4 py-16">
          <div className="rounded-lg border border-border bg-card p-6 space-y-4">
            <div className="flex items-center gap-2 text-foreground">
              <ShieldCheck className="size-5 text-muted-foreground" aria-hidden="true" />
              <h1 className="text-lg font-semibold">Service administrator access required</h1>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Site administration screens are restricted exclusively to the configured master administrator account.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={() => onNavigate('/')}>
                Return home
              </Button>
              {session?.authenticated && session.access?.allowed ? (
                <Button type="button" size="sm" variant="outline" onClick={() => onNavigate('/app')}>
                  Open dashboard
                </Button>
              ) : null}
            </div>
          </div>
        </main>
      </div>
    );
  }

  const handleDecision = async (decision: 'approve' | 'deny' | 'revoke' | 'reopen') => {
    if (!selectedApp) return;
    setDeciding(true);
    setError(null);
    try {
      const res = await adapter.decideAdminApplication(selectedApp.id, {
        decision,
        expectedRevision: selectedApp.revision,
        internalNote: internalNote.trim() || null,
        publicReason: publicReason.trim() || null,
        allowReapply,
      });
      setApplications((prev) => prev.map((a) => (a.id === res.application.id ? res.application : a)));
      setReviewDraft((prev) => prev?.id === res.application.id ? null : prev);
      void onRefreshSession({ includePendingCount: true });
      const result = {
        approve: 'Application approved', deny: 'Application denied. They can reapply after the cooldown.',
        revoke: 'Access revoked', reopen: 'Reapplication opened. They can apply again now.',
      }[decision];
      if (res.discordSyncError) {
        toast.warning(result, { description: 'The Discord review card could not be updated. Retry it from this application.' });
      } else {
        toast.success(result);
      }
      void loadApplications();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Decision failed.';
      setError(message);
      toast.error('Decision not saved', { description: message });
    } finally {
      setDeciding(false);
    }
  };

  const selectedChannelMeta = notifChannels.find((c) => c.id === notifChannelId);

  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      {fixtureBanner}

      <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur">
        <div className={`mx-auto flex min-h-14 w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-1.5 sm:px-6 md:h-14 md:flex-nowrap md:py-0 ${section === 'pages' ? '' : 'max-w-6xl'}`}>
          <div className="flex items-center gap-3">
            <Button type="button" size="sm" variant="ghost" onClick={() => onNavigate('/app')}>
              <ArrowLeft className="size-4" aria-hidden="true" />
              <span className="hidden sm:inline">Dashboard</span>
            </Button>
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <ShieldCheck className="size-4 text-emerald-400" aria-hidden="true" />
              <span>Site administration</span>
            </div>
          </div>

          <nav className="order-last flex w-full min-w-0 items-center gap-1 overflow-x-auto md:order-none md:w-auto" aria-label="Site administration sections">
            <Button
              type="button"
              size="sm"
              variant={section === 'servers' ? 'secondary' : 'ghost'}
              onClick={() => onNavigate(buildAdminPath({ section: 'servers' }))}
            >
              <ServerIcon className="size-3.5" aria-hidden="true" />
              <span>Servers</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant={section === 'access' ? 'secondary' : 'ghost'}
              onClick={() => onNavigate(buildAdminPath({ section: 'access', accessTab: 'applications' }))}
            >
              <Users className="size-3.5" aria-hidden="true" />
              <span>Site access</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant={section === 'pages' ? 'secondary' : 'ghost'}
              onClick={() => onNavigate(buildAdminPath({ section: 'pages' }))}
            >
              <FileCode className="size-3.5" aria-hidden="true" />
              <span>Pages</span>
            </Button>
          </nav>

          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="outline" className="hidden md:inline-flex" onClick={() => onNavigate('/')}>
              <Globe className="size-3.5" aria-hidden="true" />
              <span>Public site</span>
            </Button>
            {session?.user ? (
              <DiscordAccountMenu
                user={session.user}
                access={session.access}
                pendingReviewCount={pendingReviewCount}
                theme={theme}
                isFixture={isFixture}
                onMenuOpen={() => void onRefreshSession({ includePendingCount: true })}
                onNavigate={(path) => onNavigate(path)}
                onToggleTheme={onToggleTheme}
                onSignOut={onSignOut}
              />
            ) : null}
          </div>
        </div>
      </header>

      {fixtureToolbar}

      <main id="main-content" className={`mx-auto w-full min-w-0 flex-1 space-y-6 px-4 py-6 sm:px-6 ${section === 'pages' ? '' : 'max-w-6xl'}`}>
        {error ? (
          <Alert variant="destructive">
            <AlertTitle>Administration error</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        {section === 'servers' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-semibold text-foreground">All connected bot servers</h1>
                <p className="text-sm text-muted-foreground">
                  Inspect Discord guilds where Intendant is installed across the deployment ({serverTotal} total).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  placeholder="Search server name or ID..."
                  value={serverSearch}
                  onChange={(e) => {
                    setServerSearch(e.target.value);
                    setServerPage(1);
                  }}
                  className="w-60"
                />
                <Button type="button" size="sm" variant="outline" disabled={loadingServers} onClick={() => void loadServers()}>
                  <RefreshCw className={`size-3.5 ${loadingServers ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>Refresh</span>
                </Button>
              </div>
            </div>

            <div className="rounded-lg border border-border bg-card divide-y divide-border">
              {serverRows.map((srv) => (
                <div key={srv.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground">{srv.name}</span>
                      <span className="select-text font-mono text-xs text-muted-foreground">{srv.id}</span>
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[11px] ${
                          srv.hasAdministrator
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                            : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                        }`}
                      >
                        {srv.hasAdministrator ? 'Administrator' : 'Limited perms'}
                      </span>
                      <span className="rounded border border-border bg-popover px-1.5 py-0.5 text-[11px] text-muted-foreground">
                        {srv.diagnosticStatus}
                      </span>
                    </div>
                    {srv.issuesSummary.length > 0 ? (
                      <p className="text-xs text-muted-foreground">{srv.issuesSummary.join(' · ')}</p>
                    ) : null}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void adapter
                        .inspectAdminServer(srv.id)
                        .then((res) => setInspectedServer(res))
                        .catch((err) => toast.error(err instanceof Error ? err.message : 'Inspect failed.'));
                    }}
                  >
                    Inspect live
                  </Button>
                </div>
              ))}
              {serverRows.length === 0 ? (
                <p className="p-6 text-center text-sm text-muted-foreground">No matching bot servers found.</p>
              ) : null}
            </div>

            {inspectedServer ? (
              <div className="rounded-lg border border-border bg-card p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-foreground">
                    Live inspection: {inspectedServer.server.name}
                  </h2>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setInspectedServer(null)}>
                    Close
                  </Button>
                </div>
                <p className="text-sm text-muted-foreground">{inspectedServer.summary}</p>
                {inspectedServer.roleHierarchy ? (
                  <div className="grid gap-3 rounded-md border border-border bg-popover/50 p-3 text-xs sm:grid-cols-3">
                    <div>
                      <span className="text-muted-foreground">Highest bot role</span>
                      <p className="font-medium text-foreground">{inspectedServer.roleHierarchy.highestBotRoleName ?? 'None'}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Highest server role</span>
                      <p className="font-medium text-foreground">{inspectedServer.roleHierarchy.highestServerRoleName ?? 'None'}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Roles above bot</span>
                      <p className="font-medium text-foreground">{inspectedServer.roleHierarchy.rolesAboveBot}</p>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : section === 'pages' ? (
          <Suspense
            fallback={
              <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
                Loading visual site editor...
              </div>
            }
          >
            <SitePagesEditor
              adapter={adapter}
                recoveryScope={`${isFixture ? 'fixture' : 'live'}:${session?.user?.id ?? 'signed-out'}:default`}
              selectedPageId={pageId}
              onNavigateAdminPages={(nextPageId) =>
                onNavigate(buildAdminPath({ section: 'pages', pageId: nextPageId ?? null }))
              }
              onNavigatePublic={(slug) => onNavigate(slug)}
            />
          </Suspense>
        ) : (
          // SITE ACCESS SECTION
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
              <div>
                <h1 className="text-xl font-semibold text-foreground">Site access control</h1>
                <p className="text-sm text-muted-foreground">
                  Review applications, manage allowlisted users, configure Discord review notifications, and control gate cutover.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['applications', 'Applications'],
                    ['users', 'Approved users'],
                    ['notifications', 'Notifications'],
                    ['cutover', 'Cutover & Owner'],
                  ] as const
                ).map(([tabKey, label]) => (
                  <Button
                    key={tabKey}
                    type="button"
                    size="sm"
                    variant={accessTab === tabKey ? 'secondary' : 'outline'}
                    onClick={() => onNavigate(buildAdminPath({ section: 'access', accessTab: tabKey }))}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </div>

            {accessTab === 'applications' ? (
              <div className="grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
                {/* Application Queue List */}
                <div className="rounded-lg border border-border bg-card p-3 space-y-3 self-start">
                  <Input
                    placeholder="Search applicant or ID..."
                    value={appSearch}
                    onChange={(e) => setAppSearch(e.target.value)}
                  />
                  <div className="flex flex-wrap gap-1">
                    {(['all', 'pending', 'approved', 'denied', 'revoked'] as const).map((st) => (
                      <Button
                        key={st}
                        type="button"
                        size="sm"
                        variant={appStatusFilter === st ? 'secondary' : 'ghost'}
                        className="h-7 px-2 text-xs"
                        onClick={() => setAppStatusFilter(st)}
                      >
                        {st} {appCounts[st] !== undefined ? `(${appCounts[st]})` : ''}
                      </Button>
                    ))}
                  </div>
                  <div className="divide-y divide-border">
                    {applications.map((app) => (
                      <button
                        key={app.id}
                        type="button"
                        onClick={() => setSelectedAppId(app.id)}
                        className={`w-full rounded-md p-2.5 text-left transition-colors ${
                          selectedApp?.id === app.id ? 'bg-popover' : 'hover:bg-popover/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium text-foreground">
                            {app.globalName ?? app.username}
                          </span>
                          <span className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">
                            {app.status}
                          </span>
                        </div>
                        <p className="truncate font-mono text-xs text-muted-foreground">@{app.username}</p>
                        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{app.purpose}</p>
                      </button>
                    ))}
                    {applications.length === 0 ? (
                      <p className="py-6 text-center text-xs text-muted-foreground">No matching applications.</p>
                    ) : null}
                  </div>
                </div>

                {/* Application Detail Inspector */}
                {selectedApp ? (
                  <div className="rounded-lg border border-border bg-card p-5 space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-lg font-semibold text-foreground">
                            {selectedApp.globalName ?? selectedApp.username}
                          </h2>
                          <span className="rounded border border-border bg-popover px-2 py-0.5 text-xs text-foreground">
                            {selectedApp.status} · rev {selectedApp.revision}
                          </span>
                        </div>
                        <p className="select-text font-mono text-xs text-muted-foreground">
                          @{selectedApp.username} · {selectedApp.userId}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={Boolean(selectedApp.snapshotRedactedAt)}
                        onClick={() => {
                          void adapter.redactAdminApplicationSnapshot(selectedApp.id).then((res) => {
                            if (res.application) {
                              setApplications((prev) => prev.map((a) => (a.id === res.application!.id ? res.application! : a)));
                              toast.success('Redacted server snapshot from application.');
                            }
                          });
                        }}
                      >
                        {selectedApp.snapshotRedactedAt ? 'Snapshot redacted' : 'Redact guild snapshot'}
                      </Button>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2 text-sm">
                      <div className="space-y-1">
                        <span className="text-xs text-muted-foreground">Purpose</span>
                        <p className="text-foreground">{selectedApp.purpose}</p>
                      </div>
                      <div className="space-y-1">
                        <span className="text-xs text-muted-foreground">Selected server</span>
                        <p className="text-foreground">{selectedApp.selectedGuildName ?? 'None selected'}</p>
                      </div>
                      {selectedApp.notes ? (
                        <div className="sm:col-span-2 space-y-1">
                          <span className="text-xs text-muted-foreground">Applicant notes</span>
                          <p className="text-muted-foreground">{selectedApp.notes}</p>
                        </div>
                      ) : null}
                    </div>

                    {selectedApp.guildSnapshot.length > 0 ? (
                      <div className="space-y-2">
                        <span className="text-xs font-medium text-muted-foreground">
                          Submitted Discord server authority snapshot
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {selectedApp.guildSnapshot.map((g) => (
                            <span key={g.id} className="rounded-md border border-border bg-popover px-2.5 py-1 text-xs text-foreground">
                              {g.name} ({g.authority})
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    {/* Decision Controls */}
                    <div className="space-y-3 rounded-md border border-border bg-popover/40 p-4">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-foreground">Internal reviewer note (private)</label>
                          <Textarea rows={2} value={internalNote} onChange={(e) => updateReviewDraft({ internalNote: e.target.value })} />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-foreground">Applicant-visible reason (optional)</label>
                          <Textarea rows={2} value={publicReason} onChange={(e) => updateReviewDraft({ publicReason: e.target.value })} />
                        </div>
                      </div>
                      {selectedApp.status === 'approved' && <label className="flex items-center gap-2 text-xs text-muted-foreground">
                        <input type="checkbox" checked={allowReapply} onChange={(e) => updateReviewDraft({ allowReapply: e.target.checked })} />
                        <span>Allow reapplication when revoking access</span>
                      </label>}
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" size="sm" disabled={deciding} onClick={() => void handleDecision('approve')}>
                          <Check className="size-3.5" aria-hidden="true" />
                          <span>Approve</span>
                        </Button>
                        <Button type="button" size="sm" variant="outline" disabled={deciding || selectedApp.status !== 'pending'} onClick={() => void handleDecision('deny')}>
                          Deny
                        </Button>
                        <Button type="button" size="sm" variant="outline" disabled={deciding || (selectedApp.status !== 'revoked' && selectedApp.status !== 'denied')} onClick={() => void handleDecision('reopen')}>
                          Allow reapplication now
                        </Button>
                        <Button type="button" size="sm" variant="destructive" disabled={deciding || selectedApp.status !== 'approved'} onClick={() => void handleDecision('revoke')}>
                          Revoke access
                        </Button>
                        <Button type="button" size="sm" variant="outline" disabled={deciding || deletingApplication}
                          onClick={() => setDeleteTarget({ id: selectedApp.id, revision: selectedApp.revision })}>Delete application</Button>
                      </div>
                    </div>

                    {/* Discord Delivery Status */}
                    {selectedApp.delivery ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background px-3.5 py-2.5 text-xs">
                        <div>
                          <span className="font-medium text-foreground">Discord card delivery: </span>
                          <span className="text-muted-foreground">{selectedApp.delivery.status}</span>
                          {selectedApp.delivery.errorMessage ? (
                            <span className="ml-2 text-destructive">{selectedApp.delivery.errorMessage}</span>
                          ) : null}
                        </div>
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              void adapter.retryAdminApplicationNotify(selectedApp.id).then((res) => {
                                if (res.application) {
                                  setApplications((prev) => prev.map((a) => (a.id === res.application!.id ? res.application! : a)));
                                }
                                if (res.ok) toast.success('Discord review card updated');
                                else toast.error('Discord review card not updated', { description: res.error ?? res.deliveryStatus });
                              }).catch(err => toast.error(err instanceof Error ? err.message : 'Could not retry Discord delivery.'));
                            }}
                          >
                            Retry card
                          </Button>
                          {selectedApp.delivery.status === 'ambiguous' ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                void adapter.retryAdminApplicationNotify(selectedApp.id, true).then((res) => {
                                  if (res.application) {
                                    setApplications((prev) => prev.map((a) => (a.id === res.application!.id ? res.application! : a)));
                                  }
                                  if (res.ok) toast.success('Discord review card updated');
                                else toast.error('Discord review card not updated', { description: res.error ?? res.deliveryStatus });
                                }).catch(err => toast.error(err instanceof Error ? err.message : 'Could not reconcile Discord delivery.'));
                              }}
                            >
                              Confirm reconcile
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ) : null}

                    {/* Timeline */}
                    <div className="space-y-2">
                      <h3 className="text-xs font-semibold text-muted-foreground">Audit timeline</h3>
                      <div className="space-y-1.5 text-xs">
                        {selectedApp.events.map((ev) => (
                          <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border bg-background px-3 py-1.5">
                            <span className="font-medium text-foreground">
                              {ev.action} ({ev.priorStatus ?? 'none'} → {ev.newStatus}) via {ev.actorSource}
                            </span>
                            <span className="font-mono text-muted-foreground">{new Date(ev.createdAt).toLocaleString()}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : accessTab === 'users' ? (
              <div className="space-y-5">
                <form
                  className="grid gap-3 rounded-lg border border-border bg-card p-4 sm:grid-cols-[220px_1fr_auto]"
                  onSubmit={(e) => {
                    e.preventDefault();
                    setSavingUser(true);
                    setError(null);
                    void adapter
                      .allowlistAdminUser({ userId: allowlistId.trim(), internalNote: allowlistNote.trim() || null })
                      .then((res) => {
                        setAllowlistId('');
                        setAllowlistNote('');
                        toast.success(
                          res.discordReadbackVerified
                            ? `Allowlisted user ${res.user.userId} (verified with Discord).`
                            : `Allowlisted user ${res.user.userId}.`,
                        );
                        void loadUsers();
                      })
                      .catch((err) => setError(err instanceof Error ? err.message : 'Allowlist failed.'))
                      .finally(() => setSavingUser(false));
                  }}
                >
                  <Input
                    placeholder="Discord user ID (17-20 digits)"
                    value={allowlistId}
                    onChange={(e) => setAllowlistId(e.target.value)}
                    required
                  />
                  <Input
                    placeholder="Internal note (optional)"
                    value={allowlistNote}
                    onChange={(e) => setAllowlistNote(e.target.value)}
                  />
                  <Button type="submit" disabled={savingUser}>
                    {savingUser ? 'Saving...' : 'Allowlist user'}
                  </Button>
                </form>

                <div className="rounded-lg border border-border bg-card">
                  <div className="border-b border-border p-3">
                    <Input
                      placeholder="Filter users by handle or ID..."
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      className="max-w-xs"
                    />
                  </div>
                  <div className="divide-y divide-border">
                    {users.map((u) => (
                      <div key={u.userId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-foreground">{u.globalName ?? u.username ?? u.userId}</span>
                            <span className="select-text font-mono text-xs text-muted-foreground">{u.userId}</span>
                            <span className="rounded border border-border bg-popover px-1.5 py-0.5 text-[11px] text-muted-foreground">
                              {u.status} ({u.source})
                            </span>
                          </div>
                          {u.internalNote ? <p className="text-xs text-muted-foreground">{u.internalNote}</p> : null}
                        </div>
                        {u.status === 'approved' ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            onClick={() => {
                              void adapter.revokeAdminUser(u.userId, { publicReason: 'Operator access revoked.' }).then(() => {
                                toast.success(`Revoked access for ${u.userId}.`);
                                void loadUsers();
                              });
                            }}
                          >
                            Revoke access
                          </Button>
                        ) : null}
                      </div>
                    ))}
                    {users.length === 0 ? (
                      <p className="p-6 text-center text-sm text-muted-foreground">No access grants match your filter.</p>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : accessTab === 'notifications' ? (
              <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
                <div className="rounded-lg border border-border bg-card p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <Bell className="size-4 text-muted-foreground" aria-hidden="true" />
                    <h2 className="text-base font-semibold text-foreground">Discord review destination & card template</h2>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-foreground">Bot server</label>
                      <select
                        value={notifGuildId}
                        onChange={(e) => {
                          setNotifGuildId(e.target.value);
                          setNotifChannelId('');
                        }}
                        className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                      >
                        <option value="">Select server...</option>
                        {serverRows.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-foreground">Review channel</label>
                      <select
                        value={notifChannelId}
                        onChange={(e) => setNotifChannelId(e.target.value)}
                        className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                      >
                        <option value="">Select channel...</option>
                        {notifChannels.map((c) => (
                          <option key={c.id} value={c.id}>
                            #{c.name} ({c.privacyStatus === 'private' ? 'Private' : 'Public warning'})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {selectedChannelMeta?.privacyStatus === 'public_warning' ? (
                    <Alert className="border-amber-500/40 bg-amber-950/20">
                      <AlertTitle>Channel allows @everyone View Channel</AlertTitle>
                      <AlertDescription className="space-y-2 pt-1 text-xs">
                        <p>Applicant IDs, handles, and submission answers would be visible to everyone who can read #{selectedChannelMeta.name}.</p>
                        <label className="flex items-center gap-2 text-foreground">
                          <input type="checkbox" checked={privacyAck} onChange={(e) => setPrivacyAck(e.target.checked)} />
                          <span>I confirm this destination is intended for applicant review cards.</span>
                        </label>
                      </AlertDescription>
                    </Alert>
                  ) : null}

                  <div className="space-y-3 border-t border-border pt-3">
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-foreground">Card title</label>
                      <Input
                        value={cardTemplate.title}
                        onChange={(e) => setCardTemplate({ ...cardTemplate, title: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-foreground">Helper instructions</label>
                      <Input
                        value={cardTemplate.helperCopy}
                        onChange={(e) => setCardTemplate({ ...cardTemplate, helperCopy: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      disabled={savingNotifs || !notifGuildId || !notifChannelId}
                      onClick={() => {
                        setSavingNotifs(true);
                        setError(null);
                        const srvName = serverRows.find((s) => s.id === notifGuildId)?.name ?? null;
                        void adapter
                          .updateAdminNotifications({
                            guildId: notifGuildId,
                            guildName: srvName,
                            channelId: notifChannelId,
                            channelName: selectedChannelMeta?.name ?? null,
                            privacyAcknowledged: privacyAck,
                            template: cardTemplate,
                          })
                          .then(() => {
                            toast.success('Notification channel and card template saved.');
                          })
                          .catch((err) => setError(err instanceof Error ? err.message : 'Save failed.'))
                          .finally(() => setSavingNotifs(false));
                      }}
                    >
                      Save notification config
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        void adapter
                          .sendAdminTestNotification()
                          .then((res) => {
                            toast.success(`Sent [SYNTHETIC TEST] card (${res.messageId ?? 'ok'}).`);
                            void loadNotifications();
                          })
                          .catch((err) => toast.error(err instanceof Error ? err.message : 'Test send failed.'));
                      }}
                    >
                      Send test review card
                    </Button>
                  </div>
                </div>

                {/* Review card preview + deliveries */}
                <div className="space-y-4">
                  <div className="rounded-lg border border-border bg-card p-4 space-y-2">
                    <span className="text-xs font-medium text-muted-foreground">Discord Components V2 preview</span>
                    <div className="rounded-md border border-border bg-background p-3.5 space-y-2 border-l-4" style={{ borderLeftColor: cardTemplate.accentColorHex }}>
                      <div className="text-sm font-semibold text-foreground">{cardTemplate.title}</div>
                      <p className="text-xs text-muted-foreground">{cardTemplate.helperCopy}</p>
                      <div className="rounded border border-border bg-popover/60 p-2 text-xs text-muted-foreground">
                        @maple_curator · Selected server: Alder Community
                      </div>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <span className="rounded bg-emerald-600 px-2 py-1 text-[11px] font-medium text-white">Approve</span>
                        <span className="rounded bg-rose-600 px-2 py-1 text-[11px] font-medium text-white">Deny</span>
                        <span className="rounded border border-border px-2 py-1 text-[11px] text-foreground">Deny with note</span>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-border bg-card p-4 space-y-2">
                    <span className="text-xs font-semibold text-foreground">Recent deliveries</span>
                    <div className="space-y-1.5 text-xs">
                      {recentDeliveries.slice(0, 5).map((d) => (
                        <div key={d.id} className="flex items-center justify-between gap-2 rounded border border-border bg-background px-2.5 py-1.5">
                          <span className="truncate text-foreground">
                            {d.isSyntheticTest ? '[TEST]' : d.applicationId} · {d.status}
                          </span>
                          <span className="font-mono text-muted-foreground">
                            {new Date(d.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              // CUTOVER & OWNER TAB
              <div className="grid gap-6 lg:grid-cols-2">
                {readiness ? (
                  <div className="rounded-lg border border-border bg-card p-5 space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h2 className="text-base font-semibold text-foreground">Access gate & cutover readiness</h2>
                        <p className="text-xs text-muted-foreground">
                          Gate currently {readiness.gateEnabled ? 'ENFORCED' : 'PAUSED (staged)'} · {readiness.approvedUserCount} approved operator(s)
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant={readiness.gateEnabled ? 'destructive' : 'default'}
                        disabled={savingCutover}
                        onClick={() => setConfirmCutoverTarget(!readiness.gateEnabled)}
                      >
                        {readiness.gateEnabled ? 'Pause gate' : 'Enable access gate'}
                      </Button>
                    </div>

                    <div className="space-y-2 text-sm">
                      {[
                        ['MASTER_ADMINISTRATOR configured', readiness.masterConfigured],
                        ['D1 schema ready', readiness.migrationReady],
                        ['Notification channel configured', readiness.notificationConfigured],
                        ['Notification channel privacy checked', readiness.notificationPrivacyReady],
                        ['Cloudflare Turnstile configured', readiness.captchaConfigured],
                        ['Primary and fallback static sites configured', Boolean(readiness.staticPrimaryOrigin && readiness.staticFallbackOrigin && readiness.staticPrimaryOrigin !== readiness.staticFallbackOrigin)],
                        ['Verified static release active', Boolean(readiness.liveReleaseTag)],
                      ].map(([label, ok]) => (
                        <div key={String(label)} className="flex items-center justify-between rounded-md border border-border bg-background px-3 py-2 text-xs">
                          <span className="text-foreground">{label}</span>
                          <span className={ok ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'}>
                            {ok ? 'Ready' : 'Needs attention'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {ownerProfile ? (
                  <div className="rounded-lg border border-border bg-card p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-semibold text-foreground">Service administrator public card</h2>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={savingOwnerProfile}
                        onClick={() => void saveOwnerProfile(true)}
                      >
                        Save and sync Discord
                      </Button>
                    </div>

                    <p className="text-xs text-muted-foreground">Saving updates the card on the live site. Static backups keep the version captured when they were published.</p>
                    <OwnerProfileCard profile={ownerProfile} roleLabel={ownerProfile.roleLabel} bio={ownerProfile.bio} />
                    <div className="space-y-3 text-xs">
                      <div className="space-y-1">
                        <label htmlFor="owner-display-name" className="font-medium text-foreground">Display name</label>
                        <Input
                          id="owner-display-name"
                          value={ownerProfile.displayName}
                          onChange={(e) => setOwnerProfile({ ...ownerProfile, displayName: e.target.value })}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-medium text-foreground">Role badge</label>
                        <Input
                          value={ownerProfile.roleLabel}
                          onChange={(e) => setOwnerProfile({ ...ownerProfile, roleLabel: e.target.value })}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-medium text-foreground">Bio</label>
                        <Textarea
                          rows={2}
                          value={ownerProfile.bio ?? ''}
                          onChange={(e) => setOwnerProfile({ ...ownerProfile, bio: e.target.value })}
                        />
                      </div>
                      <label className="flex items-center gap-2 text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={ownerProfile.enabled}
                          onChange={(e) => setOwnerProfile({ ...ownerProfile, enabled: e.target.checked })}
                        />
                        <span>Display administrator card on public Home & Apply pages</span>
                      </label>
                      <fieldset className="space-y-2 border-t border-border pt-3">
                        <legend className="text-sm font-medium">Profile links</legend>
                        <p className="text-xs text-muted-foreground">Only links you add here appear on the public card.</p>
                        {(ownerProfile.socialLinks ?? []).map((link, index) => (
                          <div className="grid min-w-0 gap-2 rounded-md border border-border p-2 sm:grid-cols-[8rem_minmax(0,1fr)_minmax(0,1fr)_auto]" key={index}>
                            <SiteEditorSelect aria-label={'Platform for link ' + (index + 1)} value={link.platform}
                              onChange={e => updateOwnerLink(index, { platform: e.target.value as SiteOwnerLink['platform'] })}>
                              {OWNER_LINK_PLATFORMS.map(platform => <option key={platform} value={platform}>{platform}</option>)}
                            </SiteEditorSelect>
                            <Input aria-label={'Label for link ' + (index + 1)} placeholder={link.platform} maxLength={48} value={link.label}
                              onChange={e => updateOwnerLink(index, { label: e.target.value })} />
                            <Input aria-label={'URL for link ' + (index + 1)} type="url" placeholder="https://…" maxLength={300} value={link.href}
                              onChange={e => updateOwnerLink(index, { href: e.target.value })} />
                            <Button type="button" size="sm" variant="ghost" aria-label={'Remove link ' + (index + 1)}
                              onClick={() => setOwnerProfile({ ...ownerProfile, socialLinks: (ownerProfile.socialLinks ?? []).filter((_, i) => i !== index) })}>
                              Remove
                            </Button>
                          </div>
                        ))}
                        <Button type="button" size="sm" variant="outline" disabled={(ownerProfile.socialLinks?.length ?? 0) >= 12}
                          onClick={() => setOwnerProfile({ ...ownerProfile, socialLinks: [...(ownerProfile.socialLinks ?? []), { platform: 'Website', label: '', href: '' }] })}>Add profile link</Button>
                      </fieldset>
                      <Button type="button" size="sm" disabled={savingOwnerProfile} onClick={() => void saveOwnerProfile()}>
                        {savingOwnerProfile ? 'Saving…' : 'Save administrator card'}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        )}
      </main>

      <AlertDialog open={deleteTarget !== null} onOpenChange={open => { if (!open && !deletingApplication) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this application?</AlertDialogTitle>
            <AlertDialogDescription>This permanently removes the application, its history, and its linked Discord review card. Existing access and saved reapplication permissions stay unchanged.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingApplication}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={deletingApplication} onClick={event => {
              event.preventDefault();
              if (!deleteTarget) return;
              setDeletingApplication(true);
              void adapter.deleteAdminApplication(deleteTarget.id, deleteTarget.revision).then(() => {
                setApplications(prev => prev.filter(app => app.id !== deleteTarget.id));
                setSelectedAppId(null);
                setDeleteTarget(null);
                toast.success('Application deleted');
                void onRefreshSession({ includePendingCount: true });
                void loadApplications();
              }).catch(err => {
                toast.error('Application not deleted', { description: err instanceof Error ? err.message : 'Try again.' });
              }).finally(() => setDeletingApplication(false));
            }}>{deletingApplication ? 'Deleting...' : 'Delete permanently'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={confirmCutoverTarget !== null} onOpenChange={(o) => { if (!o) setConfirmCutoverTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmCutoverTarget ? 'Enable dashboard access gate?' : 'Pause dashboard access gate?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmCutoverTarget
                ? 'Only the master administrator and approved operators will be able to open /app or manage guilds.'
                : 'Any Discord user signed in via OAuth can open /app with their own Discord server permissions while staged.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmCutoverTarget === null) return;
                setSavingCutover(true);
                void adapter
                  .updateAdminCutover(confirmCutoverTarget)
                  .then((res) => {
                    setReadiness(res.readiness);
                    toast.success(res.readiness.gateEnabled ? 'Access gate enabled.' : 'Access gate paused.');
                  })
                  .catch((err) => toast.error(err instanceof Error ? err.message : 'Cutover update failed.'))
                  .finally(() => {
                    setSavingCutover(false);
                    setConfirmCutoverTarget(null);
                  });
              }}
            >
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
