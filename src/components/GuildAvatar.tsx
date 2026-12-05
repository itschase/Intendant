import type { AppearanceAvatarFrame } from '../../shared/types';
import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';

interface GuildAvatarProps {
  name: string;
  guildId: string;
  iconHash: string | null;
  size?: 'sm' | 'md' | 'lg';
  frame?: AppearanceAvatarFrame;
  className?: string;
}

export function buildDiscordGuildIconUrl(
  guildId: string,
  iconHash: string | null | undefined,
  size = 128,
): string | null {
  if (!/^\d{17,20}$/.test(guildId) || !iconHash || !/^(?:a_)?[a-f0-9]{16,64}$/i.test(iconHash)) {
    return null;
  }
  const ext = iconHash.startsWith('a_') ? 'gif' : 'webp';
  return `https://cdn.discordapp.com/icons/${guildId}/${iconHash}.${ext}?size=${size}`;
}

export function buildDiscordGuildBannerUrl(
  guildId: string,
  bannerHash: string | null | undefined,
  size = 600,
): string | null {
  if (!/^\d{17,20}$/.test(guildId) || !bannerHash || !/^(?:a_)?[a-f0-9]{16,64}$/i.test(bannerHash)) {
    return null;
  }
  const ext = bannerHash.startsWith('a_') ? 'gif' : 'webp';
  return `https://cdn.discordapp.com/banners/${guildId}/${bannerHash}.${ext}?size=${size}`;
}

export function GuildAvatar({
  name,
  guildId,
  iconHash,
  size = 'md',
  frame = 'rounded',
  className,
}: GuildAvatarProps) {
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'S';

  const iconUrl = buildDiscordGuildIconUrl(guildId, iconHash, size === 'lg' ? 128 : 64);

  const sizeClass =
    size === 'sm' ? 'size-6' : size === 'lg' ? 'size-12' : 'size-8';
  const frameClass =
    frame === 'square_bordered'
      ? 'rounded-sm border border-border after:rounded-sm'
      : frame === 'ring_subtle'
        ? 'rounded-full ring-2 ring-border after:rounded-full'
        : 'rounded-md after:rounded-md';

  return (
    <Avatar
      aria-hidden="true"
      size={size === 'sm' ? 'sm' : size === 'lg' ? 'lg' : 'default'}
      className={cn(sizeClass, frameClass, className)}
    >
      {iconUrl && (
        <AvatarImage
          src={iconUrl}
          alt=""
          className={frame === 'ring_subtle' ? 'rounded-full' : frame === 'square_bordered' ? 'rounded-sm' : 'rounded-md'}
          referrerPolicy="no-referrer"
        />
      )}
      <AvatarFallback
        className={cn(
          'font-semibold',
          frame === 'ring_subtle'
            ? 'rounded-full'
            : frame === 'square_bordered'
              ? 'rounded-sm'
              : 'rounded-md',
        )}
      >
        {initials}
      </AvatarFallback>
    </Avatar>
  );
}
