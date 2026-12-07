import type { ComponentsV2Block, EmbedMessageDraft } from './types';

const hosts = {
  youtube: ['youtube.com', 'youtu.be'],
  twitch: ['twitch.tv'],
  kick: ['kick.com'],
  tiktok: ['tiktok.com'],
  instagram: ['instagram.com'],
  bluesky: ['bsky.app'],
  github: ['github.com'],
  facebook: ['facebook.com', 'fb.watch'],
  x: ['x.com', 'twitter.com'],
  other: [],
} as const;

export const CONTENT_BUNDLE_PLATFORM_LABELS = {
  youtube: 'YouTube', twitch: 'Twitch', kick: 'Kick', tiktok: 'TikTok', instagram: 'Instagram',
  bluesky: 'Bluesky', github: 'GitHub', facebook: 'Facebook', x: 'X', other: 'Other',
} as const satisfies Record<keyof typeof hosts, string>;

export type ContentBundlePlatform = keyof typeof hosts;
export type ContentBundleLink = { id: string; platform: ContentBundlePlatform; label: string; url: string };
export interface ContentBundleDraft {
  title: string;
  description: string;
  primaryId: string;
  links: ContentBundleLink[];
}
export interface ContentBundle extends ContentBundleDraft {
  id: string;
  version: number;
  updatedAt: string;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isLinkId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(value);

export function parseContentBundleLink(value: unknown): ContentBundleLink | null {
  if (!isObject(value) || !isLinkId(value.id) || typeof value.platform !== 'string' ||
      !Object.hasOwn(hosts, value.platform) || typeof value.label !== 'string' || typeof value.url !== 'string') return null;
  const platform = value.platform as ContentBundlePlatform;
  const label = value.label.trim();
  const rawUrl = value.url.trim();
  if (!label || label.length > 42 || !rawUrl || rawUrl.length > 500) return null;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !url.hostname.includes('.') || (/(^|\.)discord(app)?\.com$/i.test(url.hostname) && /\/api(?:\/v\d+)?\/webhooks\//i.test(url.pathname))) return null;
  const allowedHosts: readonly string[] = hosts[platform];
  if (allowedHosts.length && !allowedHosts.some((host) => url.hostname === host || url.hostname.endsWith('.' + host))) return null;
  if (url.href.length > 512) return null;
  return { id: value.id, platform, label, url: url.href };
}

export function parseContentBundleDraft(value: unknown): ContentBundleDraft | null {
  if (!isObject(value) || typeof value.title !== 'string' ||
      (value.description != null && typeof value.description !== 'string') ||
      !isLinkId(value.primaryId) || !Array.isArray(value.links) || value.links.length < 2 || value.links.length > 6) return null;
  const title = value.title.trim();
  const description = typeof value.description === 'string' ? value.description.trim() : '';
  if (!title || title.length > 100 || description.length > 700) return null;

  const links: ContentBundleLink[] = [];
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();
  for (const raw of value.links) {
    const link = parseContentBundleLink(raw);
    if (!link || seenIds.has(link.id) || seenUrls.has(link.url)) return null;
    seenIds.add(link.id);
    seenUrls.add(link.url);
    links.push(link);
  }
  return seenIds.has(value.primaryId) ? { title, description, primaryId: value.primaryId, links } : null;
}

function safeMarkdown(value: string): string {
  return value.replace(/[\\*_~`|<>[\]{}#]/g, '\\$&');
}

/** Preserves explicitly reviewed alternates; does not infer equivalence by title or call providers. */
export function buildContentBundleDraft(bundle: ContentBundleDraft): { messageMode: 'components_v2'; draft: EmbedMessageDraft } {
  const primary = bundle.links.find((link) => link.id === bundle.primaryId);
  if (!primary) throw new Error('Select a primary link.');
  const card = (link: ContentBundleLink, first: boolean): ComponentsV2Block => ({
    id: 'link-' + link.id,
    type: 'section',
    texts: [`**${CONTENT_BUNDLE_PLATFORM_LABELS[link.platform]}**\n${safeMarkdown(link.label)}`],
    accessory: { type: 'link_button', label: first ? 'Open primary' : 'Open link', url: link.url },
  });
  const blocks: ComponentsV2Block[] = [{
    id: 'bundle-title', type: 'text_display', content: '**' + safeMarkdown(bundle.title) + '**' +
      (bundle.description ? '\n' + safeMarkdown(bundle.description) : ''),
  }, card(primary, true), ...bundle.links.filter((link) => link.id !== primary.id).map((link) => card(link, false))];
  return {
    messageMode: 'components_v2',
    draft: { content: '', embeds: [], linkButtons: [], attachments: [], componentsV2: [{ id: 'bundle', type: 'container', blocks }] },
  };
}