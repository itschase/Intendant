import type { AppearanceAvatarFrame } from '../../shared/types';
import { cn } from '@/lib/utils';
import { buildDiscordGuildIconUrl } from '@/lib/discord-urls';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';

interface GuildAvatarProps {
  name: string;
  guildId: string;
  iconHash: string | null;
  size?: 'sm' | 'md' | 'lg';
  frame?: AppearanceAvatarFrame;
  className?: string;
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
