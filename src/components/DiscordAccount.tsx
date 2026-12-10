import {
  IconGlobe as Globe,
  IconLayoutDashboard as LayoutDashboard,
  IconLogout as LogOut,
  IconMoon as Moon,
  IconShieldCheck as ShieldCheck,
  IconSun as Sun,
} from '@tabler/icons-react';
import type { SiteAccessStatusSnapshot } from '../../shared/site-access';
import type { SessionUser } from '../../shared/types';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

const safeId = /^\d{17,20}$/;
const safeHash = /^(?:a_)?[a-f0-9]{16,64}$/i;

function userImage(user: SessionUser, kind: 'avatars' | 'banners', hash: string | null | undefined, size: number) {
  if (!safeId.test(user.id) || !hash || !safeHash.test(hash)) return undefined;
  return 'https://cdn.discordapp.com/' + kind + '/' + user.id + '/' + hash + '.' + (hash.startsWith('a_') ? 'gif' : 'webp') + '?size=' + size;
}

export function DiscordAccountAvatar({ user, large = false }: { user: SessionUser; large?: boolean }) {
  const decoration = user.avatarDecorationAsset;
  const decorationUrl = decoration && /^[A-Za-z0-9_]{1,128}$/.test(decoration)
    ? 'https://cdn.discordapp.com/avatar-decoration-presets/' + decoration + '.png?size=128'
    : undefined;
  const initials = (user.globalName ?? user.username).trim().split(/\s+/).slice(0, 2)
    .map((word) => word.at(0)?.toUpperCase() ?? '').join('') || 'D';
  return (
    <span className="relative inline-flex shrink-0 select-none" aria-hidden="true">
      <Avatar size={large ? 'lg' : 'sm'}>
        <AvatarImage alt="" src={userImage(user, 'avatars', user.avatarHash, large ? 128 : 64)} referrerPolicy="no-referrer" />
        <AvatarFallback>{initials}</AvatarFallback>
      </Avatar>
      {decorationUrl ? <img className="pointer-events-none absolute -inset-[15%] z-10 h-[130%] max-w-none w-[130%]" src={decorationUrl} alt="" draggable={false} referrerPolicy="no-referrer" /> : null}
    </span>
  );
}

export function DiscordAccountProfile({ user }: { user: SessionUser }) {
  const banner = userImage(user, 'banners', user.bannerHash, 512);
  const accent = typeof user.accentColor === 'number' && Number.isInteger(user.accentColor)
    && user.accentColor >= 0 && user.accentColor <= 0xffffff
    ? '#' + user.accentColor.toString(16).padStart(6, '0')
    : undefined;
  return (
    <div className="min-w-0">
      {(banner || accent) ? (
        <div className="relative aspect-[5/2] w-full overflow-hidden bg-muted" style={accent ? { backgroundColor: accent } : undefined} aria-hidden="true" data-account-banner>
          {banner ? (
            <img src={banner} alt="" width={600} height={240} className="absolute inset-0 h-full w-full object-cover object-center"
              referrerPolicy="no-referrer" draggable={false}
              onError={(event) => { event.currentTarget.hidden = true; }} />
          ) : null}
        </div>
      ) : null}
      <div className="flex min-w-0 items-center gap-2.5 px-3 py-3">
        <DiscordAccountAvatar user={user} large />
        <div className="min-w-0 space-y-0.5">
          <p className="truncate text-sm font-medium text-foreground">{user.globalName ?? user.username}</p>
          <p className="select-text truncate font-mono text-xs text-muted-foreground">@{user.username}</p>
        </div>
      </div>
    </div>
  );
}

export interface DiscordAccountMenuProps {
  user: SessionUser;
  access?: SiteAccessStatusSnapshot | null;
  pendingReviewCount?: number | null;
  theme?: 'dark' | 'light';
  isFixture?: boolean;
  onMenuOpen?: () => void;
  onNavigate?: (path: string) => void;
  onToggleTheme?: () => void;
  onSignOut?: () => void;
}

export function DiscordAccountMenu({
  user,
  access,
  pendingReviewCount,
  theme,
  isFixture,
  onMenuOpen,
  onNavigate,
  onToggleTheme,
  onSignOut,
}: DiscordAccountMenuProps) {
  const isMaster = Boolean(access?.isMaster);
  const canOpenDashboard = isMaster || access?.allowed !== false;
  const resolvedPending = pendingReviewCount ?? access?.pendingCount ?? 0;

  return (
    <DropdownMenu modal={false} onOpenChange={(open) => { if (open) onMenuOpen?.(); }}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="default"
          aria-label={`Account menu for ${user.globalName ?? user.username}`}
          className="h-9 min-w-9 max-w-36 border border-border/60 bg-card/70 px-2 transition-colors hover:bg-accent sm:max-w-48"
        >
          <DiscordAccountAvatar user={user} />
          <span className="sr-only sm:not-sr-only sm:truncate">
            {user.globalName ?? user.username}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={8}
        collisionPadding={8}
        className="w-72 max-w-[calc(100vw-1rem)] border border-border bg-popover p-0 shadow-xl ring-0"
      >
        <DropdownMenuLabel className="p-0 font-normal">
          <DiscordAccountProfile user={user} />
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="mx-0 my-0" />
        <div className="p-1.5 space-y-0.5">
          {onNavigate && canOpenDashboard ? (
            <DropdownMenuItem onSelect={() => onNavigate('/app')}>
              <LayoutDashboard className="size-4" aria-hidden="true" />
              <span>Dashboard</span>
            </DropdownMenuItem>
          ) : null}
          {onNavigate ? (
            <DropdownMenuItem onSelect={() => onNavigate('/')}>
              <Globe className="size-4" aria-hidden="true" />
              <span>Public website</span>
            </DropdownMenuItem>
          ) : null}
          {isMaster && onNavigate ? (
            <DropdownMenuItem
              onSelect={() => onNavigate('/admin/access/applications')}
              className="justify-between"
            >
              <span className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-emerald-400" aria-hidden="true" />
                <span>Site administration</span>
              </span>
              {resolvedPending > 0 ? (
                <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] font-medium text-zinc-100 tabular-nums">
                  {resolvedPending}
                </span>
              ) : null}
            </DropdownMenuItem>
          ) : null}
          {onToggleTheme && theme ? (
            <DropdownMenuItem onSelect={() => onToggleTheme()}>
              {theme === 'dark' ? <Sun className="size-4" aria-hidden="true" /> : <Moon className="size-4" aria-hidden="true" />}
              <span>{theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}</span>
            </DropdownMenuItem>
          ) : null}
        </div>
        <DropdownMenuSeparator className="mx-0 my-0" />
        <div className="p-1.5">
          {isFixture ? (
            <DropdownMenuItem disabled>
              Sign out (disabled in demo)
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => onSignOut?.()}>
              <LogOut className="size-4" aria-hidden="true" />
              <span>Sign out or switch account</span>
            </DropdownMenuItem>
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
