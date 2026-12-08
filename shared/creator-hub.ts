import { parseCreatorFeedSource } from './creator-feed-sources';
import type { ComponentsV2Block, EmbedMessageDraft } from './types';

export const MAX_CREATOR_SECTIONS = 4;
export const MAX_CREATOR_CARDS = 3;
export const MAX_CREATOR_PROFILE_LINKS = 8;
export const MAX_CREATOR_PINS = MAX_CREATOR_CARDS - 1;
export interface CreatorCard {
  title: string;
  description: string;
  url: string;
  buttonLabel: string;
  imageUrl?: string;
}
export interface CreatorCardOverride { url: string; title?: string; description?: string; imageUrl?: string; hidden?: boolean }
export const MAX_CREATOR_OVERRIDES = 12;
export interface CreatorSection {
  cardOverrides?: CreatorCardOverride[];
  pinnedCards?: CreatorCard[];
  mode?: 'automatic' | 'links';
  displayName?: string;
  avatarUrl?: string;
  avatarOverrideUrl?: string;
  coverUrl?: string;
  titleOverride?: string;
  contentHeading?: string;
  profileLinkLabel?: string;
  hideHandle?: boolean;
  layout?: 'rows' | 'compact' | 'links';
  postLimit?: 0 | 1 | 2 | 3;
  previewBannerUrl?: string;
  platform: string;
  handle: string;
  profileUrl: string;
  accent: string;
  subtitle: string;
  cards: CreatorCard[];
}
export interface CreatorProfileLink { label: string; url: string }
export interface CreatorHub {
  creatorName?: string;
  introduction?: string;
  profileLinks?: CreatorProfileLink[];
  title: string;
  coverUrl?: string;
  sections: CreatorSection[];
}
export interface CreatorHubSourceHealth {
  sourceUrl: string;
  status: 'current' | 'unavailable' | 'not_connected' | 'deferred';
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
}
export interface CreatorHubRefreshState {
  sources?: CreatorHubSourceHealth[];
  enabled: boolean;
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  nextCheckAt: string | null;
  status: string;
  publicationId: string | null;
  messageUrl?: string | null;
  cadenceDays?: 1 | 3 | 7;
}
export interface CreatorHubResponse {
  hub: CreatorHub;
  version: number;
  refresh?: CreatorHubRefreshState | null;
}
export const emptyCreatorHub: CreatorHub = { title: 'Find me online', sections: [] };
export const emptyCreatorSection = (): CreatorSection => ({
  platform: '', handle: '', profileUrl: '', accent: '#5865F2', subtitle: '', cards: [],
});
export const emptyCreatorCard = (): CreatorCard => ({ title: '', description: '', url: '', buttonLabel: 'Open post' });

export function moveCreatorItem<T>(items: readonly T[], index: number, direction: -1 | 1): T[] {
  const next = [...items];
  const to = index + direction;
  if (index >= 0 && index < next.length && to >= 0 && to < next.length) {
    [next[index], next[to]] = [next[to], next[index]];
  }
  return next;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid creator hub data.');
  return value as Record<string, unknown>;
}

function line(value: unknown, max: number, label: string, required = true): string {
  if (typeof value !== 'string' || value.length > max ||
      [...value].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127) ||
      (required && !value.trim())) {
    throw new Error(`${label} must be ${required ? '1 to' : 'at most'} ${max} characters on one line.`);
  }
  return value.trim();
}

function safeLink(value: unknown, label: string, required = true): string {
  const raw = line(value, 500, label, required);
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && url.href.length <= 500 && !url.username && !url.password &&
        !/\/api\/(?:v\d+\/)?webhooks(?:\/|$)/i.test(url.pathname)) return url.href;
  } catch { /* use field-specific validation below */ }
  throw new Error(`${label} needs a public HTTPS link without credentials.`);
}

