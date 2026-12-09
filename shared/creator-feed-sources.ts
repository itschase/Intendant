export type CreatorFeedPlatform = 'YouTube' | 'TikTok' | 'Instagram' | 'Twitch' | 'Kick' | 'Facebook' | 'X' | 'Snapchat';

export interface CreatorFeedSource {
  platform: CreatorFeedPlatform;
  url: string;
  handle: string;
  automatic: boolean;
}

const youtubeId = /^UC[A-Za-z0-9_-]{22}$/;
const youtubeName = /^[\p{L}\p{N}\p{M}._\u00B7-]{1,60}$/u;
const youtubeTabs = new Set(['featured', 'videos', 'shorts', 'streams', 'playlists', 'community', 'posts', 'about', 'releases', 'live', 'channels']);
const InstagramReserved = new Set(['about', 'accounts', 'api', 'challenge', 'developer', 'direct', 'explore', 'legal', 'p', 'privacy', 'reel', 'reels', 'stories', 'tv']);

export function parseCreatorFeedSource(input: unknown): CreatorFeedSource | null {
  if (typeof input !== 'string' || input.length > 500 || /[\p{Cc}\s\\]/u.test(input.trim())) return null;
  try {
    const trimmed = input.trim();
    const domainOnlyUrl = /^(?:www\.|m\.)?(?:youtube\.com|tiktok\.com|instagram\.com|twitch\.tv|kick\.com|facebook\.com|x\.com|twitter\.com|snapchat\.com)\//i.test(trimmed);
    const url = new URL(domainOnlyUrl ? 'https://' + trimmed : trimmed);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const path = url.pathname.replace(/\/$/, '');
    if (/^(?:www\.|m\.)?youtube\.com$/.test(url.hostname)) {
      const segments = path.split('/');
      const suffix = (segments[1]?.startsWith('@') ? segments.length === 3 : segments.length === 4)
        && youtubeTabs.has(segments.at(-1) ?? '');
      const profilePath = suffix ? segments.slice(0, -1).join('/') : path;
      const id = /^\/channel\/([^/]+)$/.exec(profilePath)?.[1];
      if (id && youtubeId.test(id)) {
        return { platform: 'YouTube', url: 'https://www.youtube.com/channel/' + id, handle: id, automatic: true };
      }
      const legacy = /^\/(user|c)\/([^/]+)$/.exec(profilePath);
      if (legacy) {
        const name = decodeURIComponent(legacy[2]);
        if (!youtubeName.test(name)) return null;
        return { platform: 'YouTube', url: 'https://www.youtube.com/' + legacy[1] + '/' + encodeURIComponent(name), handle: name, automatic: true };
      }
      const handle = decodeURIComponent(/^\/@([^/]+)$/.exec(profilePath)?.[1] ?? '');
      if (!youtubeName.test(handle)) return null;
      return { platform: 'YouTube', url: 'https://www.youtube.com/@' + encodeURIComponent(handle), handle, automatic: true };
    }
    if (/^(?:www\.|m\.)?tiktok\.com$/.test(url.hostname)) {
      const handle = /^\/@([A-Za-z0-9._]{1,24})$/.exec(path)?.[1];
      if (!handle || handle.endsWith('.')) return null;
      return { platform: 'TikTok', url: 'https://www.tiktok.com/@' + handle.toLowerCase(), handle, automatic: false };
    }
    if (/^(?:www\.|m\.)?facebook\.com$/.test(url.hostname)) {
      const match = /^\/people\/([A-Za-z0-9._%-]{1,60})\/([1-9][0-9]{4,24})$/.exec(path);
      const friendly = /^\/p\/([A-Za-z0-9._%-]{1,60})-([1-9][0-9]{4,24})$/.exec(path);
      const numeric = path === '/profile.php' && url.searchParams.getAll('id').length === 1 ? url.searchParams.get('id') : null;
      const id = match?.[2] ?? friendly?.[2] ?? numeric;
      if (!id || !/^[1-9][0-9]{4,24}$/.test(id)) return null;
      return { platform: 'Facebook', url: 'https://www.facebook.com/profile.php?id=' + id, handle: match?.[1] ?? friendly?.[1] ?? id, automatic: false };
    }
    if (/^(?:www\.|m\.|mobile\.)?(?:x|twitter)\.com$/.test(url.hostname)) {
      const handle = /^\/([A-Za-z0-9_]{1,15})$/.exec(path)?.[1]?.toLowerCase();
      if (!handle || ['i', 'home', 'search', 'settings', 'explore', 'intent', 'login', 'signup', 'messages', 'notifications', 'compose'].includes(handle)) return null;
      return { platform: 'X', url: 'https://x.com/' + handle, handle, automatic: false };
    }
    if (/^(?:www\.)?snapchat\.com$/.test(url.hostname)) {
      const handle = /^\/(?:@|add\/)([A-Za-z0-9._-]{3,30})$/.exec(path)?.[1]?.toLowerCase();
      if (!handle) return null;
      return { platform: 'Snapchat', url: 'https://www.snapchat.com/@' + handle, handle, automatic: false };
    }
    if (/^(?:www\.)?instagram\.com$/.test(url.hostname)) {
      const handle = /^\/([A-Za-z0-9._]{1,30})$/.exec(path)?.[1];
      if (!handle || InstagramReserved.has(handle.toLowerCase()) || !/[A-Za-z0-9_]/.test(handle)) return null;
      return { platform: 'Instagram', url: 'https://www.instagram.com/' + handle.toLowerCase() + '/', handle: handle.toLowerCase(), automatic: true };
    }

    if (/^(?:www\.|m\.)?twitch\.tv$/.test(url.hostname)) {
      const handle = /^\/([A-Za-z0-9_]{1,25})(?:\/(?:videos|clips|about|schedule))?$/.exec(path)?.[1]?.toLowerCase();
      if (!handle || ['directory', 'downloads', 'drops', 'inventory', 'jobs', 'login', 'p', 'search', 'settings', 'signup', 'subscriptions', 'turbo', 'videos', 'wallet'].includes(handle)) return null;
      return { platform: 'Twitch', url: 'https://www.twitch.tv/' + handle, handle, automatic: true };
    }
    if (/^(?:www\.)?kick\.com$/.test(url.hostname)) {
      const handle = /^\/([A-Za-z0-9_]{1,32})(?:\/(?:videos|clips|about))?$/.exec(path)?.[1]?.toLowerCase();
      if (!handle || ['api', 'browse', 'categories', 'category', 'clips', 'community', 'dashboard', 'following', 'search', 'settings', 'terms', 'video', 'videos'].includes(handle)) return null;
      return { platform: 'Kick', url: 'https://kick.com/' + handle, handle, automatic: false };
    }
  } catch { /* Reject malformed or invalid profile URLs. */ }
  return null;
}

export function creatorFeedProviderHint(platform: Exclude<CreatorFeedPlatform, 'YouTube'>): string {
  switch (platform) {
    case 'TikTok': return 'TikTok recent videos require an approved TikTok app and permission from the creator. You can still link this profile.';
    case 'X':
    case 'Snapchat':
    case 'Facebook': return 'Public profile photo only. Posts are not imported.';
    case 'Instagram': return 'Instagram recent posts require a supported professional account and authorized Meta access. You can still link this profile.';
    case 'Twitch': return 'Twitch recent broadcasts need Twitch app credentials configured in Intendant. You can still link this profile.';
    case 'Kick': return 'Kick profile links are supported. Recent videos and clips are not connected.';
  }
}

export const supportsCreatorPublicAvatar = (platform: string) => platform === 'Instagram' || platform === 'Facebook' || platform === 'X' || platform === 'Snapchat';
