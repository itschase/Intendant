import { Input } from '@/components/ui/input';
import {
  IconCompass as Compass,
  IconLock as Lock,
  IconLogin as LogIn,
  IconPlus as Plus,
  IconRefresh as RefreshCw,
  IconServerOff as ServerOff,
  IconWifiOff as WifiOff,
} from '@tabler/icons-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';

export function DashboardLoadingSkeleton({ label = 'Loading server diagnostics' }: { label?: string } = {}) {
  return (
    <div
      className="space-y-6"
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-7 w-52" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
        <Skeleton className="h-8 w-28" />
      </div>
      <Skeleton className="h-14 w-full rounded-lg" />
      <div className="rounded-lg border border-border bg-card p-5 space-y-4">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    </div>
  );
}

export function EmptyGuildsState({
  isFixture,
  isRefreshing,
  onRefreshServers,
  onOpenAddToDiscord,
  account,
  lookupError,
  onLookup,
}: {
  isFixture: boolean;
  isRefreshing?: boolean;
  onRefreshServers?: () => void;
  onOpenAddToDiscord?: () => void;
  account?: string;
  lookupError?: string | null;
  onLookup?: (serverId: string) => void;
}) {
  return (
    <Empty className="border bg-card py-12">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <ServerOff aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle>No manageable Discord servers found</EmptyTitle>
        <EmptyDescription>
          {isFixture
            ? 'This simulated account does not have Owner, Administrator, or Manage Server access on any preview server.'
            : 'Discord did not return any servers where you hold Server Owner, Administrator, or Manage Server. This is separate from whether Intendant is installed yet.'}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="space-y-4">
        <p className="max-w-md text-sm font-normal leading-relaxed text-muted-foreground">
          {account ? 'Signed in as @' + account + '. ' : ''}If Intendant is already installed, look up the server by ID.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {onOpenAddToDiscord ? (
            <Button size="sm" onClick={onOpenAddToDiscord}>
              <Plus className="size-3.5" aria-hidden="true" />
              <span>Add to Discord</span>
            </Button>
          ) : null}
          {onRefreshServers && !isFixture ? (
            <Button
              variant="outline"
              size="sm"
              onClick={onRefreshServers}
              disabled={isRefreshing}
            >
              <RefreshCw
                className={`size-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{isRefreshing ? 'Refreshing servers...' : 'Refresh servers'}</span>
            </Button>
          ) : null}
        </div>
        {onLookup && !isFixture ? (
          <form className="w-full max-w-sm space-y-2 text-left" onSubmit={(event) => {
            event.preventDefault();
            const serverId = new FormData(event.currentTarget).get('serverId');
            if (typeof serverId === 'string') onLookup(serverId.trim());
          }}>
            <label htmlFor="server-lookup" className="text-sm font-medium">Discord server ID</label>
            <div className="flex flex-wrap gap-2 sm:flex-nowrap">
              <Input id="server-lookup" name="serverId" inputMode="numeric" pattern="[0-9]{17,20}" required />
              <Button variant="outline" type="submit" disabled={isRefreshing}>Find server</Button>
            </div>
            <p className="text-sm text-muted-foreground">With Developer Mode enabled in Discord, right-click the server and select Copy Server ID.</p>
            {lookupError ? <p role="alert" className="text-sm text-destructive">{lookupError}</p> : null}
          </form>
        ) : null}
      </EmptyContent>
    </Empty>
  );
}

export function AccessDeniedState({
  serverLabel,
  message,
  onRefreshServers,
}: {
  serverLabel?: string;
  message: string;
  onRefreshServers?: () => void;
}) {
  return (
    <Empty className="border bg-card py-12">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Lock aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle>
          {serverLabel
            ? `Access revoked or missing for ${serverLabel}`
            : 'Server access denied'}
        </EmptyTitle>
        <EmptyDescription>{message}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="space-y-3">
        <p className="max-w-md text-sm font-normal leading-relaxed text-muted-foreground">
          Settings, permission checks, and audit history are withheld whenever current server authority cannot be verified.
        </p>
        {onRefreshServers ? (
          <Button variant="outline" size="sm" onClick={onRefreshServers}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span>Refresh servers</span>
          </Button>
        ) : null}
      </EmptyContent>
    </Empty>
  );
}

export function DegradedUnavailableState({
  message,
  lastChecked,
  isFixture,
  onRetry,
}: {
  message: string;
  lastChecked?: string | null;
  isFixture: boolean;
  onRetry?: () => void;
}) {
  return (
    <Alert className="bg-card">
      <WifiOff className="size-4" aria-hidden="true" />
      <AlertTitle className="text-[17px] leading-[1.35] font-semibold">
        Server verification unavailable
      </AlertTitle>
      <AlertDescription className="mt-2 space-y-3 text-sm font-normal leading-relaxed text-muted-foreground">
        <p>{message}</p>
        {lastChecked ? (
          <p className="font-sans text-sm tabular-nums text-foreground">
            {isFixture ? 'Simulated last check:' : 'Last checked:'} {lastChecked}
          </p>
        ) : null}
        {onRetry && !isFixture ? (
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span>Retry check</span>
          </Button>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

export function LiveSignInScreen({
  configured,
  signInUrl,
  onOpenAddToDiscord,
}: {
  configured: boolean;
  signInUrl: string | null;
  onOpenAddToDiscord?: () => void;
}) {
  return (
    <div className="mx-auto max-w-md py-12">
      <Card>
        <CardHeader className="space-y-2">
          <CardTitle className="text-[28px] leading-[1.2] font-semibold">
            Sign in to Intendant
          </CardTitle>
          <CardDescription className="text-sm font-normal leading-relaxed">
            Connect your Discord account to inspect installation status, permissions, and audit history for servers you manage.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2.5">
            {configured && signInUrl ? (
              <Button asChild className="w-full text-sm font-medium">
                <a href={signInUrl}>
                  <LogIn className="size-4" aria-hidden="true" />
                  <span>Continue with Discord</span>
                </a>
              </Button>
            ) : (
              <Alert>
                <AlertTitle className="text-[17px] leading-[1.35] font-semibold">
                  Discord sign-in is not configured yet
                </AlertTitle>
                <AlertDescription className="mt-1 text-sm font-normal leading-relaxed text-muted-foreground">
                  This environment is missing Discord OAuth variables (<code className="font-mono text-[13px]">DISCORD_CLIENT_ID</code>, <code className="font-mono text-[13px]">DISCORD_CLIENT_SECRET</code>, <code className="font-mono text-[13px]">DISCORD_REDIRECT_URI</code>, <code className="font-mono text-[13px]">SESSION_SECRET</code>, and <code className="font-mono text-[13px]">TOKEN_ENCRYPTION_KEY</code>).
                </AlertDescription>
              </Alert>
            )}

            {onOpenAddToDiscord ? (
              <Button
                type="button"
                variant="outline"
                className="w-full text-sm font-medium"
                onClick={onOpenAddToDiscord}
              >
                <Plus className="size-4" aria-hidden="true" />
                <span>Add to Discord</span>
              </Button>
            ) : null}
          </div>

          <div className="space-y-2 text-sm font-normal leading-relaxed text-muted-foreground">
            <p>
              Sign-in requests <code className="font-mono text-[13px]">identify</code> and{' '}
              <code className="font-mono text-[13px]">guilds</code> scopes only. Adding the bot to a server uses Discord’s Guild Install flow separately.
            </p>
            <p className="text-[13px]">
              Developer Portal note: <span className="font-medium text-foreground">Guild Install</span> must be enabled (and <span className="font-medium text-foreground">Public Bot</span> enabled if other server managers will install Intendant).
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function NotFoundRouteState({
  title = 'Page not found',
  description = 'That dashboard path or record does not exist, or does not belong to the selected server.',
  onBackToOverview,
}: {
  title?: string;
  description?: string;
  onBackToOverview: () => void;
}) {
  return (
    <Empty className="border bg-card py-12">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Compass aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button size="sm" onClick={onBackToOverview}>
          Return to server overview
        </Button>
      </EmptyContent>
    </Empty>
  );
}
