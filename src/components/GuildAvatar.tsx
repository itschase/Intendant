import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';

interface GuildAvatarProps {
  name: string;
  guildId: string;
  iconHash: string | null;
  size?: 'sm' | 'md';
  className?: string;
}

export function GuildAvatar({ name, guildId, iconHash, size = 'md', className }: GuildAvatarProps) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'S';
  const iconUrl = /^\d{17,20}$/.test(guildId) && iconHash && /^(?:a_)?[a-f0-9]{32}$/i.test(iconHash)
    ? `https://cdn.discordapp.com/icons/${guildId}/${iconHash}.webp?size=64`
    : null;

  return (
    <Avatar
      aria-hidden="true"
      size={size === 'sm' ? 'sm' : 'default'}
      className={cn('rounded-md after:rounded-md', className)}
    >
      {iconUrl && <AvatarImage src={iconUrl} alt="" className="rounded-md" referrerPolicy="no-referrer" />}
      <AvatarFallback className="rounded-md font-semibold">{initials}</AvatarFallback>
    </Avatar>
  );
}
