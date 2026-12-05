import { IconExternalLink as ExternalLink, IconRefresh as RefreshCw } from '@tabler/icons-react';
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
              ? 'Opens Discord’s consent screen locked to this server in a new tab. Intendant requires Administrator to manage this server.'
              : 'Opens Discord’s server picker in a new tab so you can choose any server you manage. Intendant requires Administrator.'}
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
              <Skeleton className="h-24 w-full rounded-lg" />
            </div>
          ) : (
            <div className="space-y-3">
              {/* Option 1: Add to Discord */}
              <div className="rounded-lg border border-border bg-muted/25 p-4 space-y-3">
                <p className="text-sm font-normal leading-relaxed text-muted-foreground">
                  Intendant requires Administrator permissions. Discord role hierarchy still applies.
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
                      <span>Add to Discord</span>
                      <ExternalLink className="size-3.5" aria-hidden="true" />
                    </a>
                  </Button>
                ) : (
                  <Button size="sm" disabled className="w-full sm:w-auto">
                    <span>Add to Discord</span>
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

        </div>
      </DialogContent>
    </Dialog>
  );
}
