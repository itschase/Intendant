import { cn } from '@/lib/utils';

interface GuildAvatarProps {
  name: string;
  size?: 'sm' | 'md';
  className?: string;
}

export function GuildAvatar({ name, size = 'md', className }: GuildAvatarProps) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'S';

  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-md border border-border bg-secondary font-semibold text-secondary-foreground select-none',
        size === 'sm' ? 'size-6 text-[11px]' : 'size-8 text-xs',
        className,
      )}
    >
      {initials}
    </span>
  );
}
