import {
  CONTENT_BUNDLE_PLATFORM_LABELS, parseContentBundleDraft, parseContentBundleLink,
  type ContentBundleDraft, type ContentBundleLink, type ContentBundlePlatform,
} from '../../shared/content-bundles';
import { creatorSectionHeading, visibleCreatorCards, type CreatorHub } from '../../shared/creator-hub';

export const MAX_CREATOR_SELECTION = 6;
const MAX_HANDOFF_CHARS = 8_000;
const HANDOFF_TTL = 30 * 60_000;
type Scope = { guildId: string; accountId?: string; isFixture?: boolean };
export type CreatorSelectionPost = { link: ContentBundleLink; title: string; account: string };
export type CreatorSelectionDraft = Omit<ContentBundleDraft, 'description'>;
type CreatorSelection = { id: string; created: number; draft: CreatorSelectionDraft };

const keyFor = ({ guildId, accountId, isFixture }: Scope) => {
  if (!/^\d{17,20}$/.test(guildId)) return null;
  if (!accountId || !/^[A-Za-z0-9_-]{1,64}$/.test(accountId)) return null;
  return 'intendant:creator-selection:' + (isFixture ? 'demo:' : 'live:') + accountId + ':' + guildId;
};
const cleanText = (text: string, limit: number) => text.replace(/\p{Cc}+/gu, ' ').trim().slice(0, limit).trim();
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export function creatorSelectionPosts(hub: CreatorHub): CreatorSelectionPost[] {
  const posts = new Map<string, CreatorSelectionPost>();
  for (const section of hub.sections) {
    for (const card of visibleCreatorCards(section)) {
      const hint = section.platform.trim().toLowerCase();
      const platform = (Object.hasOwn(CONTENT_BUNDLE_PLATFORM_LABELS, hint) ? hint : 'other') as ContentBundlePlatform;
      const input = { id: 'creator-' + posts.size, platform, label: cleanText(card.title, 42), url: card.url };
      const link = parseContentBundleLink(input) ?? parseContentBundleLink({ ...input, platform: 'other' });
      if (link && !posts.has(link.url)) {
        posts.set(link.url, { link, title: card.title, account: [section.platform, creatorSectionHeading(section)].filter(Boolean).join(' · ') });
      }
    }
  }
  return [...posts.values()];
}

function parseSelection(value: unknown): CreatorSelectionDraft | null {
  if (!isRecord(value) || typeof value.title !== 'string' || !Array.isArray(value.links) ||
      !value.links.length || value.links.length > MAX_CREATOR_SELECTION) return null;
  const title = cleanText(value.title, 100);
  if (title !== value.title || !title) return null;
  if (value.links.length === 1) {
    const link = parseContentBundleLink(value.links[0]);
    return link && link.id === value.primaryId ? { title, primaryId: link.id, links: [link] } : null;
  }
  const draft = parseContentBundleDraft({ title, primaryId: value.primaryId, links: value.links });
  return draft ? { title, primaryId: draft.primaryId, links: draft.links } : null;
}

export function buildCreatorSelection(posts: CreatorSelectionPost[], orderedUrls: string[], primaryUrl: string, title: string) {
  const byUrl = new Map(posts.map(post => [post.link.url, post.link]));
  const links = orderedUrls.map(url => byUrl.get(url));
  return parseSelection({ title: cleanText(title, 100), primaryId: byUrl.get(primaryUrl)?.id, links });
}

export function readCreatorSelection(scope: Scope): CreatorSelection | null {
  const key = keyFor(scope);
  if (!key) return null;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw || raw.length > MAX_HANDOFF_CHARS) return null;
    const item: unknown = JSON.parse(raw);
    const now = Date.now();
    if (!isRecord(item) || typeof item.id !== 'string' || !/^[a-f0-9-]{36}$/.test(item.id) ||
        typeof item.created !== 'number' || item.created > now || item.created < now - HANDOFF_TTL) return null;
    const draft = parseSelection(item.draft);
    return draft ? { id: item.id, created: item.created, draft } : null;
  } catch { return null; }
}

export function queueCreatorSelection(scope: Scope, input: CreatorSelectionDraft): 'queued' | 'pending' | 'unavailable' {
  const key = keyFor(scope);
  const draft = parseSelection(input);
  if (!key || !draft) return 'unavailable';
  if (readCreatorSelection(scope)) return 'pending';
  try {
    const value = JSON.stringify({ id: crypto.randomUUID(), created: Date.now(), draft });
    if (value.length > MAX_HANDOFF_CHARS) return 'unavailable';
    sessionStorage.setItem(key, value);
    return 'queued';
  } catch { return 'unavailable'; }
}

export function clearCreatorSelection(scope: Scope, expectedId: string): boolean {
  const key = keyFor(scope);
  if (!key || readCreatorSelection(scope)?.id !== expectedId) return false;
  try { sessionStorage.removeItem(key); return true; } catch { return false; }
}