export function validateCreatorHub(raw: unknown): CreatorHub {
  const hub = record(raw);
  const title = line(hub.title, 80, 'Hub title');
  const coverUrl = safeLink(hub.coverUrl ?? '', 'Hub cover image', false);
  const creatorName = line(hub.creatorName ?? '', 80, 'Creator name', false);
  const introduction = line(hub.introduction ?? '', 180, 'Creator introduction', false);
  const links = hub.profileLinks ?? [];
  if (!Array.isArray(links) || links.length > MAX_CREATOR_PROFILE_LINKS) {
    throw new Error('Add at most ' + MAX_CREATOR_PROFILE_LINKS + ' extra profile links.');
  }
  const profileLinks = links.map((value, i): CreatorProfileLink => {
    const link = record(value);
    return { label: line(link.label, 34, 'Social link ' + (i + 1) + ' label'),
      url: safeLink(link.url, 'Social link ' + (i + 1)) };
  });
  const normalizedProfile = (url: string) => parseCreatorFeedSource(url)?.url ?? url;
  const extraLinks = profileLinks.map(link => normalizedProfile(link.url));
  if (new Set(extraLinks).size !== extraLinks.length) throw new Error('List each extra social profile only once.');
  if (!Array.isArray(hub.sections) || hub.sections.length > MAX_CREATOR_SECTIONS) {
    throw new Error(`Add at most ${MAX_CREATOR_SECTIONS} social accounts.`);
  }
  const sections = hub.sections.map((rawSection, index): CreatorSection => {
    const section = record(rawSection);
    const label = `Account ${index + 1}`;
    const accent = line(section.accent, 7, `${label} color`);
    const handle = line(section.handle, 61, `${label} handle`).replace(/^@+/, '').trim();
    if (!/^#[\da-f]{6}$/i.test(accent)) throw new Error(`${label} needs a six-digit color.`);
    if (!handle || handle.length > 60 || /\s/.test(handle)) throw new Error(`${label} needs a handle of up to 60 characters without spaces.`);
    if (!Array.isArray(section.cards) || section.cards.length > MAX_CREATOR_CARDS) {
      throw new Error(`${label} can show at most ${MAX_CREATOR_CARDS} posts.`);
    }
    const mode = section.mode === 'automatic' || section.mode === 'links' ? section.mode : undefined;
    const profileUrl = safeLink(section.profileUrl, label + ' profile', !!mode);
    const source = mode && parseCreatorFeedSource(profileUrl);
    if (mode && (!source || (mode === 'automatic' && !source.automatic))) throw new Error(label + ' needs a supported profile URL.');
    const displayName = section.displayName === undefined ? '' : line(section.displayName, 80, label + ' display name', false);
    const avatarUrl = section.avatarUrl === undefined ? '' : safeLink(section.avatarUrl, label + ' avatar', false);
    const avatarOverrideUrl = safeLink(section.avatarOverrideUrl ?? '', label + ' custom avatar', false);
    const sectionCoverUrl = safeLink(section.coverUrl ?? '', label + ' cover image', false);
    const titleOverride = line(section.titleOverride ?? '', 80, label + ' custom title', false);
    const contentHeading = line(section.contentHeading ?? '', 60, label + ' content heading', false);
    const profileLinkLabel = line(section.profileLinkLabel ?? '', 32, label + ' profile link label', false);
    const layout = section.layout === 'rows' || section.layout === 'compact' || section.layout === 'links' ? section.layout : undefined;
    const postLimit = section.postLimit;
    if (postLimit !== undefined && postLimit !== 0 && postLimit !== 1 && postLimit !== 2 && postLimit !== 3) {
      throw new Error(label + ' needs a post limit from 0 to 3.');
    }
    const previewBannerUrl = safeLink(section.previewBannerUrl ?? '', label + ' recent posts banner', false);
    const pins = mode === 'automatic' ? section.pinnedCards : undefined;
    if (pins !== undefined && (!Array.isArray(pins) || pins.length > MAX_CREATOR_PINS)) {
      throw new Error(`${label} can pin at most ${MAX_CREATOR_PINS} posts.`);
    }
    const validatePost = (raw: unknown, cardLabel: string): CreatorCard => {
      const card = record(raw);
      return {
        title: line(card.title, 80, `${cardLabel} title`),
        description: line(card.description, 140, `${cardLabel} caption`, false),
        url: safeLink(card.url, `${cardLabel} link`),
        buttonLabel: line(card.buttonLabel, 24, `${cardLabel} button label`),
        ...(card.imageUrl ? { imageUrl: safeLink(card.imageUrl, cardLabel + ' image') } : {}),
      };
    };
    const pinnedCards = (pins ?? []).map((card, i) => validatePost(card, `${label}, pinned post ${i + 1}`));
    if (new Set(pinnedCards.map(card => card.url)).size !== pinnedCards.length) {
      throw new Error(`${label} cannot pin the same post twice.`);
    }
    const overrides = mode === 'automatic' && Array.isArray(section.cardOverrides)
      ? section.cardOverrides.slice(-MAX_CREATOR_OVERRIDES).map((value): CreatorCardOverride => {
          const entry = record(value);
          const title = line(entry.title ?? '', 80, label + ' post title override', false);
          const description = line(entry.description ?? '', 140, label + ' post caption override', false);
          const imageUrl = safeLink(entry.imageUrl ?? '', label + ' post thumbnail override', false);
          return { url: safeLink(entry.url, label + ' override post link'), ...(title && { title }), ...(description && { description }), ...(imageUrl && { imageUrl }), ...(entry.hidden === true && { hidden: true }) };
        }) : [];
    return {
      ...(overrides.length && { cardOverrides: overrides }),
      ...(pinnedCards.length && { pinnedCards }),
      ...(sectionCoverUrl && { coverUrl: sectionCoverUrl }),
      ...(titleOverride && { titleOverride }),
      ...(contentHeading && { contentHeading }),
      ...(profileLinkLabel && { profileLinkLabel }),
      ...(section.hideHandle === true && { hideHandle: true }),
      ...(layout && { layout }),
      ...(postLimit !== undefined && postLimit !== MAX_CREATOR_CARDS && { postLimit }),
      ...(previewBannerUrl && { previewBannerUrl }),
      ...(mode && { mode }),
      ...(displayName && { displayName }),
      ...(avatarUrl && { avatarUrl }),
      ...(avatarOverrideUrl && { avatarOverrideUrl }),
      platform: line(section.platform, 28, `${label} platform`),
      handle: '@' + handle,
      profileUrl,
      accent,
      subtitle: line(section.subtitle, 120, `${label} subtitle`, false),
      cards: section.cards.map((card, i) => validatePost(card, `${label}, post ${i + 1}`)),
    };
  });
  const listedAccounts = new Set(sections.filter(section => section.profileUrl).map(section => normalizedProfile(section.profileUrl)));
  if (extraLinks.some(url => listedAccounts.has(url))) throw new Error('A social link is already listed as an account.');
  return { title, ...(creatorName && { creatorName }), ...(introduction && { introduction }),
    ...(coverUrl && { coverUrl }), ...(profileLinks.length > 0 && { profileLinks }), sections };
}

const literal = (text: string) => text.replace(/[\\*_~`|<>]/g, '\\$&').replace(/\{\{/g, '\uFF5B\uFF5B');

export function creatorSectionHeading(section: CreatorSection): string {
  if (section.contentHeading) return section.contentHeading;
  switch (section.platform.toLowerCase()) {
    case 'youtube': return 'Recent uploads';
    case 'twitch': return 'Recent broadcasts';
    case 'kick': return 'Recent streams';
    case 'tiktok': return 'Recent videos';
    default: return 'Recent posts';
  }
}

/** An exact post URL is the identity within its source section. Pins are snapshots,
 * not provider posts: once they rotate out, their saved copy stays until unpinned. */
export function creatorEditorialCards(section: CreatorSection): CreatorCard[] {
  if (section.mode !== 'automatic') return section.cards;
  const fetched = new Map(section.cards.map(card => [card.url, card]));
  const ordered = new Map<string, CreatorCard>();
  for (const pin of section.pinnedCards ?? []) ordered.set(pin.url, fetched.get(pin.url) ?? pin);
  for (const card of section.cards) if (!ordered.has(card.url)) ordered.set(card.url, card);
  return [...ordered.values()];
}

export function visibleCreatorCards(section: CreatorSection): CreatorCard[] {
  const limit = section.postLimit ?? MAX_CREATOR_CARDS;
  if (section.mode !== 'automatic') return section.cards.slice(0, limit);
  const overrides = new Map(section.cardOverrides?.map(entry => [entry.url, entry]));
  return creatorEditorialCards(section).flatMap(card => {
    const entry = overrides.get(card.url);
    if (entry?.hidden) return [];
    return [{ ...card, ...(entry?.title && { title: entry.title }), ...(entry?.description && { description: entry.description }),
      ...(entry?.imageUrl && { imageUrl: entry.imageUrl }) }];
  }).slice(0, limit);
}

const markdownLink = (label: string, url: string) =>
  '[' + literal(label).replaceAll('[', '\\[').replaceAll(']', '\\]') + '](<' + url + '>)';

const gallery = (id: string, urls: string[]): ComponentsV2Block =>
  ({ id, type: 'media_gallery', items: urls.map((url, index) => ({ id: id + '-image-' + index, url })) });

/** Render the saved snapshot without looking up any provider. Under the Discord component budget,
 * dense hubs use paired numbered links and an ordered gallery rather than dropping any media. */
export function createCreatorHubDraft(hub: CreatorHub): EmbedMessageDraft {
  const accounts = hub.sections.map(section => ({ ...section, cards: visibleCreatorCards(section) }));
  const frontPage = Boolean(hub.creatorName || hub.introduction || hub.profileLinks?.length);
  const useLegacy = !frontPage && !hub.coverUrl && accounts.every(section =>
    !section.mode && !section.coverUrl && !section.titleOverride && !section.contentHeading && !section.layout &&
    section.postLimit === undefined && !section.previewBannerUrl && !section.avatarOverrideUrl && !section.hideHandle && !section.profileLinkLabel &&
    section.cards.every(card => !card.imageUrl));
  const top: ComponentsV2Block[] = hub.coverUrl ? [gallery('hub-cover', [hub.coverUrl])] : [];
  if (frontPage || (hub.coverUrl && !accounts.length)) {
    const extraLinks = hub.profileLinks?.map(link => markdownLink(link.label, link.url)).join('  ·  ');
    const intro = [
      '# ' + literal(hub.creatorName || hub.title),
      hub.creatorName && hub.title !== hub.creatorName && '## ' + literal(hub.title),
      hub.introduction && literal(hub.introduction),
      extraLinks && '### More socials\n' + extraLinks,
    ].filter(Boolean).join('\n');
    top.push({ id: 'hub-intro', type: 'text_display', content: intro });
  }
  const featuredImages = (section: CreatorSection) => !section.cards.length || section.layout === 'links' ? []
    : section.previewBannerUrl ? [section.previewBannerUrl]
    : section.cards.flatMap(card => card.imageUrl ? [card.imageUrl] : []);
  const compactCost = (section: CreatorSection) => {
    const images = featuredImages(section).length;
    return 2 + (section.coverUrl ? 2 : 0) + (images ? 1 + images : 0);
  };
  let room = 40 - top.length - (hub.coverUrl ? 1 : 0) - accounts.reduce((total, section) => total + compactCost(section), 0);
  const sections = accounts.map((section, i): ComponentsV2Block => {
    const id = 'hub-' + i;
    const prefix = i === 0 && !frontPage ? '# ' + literal(hub.title) + '\n' : '';
    const identity = literal(section.platform) + (section.hideHandle ? '' : ' \u00b7 ' + literal(section.handle));
    const name = section.titleOverride || section.displayName;
    const heading = prefix + '## ' + (section.titleOverride ? literal(section.titleOverride) + '\n' + identity : identity) +
      (name && !section.titleOverride && name !== section.handle ? '\n' + literal(name) : '') +
      (section.subtitle ? '\n' + literal(section.subtitle) : '');
    const base = { id, type: 'container' as const, accentColorHex: section.accent };
    if (useLegacy) {
      const buttons = section.cards.map((card, c) => ({ id: id + '-link-' + c, label: (c + 1) + '. ' + card.buttonLabel, url: card.url }));
      if (section.profileUrl) buttons.unshift({ id: id + '-profile', label: 'Profile', url: section.profileUrl });
      return { ...base, blocks: [
        { id: id + '-heading', type: 'text_display', content: heading },
        ...section.cards.map((card, c): ComponentsV2Block => ({
          id: id + '-post-' + c, type: 'text_display',
          content: '**' + (c + 1) + '. ' + literal(card.title) + '**' + (card.description ? '\n' + literal(card.description) : ''),
        })),
        ...(buttons.length ? [{ id: id + '-buttons', type: 'action_row' as const, buttons }] : []),
      ] };
    }
    const links = section.cards.map((card, index) => (index + 1) + '. ' + markdownLink(card.title, card.url) +
      (card.description ? '\n' + literal(card.description) : ''));
    const images = featuredImages(section);
    const rowCost = section.cards.reduce((count, card) => count + (card.imageUrl ? 3 : 1), 0);
    const rowExtra = rowCost - (images.length ? 1 + images.length : 0);
    const rows = (section.layout ?? 'rows') === 'rows' && !section.previewBannerUrl && section.cards.length > 0 && room >= rowExtra;
    if (rows) room -= rowExtra;
    const avatarUrl = section.avatarOverrideUrl || section.avatarUrl;
    const avatar = avatarUrl && room >= 2;
    if (avatar) room -= 2;
    const header = heading + (section.profileUrl ? '\n' + markdownLink(section.profileLinkLabel || 'Profile', section.profileUrl) : '') +
      (links.length ? '\n\n### ' + literal(creatorSectionHeading(section)) : '') +
      (!rows && links.length ? '\n' + links.join('\n') : '');
    const blocks: ComponentsV2Block[] = [
      ...(section.coverUrl ? [gallery(id + '-cover', [section.coverUrl])] : []),
      avatar ? { id: id + '-heading', type: 'section', texts: [header], accessory: { type: 'thumbnail', url: avatarUrl } }
        : { id: id + '-heading', type: 'text_display', content: header },
    ];
    if (rows) section.cards.forEach((card, index) => {
      const postId = id + '-post-' + index;
      blocks.push(card.imageUrl
        ? { id: postId, type: 'section', texts: [links[index]], accessory: { type: 'thumbnail', url: card.imageUrl } }
        : { id: postId, type: 'text_display', content: links[index] });
    });
    else if (images.length) blocks.push(gallery(id + (section.previewBannerUrl ? '-preview-cover' : '-media'), images));
    return { ...base, blocks };
  });
  return { content: '', attachments: [], embeds: [], linkButtons: [], componentsV2: [...top, ...sections] };
}
