import { useEffect, useId, useRef, useState } from 'react';
import { IconBrandGithub, IconBrandKick, IconBrandDiscord, IconBrandYoutube, IconBrandTwitch, IconBrandInstagram, IconBrandTiktok, IconBrandX, IconBrandBluesky, IconBrandFacebook, IconBrandSnapchat, IconLink, IconChevronDown } from '@tabler/icons-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { normalizeOwnerLinks, ownerDecorationUrl, safeOwnerHttps, type SiteOwnerPublicProfile } from '../../shared/site-access';

const socialIcons = {
  GitHub: IconBrandGithub, Discord: IconBrandDiscord, YouTube: IconBrandYoutube, Twitch: IconBrandTwitch,
  Instagram: IconBrandInstagram, TikTok: IconBrandTiktok, X: IconBrandX, Bluesky: IconBrandBluesky,
  Facebook: IconBrandFacebook, Snapchat: IconBrandSnapchat, Kick: IconBrandKick, Website: IconLink,
};

export function OwnerProfileCard({ profile, roleLabel, bio }: {
  profile: SiteOwnerPublicProfile; roleLabel: string; bio: string | null;
}) {
  const [open, setOpen] = useState(false);
  const pinned = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTimer = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const cardTitle = useId();
  const photo = safeOwnerHttps(profile.avatarUrl) ?? undefined;
  const banner = safeOwnerHttps(profile.bannerUrl);
  const decoration = ownerDecorationUrl(profile.avatarDecorationAsset);
  const links = normalizeOwnerLinks(profile.socialLinks);
  const profileUrl = safeOwnerHttps(profile.profileUrl);
  const initials = (profile.displayName || profile.username).trim().split(/\s+/).slice(0, 2).map(s => s[0]?.toUpperCase()).join('') || 'I';
  const accent = profile.accentColorHex && /^#[a-f0-9]{6}$/i.test(profile.accentColorHex) ? profile.accentColorHex : '#27272a';
  const avatar = (large: boolean) => (
    <span className={large ? 'relative inline-flex size-16 shrink-0' : 'relative inline-flex size-10 shrink-0'} aria-hidden="true">
      <Avatar className="size-full ring-2 ring-card">
        <AvatarImage src={photo} alt="" referrerPolicy="no-referrer" />
        <AvatarFallback>{initials}</AvatarFallback>
      </Avatar>
      {decoration && <img src={decoration} alt="" draggable={false} referrerPolicy="no-referrer"
        className="pointer-events-none absolute -inset-[15%] z-10 size-[130%] max-w-none"
        onError={e => { e.currentTarget.hidden = true; }} />}
    </span>
  );
  return (
    <Popover open={open} onOpenChange={value => { clearTimer(); pinned.current = value; setOpen(value); }}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={'View ' + profile.displayName + ' profile'}
          onPointerEnter={e => {
            if (e.pointerType !== 'mouse') return;
            clearTimer();
            if (!open) timer.current = setTimeout(() => setOpen(true), 140);
          }}
          onPointerLeave={e => {
            if (e.pointerType !== 'mouse' || pinned.current) return;
            clearTimer();
            timer.current = setTimeout(() => setOpen(false), 200);
          }}
          onClick={e => {
            if (open && !pinned.current) { e.preventDefault(); pinned.current = true; clearTimer(); }
          }}
          className="flex max-w-full items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-left hover:bg-muted/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          {avatar(false)}
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-foreground">{profile.displayName}</span>
            <span className="block truncate text-xs text-muted-foreground">@{profile.username}</span>
          </span>
          <IconChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={4} aria-labelledby={cardTitle}
        className="block w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border p-0 motion-reduce:animate-none"
        onOpenAutoFocus={e => { if (!pinned.current) e.preventDefault(); }}
        onPointerEnter={clearTimer}
        onPointerLeave={e => {
          if (e.pointerType !== 'mouse' || pinned.current || e.currentTarget.contains(document.activeElement)) return;
          clearTimer();
          timer.current = setTimeout(() => setOpen(false), 200);
        }}>
        <div className="relative h-24 overflow-hidden bg-muted" style={{ backgroundColor: accent }} aria-hidden>
          {banner && <img src={banner} alt="" draggable={false} referrerPolicy="no-referrer" className="size-full object-cover"
            onError={e => { e.currentTarget.hidden = true; }} />}
        </div>
        <div className="px-4 pb-4">
          <div className="relative -mt-8 mb-3">{avatar(true)}</div>
          <h2 id={cardTitle} className="break-words text-base font-semibold">{profile.displayName}</h2>
          <p className="break-all text-xs text-muted-foreground">@{profile.username}</p>
          {roleLabel && <p className="mt-2 text-xs font-medium text-muted-foreground">{roleLabel}</p>}
          {bio && <p className="mt-2 break-words text-sm leading-relaxed text-foreground">{bio}</p>}
          {(links.length > 0 || profileUrl) && <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border pt-3">
            {links.map(({ platform, label, href }, index) => {
              const Icon = socialIcons[platform];
              return <a key={href + index} href={href} target="_blank" rel="noopener noreferrer"
                className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-md border border-border px-2 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
                <Icon className="size-4 shrink-0" aria-hidden /><span className="break-words">{label}</span>
              </a>;
            })}
            {profileUrl && <a href={profileUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center rounded-md border border-border px-2 text-xs hover:bg-muted">Profile</a>}
          </div>}
        </div>
      </PopoverContent>
    </Popover>
  );
}
