import { Lock, LogIn, RefreshCw, ServerOff, WifiOff } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export function DashboardLoadingSkeleton() {
  return (
    <div
      className="space-y-6"
      role="status"
      aria-live="polite"
      aria-label="Loading server diagnostics"
    >
      <div className="space-y-2">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <Skeleton className="h-24 w-full rounded-lg" />
      <Card>
        <CardHeader className="pb-3">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </CardHeader>
        <CardContent className="space-y-4">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </CardContent>
      </Card>
    </div>
  );
}

export function EmptyGuildsState({ isFixture }: { isFixture: boolean }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2 text-muted-foreground">
          <ServerOff className="size-4" aria-hidden="true" />
          <span className="text-xs font-medium">No eligible servers</span>
        </div>
        <CardTitle className="text-lg font-semibold">
          No manageable Discord servers found
        </CardTitle>
        <CardDescription>
          {isFixture
            ? 'This simulated account has no servers where it holds Owner, Administrator, or Manage Server authority.'
            : 'Intendant only displays Discord servers where you currently hold Server Owner, Administrator, or Manage Server authority.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground space-y-2">
        <p>
          Next step: verify your role in Discord on a test server you administer, then sign out and back in or select another server.
        </p>
      </CardContent>
    </Card>
  );
}

export function AccessDeniedState({
  serverLabel,
  message,
}: {
  serverLabel?: string;
  message: string;
}) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2 text-[var(--status-danger-fg)]">
          <Lock className="size-4" aria-hidden="true" />
          <span className="text-xs font-medium">Access denied</span>
        </div>
        <CardTitle className="text-lg font-semibold">
          {serverLabel
            ? `Authority revoked or missing for ${serverLabel}`
            : 'Server access denied'}
        </CardTitle>
        <CardDescription>{message}</CardDescription>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">
        Intendant withholds settings, bot details, and audit history whenever current server authority cannot be verified.
      </CardContent>
    </Card>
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
      <AlertTitle className="text-sm font-medium">
        Discord authority or bot check unavailable
      </AlertTitle>
      <AlertDescription className="mt-2 space-y-3 text-sm text-muted-foreground">
        <p>{message}</p>
        {lastChecked ? (
          <p className="font-mono text-xs tabular-nums">
            {isFixture ? 'Simulated last check:' : 'Last checked:'} {lastChecked}
          </p>
        ) : null}
        {onRetry && !isFixture ? (
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span>Retry verification</span>
          </Button>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

export function LiveSignInScreen({
  configured,
  signInUrl,
}: {
  configured: boolean;
  signInUrl: string | null;
}) {
  return (
    <div className="mx-auto max-w-lg py-10">
      <Card>
        <CardHeader>
          <CardTitle className="text-xl font-semibold">
            Sign in to Intendant
          </CardTitle>
          <CardDescription>
            Phase 0 connects to Discord with minimal <code className="font-mono text-xs">identify</code> and <code className="font-mono text-xs">guilds</code> scopes to verify which servers you currently manage.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {configured && signInUrl ? (
            <Button asChild className="w-full sm:w-auto">
              <a href={signInUrl}>
                <LogIn className="size-4" aria-hidden="true" />
                <span>Sign in with Discord</span>
              </a>
            </Button>
          ) : (
            <Alert>
              <AlertTitle className="text-sm font-medium">
                Staging environment not yet configured
              </AlertTitle>
              <AlertDescription className="mt-1 text-xs text-muted-foreground leading-relaxed">
                This Worker runtime does not have Discord OAuth credentials configured yet (fail-closed default). Configure <code className="font-mono">DISCORD_CLIENT_ID</code>, <code className="font-mono">DISCORD_CLIENT_SECRET</code>, <code className="font-mono">DISCORD_REDIRECT_URI</code>, <code className="font-mono">SESSION_SECRET</code>, and <code className="font-mono">TOKEN_ENCRYPTION_KEY</code> in Cloudflare Secrets or <code className="font-mono">.dev.vars</code> to enable sign-in.
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
