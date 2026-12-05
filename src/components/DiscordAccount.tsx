import type { SessionUser } from '../../shared/types';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';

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
        <div className="h-14 overflow-hidden bg-muted" style={accent ? { backgroundColor: accent } : undefined} aria-hidden="true">
          {banner ? <img src={banner} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" draggable={false} onError={(event) => { event.currentTarget.hidden = true; }} /> : null}
        </div>
      ) : null}
      <div className={cn('flex min-w-0 items-center gap-2 px-1.5 pb-1', (banner || accent) ? 'pt-2' : 'pt-1')}>
        <DiscordAccountAvatar user={user} large />
        <div className="min-w-0 space-y-0.5">
          <p className="truncate text-sm font-medium text-foreground">{user.globalName ?? user.username}</p>
          <p className="select-text truncate font-mono text-xs text-muted-foreground">@{user.username}</p>
        </div>
      </div>
    </div>
  );
}
