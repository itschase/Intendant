import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Activity,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Settings2,
  Sun,
} from 'lucide-react';
import type {
  AuditRecord,
  GuildDetail,
  GuildSummary,
  SessionResponse,
} from '../shared/types';
import { AuditDetailDialog } from '@/components/AuditDetailDialog';
import { ActivityView } from '@/components/ActivityView';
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
import { TooltipProvider } from '@/components/ui/tooltip';
import { AdapterError, type IntendantAdapter } from '@/lib/data-adapter';

type NavTab = 'overview' | 'setup' | 'activity';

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

export default function App({
  adapter,
  fixtureBanner,
  fixtureToolbar,
}: AppProps) {
  const isFixture = adapter.mode === 'fixture';
  const [theme, setTheme] = useState<'dark' | 'light'>(getInitialTheme);
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileMenuTriggerRef = useRef<HTMLButtonElement | null>(null);

  const [session, setSession] = useState<SessionResponse | null>(null);
  const [guilds, setGuilds] = useState<GuildSummary[]>([]);
  const [selectedGuildId, setSelectedGuildId] = useState<string | null>(null);
  const [guildDetail, setGuildDetail] = useState<GuildDetail | null>(null);

  const [loadingSession, setLoadingSession] = useState(true);
  const [loadingGuilds, setLoadingGuilds] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [mutating, setMutating] = useState(false);

  const [viewError, setViewError] = useState<AdapterError | null>(null);
  const [selectedAudit, setSelectedAudit] = useState<AuditRecord | null>(null);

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

  const loadGuildDetail = useCallback(
    async (guildId: string) => {
      setLoadingDetail(true);
      setViewError(null);
      try {
        const detail = await adapter.getGuildDetail(guildId);
        setGuildDetail(detail);
      } catch (err) {
        setGuildDetail(null);
        if (err instanceof AdapterError) {
          setViewError(err);
        } else {
          setViewError(
            new AdapterError(500, 'UNKNOWN', 'Could not load server diagnostics.'),
          );
        }
      } finally {
        setLoadingDetail(false);
      }
    },
    [adapter],
  );

  const bootstrap = useCallback(async () => {
    setLoadingSession(true);
    setViewError(null);
    try {
      const nextSession = await adapter.getSession();
      setSession(nextSession);
      if (!nextSession.authenticated) {
        setGuilds([]);
        setSelectedGuildId(null);
        setGuildDetail(null);
        return;
      }

      setLoadingGuilds(true);
      const list = await adapter.listGuilds();
      setGuilds(list);

      if (list.length === 0) {
        setSelectedGuildId(null);
        setGuildDetail(null);
        return;
      }

      const nextId = list[0].id;
      setSelectedGuildId(nextId);
      await loadGuildDetail(nextId);
    } catch (err) {
      setGuildDetail(null);
      if (err instanceof AdapterError) {
        setViewError(err);
      } else {
        setViewError(
          new AdapterError(503, 'DISCORD_API_UNAVAILABLE', 'Unable to connect to Intendant API.'),
        );
      }
    } finally {
      setLoadingSession(false);
      setLoadingGuilds(false);
    }
  }, [adapter, loadGuildDetail]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const nextSession = await adapter.getSession();
        if (cancelled) return;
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
        if (cancelled) return;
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
        if (cancelled) return;
        setGuildDetail(detail);
        setLoadingDetail(false);
      } catch (err) {
        if (cancelled) return;
        setGuildDetail(null);
        setLoadingSession(false);
        setLoadingGuilds(false);
        setLoadingDetail(false);
        if (err instanceof AdapterError) {
          setViewError(err);
        } else {
          setViewError(
            new AdapterError(503, 'DISCORD_API_UNAVAILABLE', 'Unable to connect to Intendant API.'),
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [adapter]);

  const handleSelectGuild = async (guildId: string) => {
    setSelectedGuildId(guildId);
    await loadGuildDetail(guildId);
  };

  const handleRefreshDiagnostics = async () => {
    if (!selectedGuildId) return;
    setMutating(true);
    try {
      const updated = await adapter.refreshDiagnostics(selectedGuildId);
      setGuildDetail(updated);
      setGuilds((prev) =>
        prev.map((g) => (g.id === updated.guild.id ? updated.guild : g)),
      );
    } catch (err) {
      if (err instanceof AdapterError) {
        setViewError(err);
      }
    } finally {
      setMutating(false);
    }
  };

  const handleToggleDiagnostics = async (nextEnabled: boolean) => {
    if (!selectedGuildId) return;
    setMutating(true);
    try {
      const updated = await adapter.setDiagnosticsEnabled(
        selectedGuildId,
        nextEnabled,
      );
      setGuildDetail(updated);
      setGuilds((prev) =>
        prev.map((g) => (g.id === updated.guild.id ? updated.guild : g)),
      );
    } catch (err) {
      if (err instanceof AdapterError) {
        setViewError(err);
      }
    } finally {
      setMutating(false);
    }
  };

  const handleSignOut = async () => {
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
  };

  const selectedGuildSummary =
    guilds.find((g) => g.id === selectedGuildId) ?? null;

  const navItems: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'setup', label: 'Setup & Permissions', icon: Settings2 },
    { id: 'activity', label: 'Activity', icon: Activity },
  ];

  const renderNavContent = (onAfterSelect?: () => void) => (
    <nav aria-label="Workspace sections" className="flex flex-col gap-1">
      {navItems.map((item) => {
        const Icon = item.icon;
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setActiveTab(item.id);
              onAfterSelect?.();
            }}
            aria-current={active ? 'page' : undefined}
            className={`flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              active
                ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                : 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground'
            }`}
          >
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );

  const renderWorkspaceBody = () => {
    if (loadingSession || loadingGuilds) {
      return <DashboardLoadingSkeleton />;
    }

    if (session && !session.authenticated) {
      return (
        <LiveSignInScreen
          configured={session.configured}
          signInUrl={adapter.signInUrl}
        />
      );
    }

    if (viewError && (viewError.code === 'DISCORD_SESSION_REVOKED' || viewError.code === 'UNAUTHENTICATED')) {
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
            selectedGuildId ? () => void loadGuildDetail(selectedGuildId) : () => void bootstrap()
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
          detail={guildDetail}
          isFixture={isFixture}
          isRefreshing={mutating}
          onRefreshDiagnostics={() => void handleRefreshDiagnostics()}
          onNavigate={setActiveTab}
          onSelectAudit={setSelectedAudit}
        />
      );
    }

    if (activeTab === 'setup') {
      return (
        <SetupView
          detail={guildDetail}
          isFixture={isFixture}
          isUpdating={mutating}
          onRefreshDiagnostics={() => void handleRefreshDiagnostics()}
          onToggleDiagnostics={(next) => void handleToggleDiagnostics(next)}
        />
      );
    }

    return (
      <ActivityView
        detail={guildDetail}
        isFixture={isFixture}
        onSelectAudit={setSelectedAudit}
      />
    );
  };

  return (
    <TooltipProvider>
      <div className="min-h-screen bg-background text-foreground flex flex-col">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
        >
          Skip to main content
        </a>

        {fixtureBanner}

        <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/85">
          <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              {session?.authenticated ? (
                <Button
                  ref={mobileMenuTriggerRef}
                  variant="ghost"
                  size="icon"
                  className="lg:hidden shrink-0"
                  aria-label="Open navigation menu"
                  onClick={() => setMobileNavOpen(true)}
                >
                  <Menu className="size-4" aria-hidden="true" />
                </Button>
              ) : null}

              <span className="text-base font-semibold tracking-tight text-foreground whitespace-nowrap shrink-0">
                Intendant
              </span>

              {isFixture ? (
                <span className="hidden sm:inline-block text-xs font-medium text-muted-foreground whitespace-nowrap shrink-0">
                  Demo · fixture data
                </span>
              ) : null}
            </div>

            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              {session?.authenticated && guilds.length > 0 ? (
                <div className="min-w-0">
                  <Select
                    value={selectedGuildId ?? undefined}
                    onValueChange={(val) => void handleSelectGuild(val)}
                  >
                    <SelectTrigger
                      aria-label="Select Discord server"
                      className="h-9 w-[170px] sm:w-[230px] bg-background text-sm"
                    >
                      <SelectValue placeholder="Select server" />
                    </SelectTrigger>
                    <SelectContent>
                      {guilds.map((g) => (
                        <SelectItem key={g.id} value={g.id}>
                          <span className="flex items-center gap-2 truncate">
                            <GuildAvatar name={g.name} size="sm" />
                            <span className="truncate">{g.name}</span>
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}

              <Button
                variant="ghost"
                size="icon"
                aria-label={
                  theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
                }
                onClick={() =>
                  setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
                }
                className="shrink-0"
              >
                {theme === 'dark' ? (
                  <Sun className="size-4" aria-hidden="true" />
                ) : (
                  <Moon className="size-4" aria-hidden="true" />
                )}
              </Button>

              {session?.authenticated && session.user ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="hidden sm:inline-flex max-w-[160px] shrink-0"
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
          </div>
        </header>

        {fixtureToolbar}

        <div className="mx-auto flex w-full max-w-6xl flex-1 gap-8 px-4 py-6 sm:px-6">
          {session?.authenticated ? (
            <aside
              aria-label="Server navigation"
              className="hidden lg:flex w-56 shrink-0 flex-col gap-5"
            >
              {selectedGuildSummary ? (
                <div className="rounded-lg border border-border bg-card p-3">
                  <div className="flex items-center gap-2.5">
                    <GuildAvatar name={selectedGuildSummary.name} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {selectedGuildSummary.name}
                      </p>
                      <p className="truncate font-mono text-[11px] tabular-nums text-muted-foreground">
                        {selectedGuildSummary.id}
                      </p>
                    </div>
                  </div>
                </div>
              ) : null}

              {renderNavContent()}
            </aside>
          ) : null}

          <main id="main-content" className="min-w-0 flex-1">
            {renderWorkspaceBody()}
          </main>
        </div>

        <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
          <SheetContent
            side="left"
            className="w-72"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              mobileMenuTriggerRef.current?.focus();
            }}
          >
            <SheetHeader>
              <SheetTitle>Intendant</SheetTitle>
              <SheetDescription>
                {isFixture
                  ? 'Demo · fixture data'
                  : 'Phase 0 server diagnostics'}
              </SheetDescription>
            </SheetHeader>

            <div className="mt-4 space-y-4">
              {selectedGuildSummary ? (
                <div className="rounded-lg border border-border bg-muted/40 p-3">
                  <p className="text-xs text-muted-foreground">Selected server</p>
                  <p className="mt-0.5 truncate text-sm font-medium text-foreground">
                    {selectedGuildSummary.name}
                  </p>
                  <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {selectedGuildSummary.id}
                  </p>
                </div>
              ) : null}

              {renderNavContent(() => setMobileNavOpen(false))}

              {session?.authenticated && session.user ? (
                <>
                  <Separator />
                  <div className="space-y-2 px-1">
                    <p className="text-xs text-muted-foreground">
                      Signed in as{' '}
                      <span className="font-medium text-foreground">
                        {session.user.globalName ?? session.user.username}
                      </span>
                    </p>
                    {!isFixture ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full justify-start"
                        onClick={() => {
                          setMobileNavOpen(false);
                          void handleSignOut();
                        }}
                      >
                        <LogOut className="size-4" aria-hidden="true" />
                        <span>Sign out</span>
                      </Button>
                    ) : null}
                  </div>
                </>
              ) : null}
            </div>
          </SheetContent>
        </Sheet>

        <AuditDetailDialog
          record={selectedAudit}
          guildName={guildDetail?.guild.name ?? selectedGuildSummary?.name ?? 'Unknown server'}
          isFixture={isFixture}
          onOpenChange={(open) => {
            if (!open) setSelectedAudit(null);
          }}
        />
      </div>
    </TooltipProvider>
  );
}
