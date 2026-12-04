import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LogOut, Moon, Sun } from 'lucide-react';
import type {
  AuditRecord,
  GuildDetail,
  GuildSummary,
  SessionResponse,
} from '../shared/types';
import { ActivityView } from '@/components/ActivityView';
import { AppSidebar, type NavTab } from '@/components/AppSidebar';
import { AuditDetailDialog } from '@/components/AuditDetailDialog';
import { GuildAvatar } from '@/components/GuildAvatar';
import { OverviewView } from '@/components/OverviewView';
import { SetupView } from '@/components/SetupView';
import {
  AccessDeniedState,
  DashboardLoadingSkeleton,
  DegradedUnavailableState,
  EmptyGuildsState,
  LiveSignInScreen,
} from '@/components/StateScreens';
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
  setup: 'Setup & Permissions',
  activity: 'Activity',
};

export default function App({
  adapter,
  fixtureBanner,
  fixtureToolbar,
}: AppProps) {
  const isFixture = adapter.mode === 'fixture';
  const [theme, setTheme] = useState<'dark' | 'light'>(getInitialTheme);
  const [activeTab, setActiveTab] = useState<NavTab>('overview');

  const [session, setSession] = useState<SessionResponse | null>(null);
  const [guilds, setGuilds] = useState<GuildSummary[]>([]);
  const [selectedGuildId, setSelectedGuildId] = useState<string | null>(null);
  const [guildDetail, setGuildDetail] = useState<GuildDetail | null>(null);

  const [loadingSession, setLoadingSession] = useState(true);
  const [loadingGuilds, setLoadingGuilds] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [mutating, setMutating] = useState(false);

  const [viewError, setViewError] = useState<AdapterError | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [selectedAudit, setSelectedAudit] = useState<AuditRecord | null>(null);

  // Monotonically increasing request counter to drop stale responses during rapid server switches
  const detailRequestSeqRef = useRef(0);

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

  const loadGuildDetail = async (guildId: string) => {
    const reqId = ++detailRequestSeqRef.current;
    setLoadingDetail(true);
    setGuildDetail(null);
    setViewError(null);
    setActionError(null);
    setActionFeedback(null);
    setSelectedAudit(null);

    try {
      const detail = await adapter.getGuildDetail(guildId);
      if (reqId !== detailRequestSeqRef.current) return;
      setGuildDetail(detail);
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

  useEffect(() => {
    let cancelled = false;
    const reqId = ++detailRequestSeqRef.current;

    (async () => {
      try {
        const nextSession = await adapter.getSession();
        if (cancelled || reqId !== detailRequestSeqRef.current) return;
        setSession(nextSession);

        if (!nextSession.authenticated) {
          setGuilds([]);
          setSelectedGuildId(null);
          setGuildDetail(null);
          setLoadingSession(false);
          return;
        }

        setLoadingGuilds(true);
        const list = await adapter.listGuilds();
        if (cancelled || reqId !== detailRequestSeqRef.current) return;
        setGuilds(list);
        setLoadingGuilds(false);
        setLoadingSession(false);

        if (list.length === 0) {
          setSelectedGuildId(null);
          setGuildDetail(null);
          return;
        }

        const nextId = list[0].id;
        setSelectedGuildId(nextId);
        setLoadingDetail(true);
        const detail = await adapter.getGuildDetail(nextId);
        if (cancelled || reqId !== detailRequestSeqRef.current) return;
        setGuildDetail(detail);
        setLoadingDetail(false);
      } catch (err) {
        if (cancelled || reqId !== detailRequestSeqRef.current) return;
        setGuildDetail(null);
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
  }, [adapter]);

  const handleSelectGuild = (guildId: string) => {
    setSelectedGuildId(guildId);
    void loadGuildDetail(guildId);
  };

  const handleRefreshDiagnostics = async () => {
    if (!selectedGuildId) return;
    const targetGuildId = selectedGuildId;
    const reqId = detailRequestSeqRef.current;
    setMutating(true);
    setActionError(null);
    setActionFeedback(null);
    try {
      const updated = await adapter.refreshDiagnostics(targetGuildId);
      if (reqId !== detailRequestSeqRef.current) return;
      setGuildDetail(updated);
      setGuilds((prev) =>
        prev.map((g) => (g.id === updated.guild.id ? updated.guild : g)),
      );
    } catch (err) {
      if (reqId !== detailRequestSeqRef.current) return;
      if (
        err instanceof AdapterError &&
        (err.code === 'GUILD_ACCESS_DENIED' ||
          err.code === 'DISCORD_SESSION_REVOKED' ||
          err.code === 'UNAUTHENTICATED')
      ) {
        setViewError(err);
        setGuildDetail(null);
      } else {
        setActionError(
          err instanceof Error
            ? err.message
            : 'Could not run check right now.',
        );
      }
    } finally {
      if (reqId === detailRequestSeqRef.current) {
        setMutating(false);
      }
    }
  };

  const handleToggleDiagnostics = async (nextEnabled: boolean) => {
    if (!selectedGuildId) return;
    const targetGuildId = selectedGuildId;
    const reqId = detailRequestSeqRef.current;
    setMutating(true);
    setActionError(null);
    setActionFeedback('Saving...');
    try {
      const updated = await adapter.setDiagnosticsEnabled(
        targetGuildId,
        nextEnabled,
      );
      if (reqId !== detailRequestSeqRef.current) return;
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
      } else {
        setActionError(
          err instanceof Error
            ? err.message
            : 'Could not update Diagnostics setting.',
        );
      }
    } finally {
      if (reqId === detailRequestSeqRef.current) {
        setMutating(false);
      }
    }
  };

  const handleSignOut = async () => {
    detailRequestSeqRef.current += 1;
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
    setViewError(null);
    setActionError(null);
    setActionFeedback(null);
    setSelectedAudit(null);
  };

  const selectedGuildSummary =
    guilds.find((g) => g.id === selectedGuildId) ?? null;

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
        />
      );
    }

    if (viewError && viewError.code === 'GUILD_ACCESS_DENIED') {
      return (
        <AccessDeniedState
          serverLabel={selectedGuildSummary?.name}
          message={viewError.message}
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
              : undefined
          }
        />
      );
    }

    if (guilds.length === 0) {
      return <EmptyGuildsState isFixture={isFixture} />;
    }

    if (loadingDetail || !guildDetail) {
      return <DashboardLoadingSkeleton />;
    }

    if (activeTab === 'overview') {
      return (
        <OverviewView
          key={guildDetail.guild.id}
          detail={guildDetail}
          isFixture={isFixture}
          isRefreshing={mutating}
          actionError={actionError}
          onRefreshDiagnostics={() => void handleRefreshDiagnostics()}
          onNavigate={setActiveTab}
          onSelectAudit={setSelectedAudit}
        />
      );
    }

    if (activeTab === 'setup') {
      return (
        <SetupView
          key={guildDetail.guild.id}
          detail={guildDetail}
          isFixture={isFixture}
          isUpdating={mutating}
          actionError={actionError}
          actionFeedback={actionFeedback}
          onRefreshDiagnostics={() => void handleRefreshDiagnostics()}
          onToggleDiagnostics={(next) => void handleToggleDiagnostics(next)}
        />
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
              <span className="text-base font-semibold tracking-tight text-foreground">
                Intendant
              </span>
              {themeToggleButton}
            </div>
          </header>
          <main id="main-content" className="mx-auto w-full max-w-5xl flex-1 px-4 sm:px-6">
            <LiveSignInScreen
              configured={session.configured}
              signInUrl={adapter.signInUrl}
            />
          </main>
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
            onSelectGuild={handleSelectGuild}
            onSelectTab={setActiveTab}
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
                          <span className="font-mono text-xs text-muted-foreground">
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
                          <span>Sign out</span>
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </div>
            </header>

            {fixtureToolbar}

            <main id="main-content" className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6">
              {renderWorkspaceContent()}
            </main>
          </SidebarInset>
        </SidebarProvider>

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
