import { ExternalLink, RefreshCw, ShieldAlert, TriangleAlert } from 'lucide-react';
import type { InstallPermissionMode, InstallUrlsResponse } from '../../shared/types';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusBadge } from '@/components/StatusBadge';
import { isSafeDiscordAuthorizeUrl } from '@/lib/discord-urls';

interface AddToDiscordDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetGuild: { id: string; name: string } | null;
  installUrls: InstallUrlsResponse | null;
  loading: boolean;
  error: string | null;
  isFixture: boolean;
  awaitingReturn: boolean;
  onRetryLoad: () => void;
  onInviteOpened: (mode: InstallPermissionMode, guildId: string | null) => void;
  onRecheckNow?: () => void;
}

export function AddToDiscordDialog({
  open,
  onOpenChange,
  targetGuild,
  installUrls,
  loading,
  error,
  isFixture,
  awaitingReturn,
  onRetryLoad,
  onInviteOpened,
  onRecheckNow,
}: AddToDiscordDialogProps) {
  const safeAdminUrl =
    installUrls?.canGenerateInvite && isSafeDiscordAuthorizeUrl(installUrls.adminUrl)
      ? installUrls.adminUrl
      : null;
  const safeLimitedUrl =
    installUrls?.canGenerateInvite && isSafeDiscordAuthorizeUrl(installUrls.limitedUrl)
      ? installUrls.limitedUrl
      : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90svh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {targetGuild
              ? `Invite Intendant to ${targetGuild.name}`
              : 'Add Intendant to Discord'}
          </DialogTitle>
          <DialogDescription>
            {targetGuild
              ? 'Opens Discord’s consent screen locked to this server in a new tab. Choose the permission level you want to grant.'
              : 'Opens Discord’s server picker in a new tab so you can choose any server you manage—no server needs to be selected first.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {error ? (
            <Alert variant="destructive">
              <AlertTitle className="text-sm font-medium">
                Could not prepare Discord invite link
              </AlertTitle>
              <AlertDescription className="mt-1 space-y-2.5 text-sm">
                <p>{error}</p>
                <Button variant="outline" size="sm" onClick={onRetryLoad}>
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  <span>Try again</span>
                </Button>
              </AlertDescription>
            </Alert>
          ) : loading ? (
            <div className="space-y-3" role="status" aria-label="Preparing invite links">
              <Skeleton className="h-28 w-full rounded-lg" />
              <Skeleton className="h-28 w-full rounded-lg" />
            </div>
          ) : (
            <div className="space-y-3">
              {/* Option 1: Install with Administrator */}
              <div className="rounded-lg border border-border bg-muted/25 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium text-foreground">
                    Install with Administrator
                  </span>
                  <StatusBadge tone="warning" label="Broad access" />
                </div>
                <p className="text-sm font-normal leading-relaxed text-muted-foreground">
                  Grants <code className="font-mono text-[13px]">Administrator</code> (
                  <code className="font-mono text-[13px]">permissions=8</code>) across the server. Discord’s role hierarchy still applies above Intendant’s highest role, and it never grants dashboard access to server members.
                </p>
                {safeAdminUrl ? (
                  <Button asChild size="sm" className="w-full sm:w-auto">
                    <a
                      href={safeAdminUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        onInviteOpened('admin', targetGuild?.id ?? null)
                      }
                    >
                      <span>Install with Administrator</span>
                      <ExternalLink className="size-3.5" aria-hidden="true" />
                    </a>
                  </Button>
                ) : (
                  <Button size="sm" disabled className="w-full sm:w-auto">
                    <span>Install with Administrator</span>
                  </Button>
                )}
              </div>

              {/* Option 2: Install with limited permissions */}
              <div className="rounded-lg border border-border bg-muted/25 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium text-foreground">
                    Install with limited permissions
                  </span>
                  <StatusBadge tone="success" label="Minimal" />
                </div>
                <p className="text-sm font-normal leading-relaxed text-muted-foreground">
                  Requests <code className="font-mono text-[13px]">View Channel</code> and slash commands only (
                  <code className="font-mono text-[13px]">permissions=1024</code>, no Administrator). Use this if your server prefers granting extra permissions manually later.
                </p>
                {safeLimitedUrl ? (
                  <Button
                    asChild
                    size="sm"
                    variant="outline"
                    className="w-full sm:w-auto"
                  >
                    <a
                      href={safeLimitedUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        onInviteOpened('limited', targetGuild?.id ?? null)
                      }
                    >
                      <span>Install with limited permissions</span>
                      <ExternalLink className="size-3.5" aria-hidden="true" />
                    </a>
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled
                    className="w-full sm:w-auto"
                  >
                    <span>Install with limited permissions</span>
                  </Button>
                )}
              </div>

              {!installUrls?.canGenerateInvite && installUrls?.note ? (
                <p className="text-sm font-normal leading-relaxed text-muted-foreground">
                  {installUrls.note}
                </p>
              ) : null}
            </div>
          )}

          {awaitingReturn ? (
            <Alert className="bg-card">
              <RefreshCw className="size-4" aria-hidden="true" />
              <AlertTitle className="text-sm font-medium">
                Waiting for Discord confirmation
              </AlertTitle>
              <AlertDescription className="mt-1 space-y-2.5 text-sm font-normal leading-relaxed text-muted-foreground">
                <p>
                  Discord opened in a new tab. Clicking or canceling the invite does not mark Intendant installed—when you return, Intendant refreshes your servers and checks live bot status.
                </p>
                {onRecheckNow && !isFixture ? (
                  <Button variant="outline" size="sm" onClick={onRecheckNow}>
                    <RefreshCw className="size-3.5" aria-hidden="true" />
                    <span>Refresh servers &amp; recheck</span>
                  </Button>
                ) : null}
              </AlertDescription>
            </Alert>
          ) : null}

          <Alert className="bg-card">
            {installUrls?.configured === false && !isFixture ? (
              <TriangleAlert className="size-4" aria-hidden="true" />
            ) : (
              <ShieldAlert className="size-4" aria-hidden="true" />
            )}
            <AlertTitle className="text-sm font-medium">
              Discord Developer Portal requirements
            </AlertTitle>
            <AlertDescription className="mt-1 space-y-1.5 text-sm font-normal leading-relaxed text-muted-foreground">
              <p>
                Intendant cannot check your Discord app portal settings automatically. Verify these before inviting:
              </p>
              <ul className="list-disc pl-4 space-y-1">
                <li>
                  <span className="font-medium text-foreground">Guild Install</span> must be enabled under Installation (<code className="font-mono text-[13px]">integration_type=0</code>).
                </li>
                <li>
                  <span className="font-medium text-foreground">Public Bot</span> must be enabled under Bot if other server managers should be able to install it.
                </li>
              </ul>
            </AlertDescription>
          </Alert>
        </div>
      </DialogContent>
    </Dialog>
  );
}
