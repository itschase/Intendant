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
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';

export function DashboardLoadingSkeleton() {
  return (
    <div
      className="space-y-6"
      role="status"
      aria-live="polite"
      aria-label="Loading server diagnostics"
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

export function EmptyGuildsState({ isFixture }: { isFixture: boolean }) {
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
            : 'Intendant only shows servers where you currently hold Server Owner, Administrator, or Manage Server permissions.'}
        </EmptyDescription>
      </EmptyHeader>
      <p className="max-w-md text-sm font-normal leading-relaxed text-muted-foreground">
        Next step: verify your role in Discord on a server you manage, then sign out and back in.
      </p>
    </Empty>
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
      <p className="max-w-md text-sm font-normal leading-relaxed text-muted-foreground">
        Settings, permission checks, and audit history are withheld whenever current server authority cannot be verified.
      </p>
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
}: {
  configured: boolean;
  signInUrl: string | null;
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
          {configured && signInUrl ? (
            <>
              <Button asChild className="w-full text-sm font-medium">
                <a href={signInUrl}>
                  <LogIn className="size-4" aria-hidden="true" />
                  <span>Continue with Discord</span>
                </a>
              </Button>
              <p className="text-sm font-normal leading-relaxed text-muted-foreground">
                Requests <code className="font-mono text-[13px]">identify</code> and{' '}
                <code className="font-mono text-[13px]">guilds</code> scopes only. Intendant verifies your server roles directly with Discord before showing server data.
              </p>
            </>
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
        </CardContent>
      </Card>
    </div>
  );
}
