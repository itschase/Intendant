import { DISCORD_LIMITS } from './embed-validation';
import { parseCreatorFeedSource, supportsCreatorPublicAvatar } from './creator-feed-sources';
import type { ComponentsV2Block, EmbedMessageDraft } from './types';

export const MAX_CREATOR_FEATURED_SECTIONS = 5;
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
  /** Guild-owned, pre-rendered transparent logo layers. Legacy badges are ignored. */
  postArtwork?: { overlayUrl: string };
  renderedPostArtwork?: { postUrl: string; sourceUrl: string; overlayUrl: string; imageUrl: string };
  cardOverrides?: CreatorCardOverride[];
  pinnedCards?: CreatorCard[];
  mode?: 'automatic' | 'links';
  displayName?: string;
  avatarUrl?: string;
  refreshPublicAvatar?: boolean;
  avatarOverrideUrl?: string;
  coverUrl?: string;
  titleOverride?: string;
  contentHeading?: string;
  profileLinkLabel?: string;
  hideHandle?: boolean;
  layout?: 'showcase' | 'rows' | 'compact' | 'links';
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
  /** Hide the message heading without removing its saved name. */
  hideTitle?: boolean;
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
  retirementPending?: boolean;
  companionMessageUrl?: string | null;
  companionActivationPending?: boolean;
  cadenceDays?: 1 | 3 | 7;
}
export interface CreatorHubResponse {
  hub: CreatorHub;
  version: number;
  refresh?: CreatorHubRefreshState | null;
  artworkPending?: boolean;
}
export const emptyCreatorHub: CreatorHub = { title: 'Social profiles', sections: [] };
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

export function isCreatorArtworkAssetUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash &&
      /^\/api\/media\/public\/[a-zA-Z0-9_-]{12,100}\/[a-zA-Z0-9_-]{12,130}$/.test(url.pathname);
  } catch { return false; }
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
  if (!Array.isArray(hub.sections)) throw new Error('Creator profiles must be an array.');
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
    const layout = section.layout === 'showcase' || section.layout === 'rows' || section.layout === 'compact' || section.layout === 'links' ? section.layout : undefined;
    const postLimit = section.postLimit;
    if (postLimit !== undefined && postLimit !== 0 && postLimit !== 1 && postLimit !== 2 && postLimit !== 3) {
      throw new Error(label + ' needs a post limit from 0 to 3.');
    }
    const platform = line(section.platform, 28, `${label} platform`);
    const config = mode === 'automatic' && section.postArtwork ? record(section.postArtwork) : undefined;
    const overlayUrl = config ? safeLink(config.overlayUrl, label + ' reusable logo') : undefined;
    if (overlayUrl && !isCreatorArtworkAssetUrl(overlayUrl)) throw new Error(label + ' needs a saved Guild Media logo.');
    const rendered = overlayUrl && section.renderedPostArtwork ? record(section.renderedPostArtwork) : undefined;
    const renderedPostArtwork = rendered && rendered.overlayUrl === overlayUrl &&
      typeof rendered.imageUrl === 'string' && isCreatorArtworkAssetUrl(rendered.imageUrl)
      ? { postUrl: safeLink(rendered.postUrl, label + ' branded post'), sourceUrl: safeLink(rendered.sourceUrl, label + ' branded source'),
          overlayUrl: overlayUrl!, imageUrl: safeLink(rendered.imageUrl, label + ' branded artwork') } : undefined;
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
      ...(overlayUrl && { postArtwork: { overlayUrl } }),
      ...(renderedPostArtwork && { renderedPostArtwork }),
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
      ...(mode === 'links' && source && supportsCreatorPublicAvatar(source.platform) && section.refreshPublicAvatar === true && { refreshPublicAvatar: true }),
      ...(avatarOverrideUrl && { avatarOverrideUrl }),
      platform,
      handle: '@' + handle,
      profileUrl,
      accent,
      subtitle: line(section.subtitle, 120, `${label} subtitle`, false),
      cards: section.cards.map((card, i) => validatePost(card, `${label}, post ${i + 1}`)),
    };
  });
  const listedAccounts = new Set(sections.filter(section => section.profileUrl).map(section => normalizedProfile(section.profileUrl)));
  if (extraLinks.some(url => listedAccounts.has(url))) throw new Error('A social link is already listed as an account.');
  return { title, ...(creatorName && { creatorName }), ...(hub.hideTitle === true && { hideTitle: true }), ...(introduction && { introduction }),
    ...(coverUrl && { coverUrl }), ...(profileLinks.length > 0 && { profileLinks }), sections };
}

const literal = (text: string) => text.replace(/[\\*_~`|<>]/g, '\\$&').replace(/\{\{/g, '\uFF5B\uFF5B');

export function creatorSectionHeading(section: CreatorSection): string {
  if (section.contentHeading) return section.contentHeading;
  switch (section.platform.toLowerCase()) {
    case 'youtube': return 'Recent YouTube uploads';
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

export const hasCreatorRefreshSource = (section: CreatorSection): boolean => section.mode === 'automatic' || section.refreshPublicAvatar === true;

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

export function defaultCreatorProfileLabel(section: CreatorSection): string {
  const platform = section.platform.trim();
  const suffix = ' on ' + platform;
  const display = section.displayName?.trim() || (!section.hideHandle ? section.handle.trim() : '');
  if (!display) return platform;
  const maxName = DISCORD_LIMITS.BUTTON_LABEL_MAX - suffix.length;
  const name = display.length <= maxName ? display : display.slice(0, maxName - 1).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + '…';
  return name + suffix;
}

function isCreatorYouTubeVideo(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) return false;
    if (parsed.hostname === 'youtu.be') return /^\/[A-Za-z0-9_-]{11}\/?$/.test(parsed.pathname);
    if (!/^(?:www\.|m\.)?youtube\.com$/.test(parsed.hostname)) return false;
    return parsed.pathname === '/watch' ? /^[A-Za-z0-9_-]{11}$/.test(parsed.searchParams.get('v') ?? '')
      : /^\/(?:shorts|live)\/[A-Za-z0-9_-]{11}\/?$/.test(parsed.pathname);
  } catch { return false; }
}

/** A compact but independent Discord card with a real link button, never a Markdown-only profile link. */
export function createCreatorProfileCard(section: CreatorSection, id: string): ComponentsV2Block {
  const heading = section.titleOverride || section.platform;
  const identity = [
    section.titleOverride && section.titleOverride !== section.platform && section.platform,
    section.displayName && section.displayName !== section.handle && section.displayName !== heading && section.displayName,
    !section.hideHandle && section.handle,
  ].filter((value): value is string => Boolean(value)).map(literal).join(' · ');
  const content = '## ' + literal(heading) + (identity ? '\n' + identity : '') +
    (section.subtitle ? '\n' + literal(section.subtitle) : '');
  const avatar = section.avatarOverrideUrl || section.avatarUrl;
  const blocks: ComponentsV2Block[] = [avatar
    ? { id: id + '-header', type: 'section', texts: [content], accessory: { type: 'thumbnail', url: avatar } }
    : { id: id + '-header', type: 'text_display', content }];
  if (section.profileUrl) blocks.push({ id: id + '-controls', type: 'action_row', buttons: [{
    id: id + '-profile', label: section.profileLinkLabel || defaultCreatorProfileLabel(section), url: section.profileUrl,
  }] });
  return { id, type: 'container', accentColorHex: section.accent, blocks };
}

const companionPlatforms = new Set(['facebook', 'x', 'snapchat']);
const companionCardLimit = 6; // Discord allows six full cards with their own photo and button here.

function creatorHubCompanionSections(hub: CreatorHub): CreatorSection[] {
  return hub.sections.slice(MAX_CREATOR_FEATURED_SECTIONS).filter(section =>
    !!section.profileUrl && companionPlatforms.has(section.platform.toLowerCase())).slice(0, companionCardLimit);
}

export function createCreatorHubCompanionDraft(hub: CreatorHub): EmbedMessageDraft | null {
  const sections = creatorHubCompanionSections(hub);
  return sections.length ? creatorDraft(sections.map((section, i) => createCreatorProfileCard(section, 'hub-companion-' + i))) : null;
}

function discordObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : null;
}

function isRenderedCreatorDirectory(value: unknown): boolean {
  const row = discordObject(value);
  if (row?.type !== 17 || !Array.isArray(row.components)) return false;
  const start = discordObject(row.components[0]);
  return start?.type === 10 && typeof start.content === 'string' && /^## More profiles(?:\n|$)/.test(start.content);
}

/** When moving the generated tail of an unchanged saved version, keep all its live profile cards. */
export function preserveExistingCreatorHubCards(previous: Record<string, unknown>, next: Record<string, unknown>): Record<string, unknown> | null {
  if (!Array.isArray(previous.components) || !Array.isArray(next.components) ||
      !isRenderedCreatorDirectory(previous.components.at(-1))) return null;
  const oldCards = previous.components.slice(0, -1);
  const tail = isRenderedCreatorDirectory(next.components.at(-1)) ? next.components.slice(-1) : [];
  const nextCards = next.components.slice(0, next.components.length - tail.length);
  if (oldCards.length !== nextCards.length || oldCards.some((card, i) => discordObject(card)?.type !== discordObject(nextCards[i])?.type)) return null;
  const components = [...oldCards, ...tail];
  function size(value: unknown): number {
    const block = discordObject(value);
    if (!block) return 0;
    const children = Array.isArray(block.components) ? block.components : Array.isArray(block.items) ? block.items : [];
    return 1 + children.reduce<number>((total, item) => total + size(item), 0) + size(block.accessory);
  }
  if (components.reduce<number>((total, card) => total + size(card), 0) > DISCORD_LIMITS.V2_TOTAL_COMPONENTS_MAX) return null;
  return { ...next, components };
}

function removeCompanionDirectoryEntries(draft: EmbedMessageDraft, hub: CreatorHub): EmbedMessageDraft {
  const companion = new Set(creatorHubCompanionSections(hub).map(section => creatorDirectoryEntry(section).info));
  if (!companion.size) return draft;
  return { ...draft, componentsV2: draft.componentsV2.flatMap((block): ComponentsV2Block[] => {
    if (block.id !== 'hub-directory' || block.type !== 'container') return [block];
    const blocks = block.blocks.flatMap((entry): ComponentsV2Block[] => {
      if (entry.type === 'section' && companion.has(entry.texts[0])) return [];
      if (entry.type !== 'text_display') return [entry];
      const lines = entry.content.split('\n').filter(line => !companion.has(line));
      return lines.length ? [{ ...entry, content: lines.join('\n') }] : [];
    });
    return blocks.some(entry => entry.type !== 'text_display' || entry.content !== '## More profiles') ? [{ ...block, blocks }] : [];
  }) };
}

function creatorDirectoryEntry(section: CreatorSection) {
  const name = section.titleOverride || section.displayName || (!section.hideHandle ? section.handle : '') || section.platform;
  const label = name === section.platform ? name : name + ' on ' + section.platform;
  const info = section.profileUrl ? '**' + markdownLink(label, section.profileUrl) + '**' : '**' + literal(label) + '**';
  return { info, avatar: section.avatarOverrideUrl || section.avatarUrl };
}

function creatorDraft(blocks: ComponentsV2Block[]): EmbedMessageDraft {
  return { content: '', attachments: [], embeds: [], linkButtons: [], componentsV2: blocks };
}

function creatorDraftTextLength(blocks: ComponentsV2Block[]): number {
  return blocks.reduce((total, block) => total + (block.type === 'text_display' ? block.content.length
    : block.type === 'section' ? block.texts.reduce((length, text) => length + text.length, 0)
      : block.type === 'container' ? creatorDraftTextLength(block.blocks) : 0), 0);
}

/** Discord paginates the full profile directory without editing the main card. */
export function createCreatorDirectoryPage(hub: CreatorHub, requestedPage: number): {
  draft: EmbedMessageDraft; page: number; pageCount: number;
} {
  const pages: CreatorSection[][] = [[]];
  let pageChars = 0;
  for (const section of hub.sections) {
    const chars = creatorDirectoryEntry(section).info.length;
    if (pages.at(-1)!.length >= 8 || (pages.at(-1)!.length > 0 && pageChars + chars > 3900)) {
      pages.push([]);
      pageChars = 0;
    }
    pages.at(-1)!.push(section);
    pageChars += chars;
  }
  const page = Number.isSafeInteger(requestedPage) ? Math.min(pages.length - 1, Math.max(0, requestedPage)) : 0;
  const blocks: ComponentsV2Block[] = [{
    id: 'hub-directory-title', type: 'text_display', content: '## All profiles\nPage ' + (page + 1) + ' of ' + pages.length,
  }];
  pages[page].forEach((section, index) => {
    const { info, avatar } = creatorDirectoryEntry(section);
    const id = 'hub-directory-page-' + index;
    blocks.push(avatar
      ? { id, type: 'section', texts: [info], accessory: { type: 'thumbnail', url: avatar } }
      : { id, type: 'text_display', content: info });
  });
  return { draft: creatorDraft([{ id: 'hub-directory-page', type: 'container', accentColorHex: '#5865F2', blocks }]), page, pageCount: pages.length };
}

/** Keep authored covers and featured profiles on the main card, and expose the
 * entire directory through native pagination if the main Discord card fills. */
export function createCreatorHubDraft(hub: CreatorHub, separateCompanion = false): EmbedMessageDraft {
  const entries = hub.sections.slice(MAX_CREATOR_FEATURED_SECTIONS);
  let candidateCount = 0;
  let candidateChars = 0;
  while (candidateCount < entries.length) {
    candidateChars += creatorDirectoryEntry(entries[candidateCount]).info.length + 1;
    if (candidateChars > DISCORD_LIMITS.V2_TEXT_TOTAL_MAX) break;
    candidateCount++;
  }
  let draft = renderCreatorHubDraft(hub, entries.slice(0, candidateCount), candidateCount < entries.length);
  for (let excess = creatorDraftTextLength(draft.componentsV2) - DISCORD_LIMITS.V2_TEXT_TOTAL_MAX;
       candidateCount > 0 && excess > 0;
       excess = creatorDraftTextLength(draft.componentsV2) - DISCORD_LIMITS.V2_TEXT_TOTAL_MAX) {
    do {
      candidateCount--;
      excess -= creatorDirectoryEntry(entries[candidateCount]).info.length;
    } while (candidateCount > 0 && excess > 0);
    draft = renderCreatorHubDraft(hub, entries.slice(0, candidateCount), true);
  }
  return separateCompanion ? removeCompanionDirectoryEntries(draft, hub) : draft;
}

function renderCreatorHubDraft(hub: CreatorHub, directoryAccounts: CreatorSection[], directoryHasNext: boolean): EmbedMessageDraft {
  const accounts = hub.sections.slice(0, MAX_CREATOR_FEATURED_SECTIONS).map(section => {
    const cards = visibleCreatorCards(section);
    const lead = cards[0], rendered = section.renderedPostArtwork;
    if (lead && rendered?.postUrl === lead.url && rendered.sourceUrl === lead.imageUrl &&
        section.postArtwork?.overlayUrl === rendered.overlayUrl) cards[0] = { ...lead, imageUrl: rendered.imageUrl };
    return { ...section, cards };
  });
  const isExpanded = hub.sections.length > MAX_CREATOR_FEATURED_SECTIONS;
  const top: ComponentsV2Block[] = hub.coverUrl ? [gallery('hub-cover', [hub.coverUrl])] : [];
  const extraLinks = hub.profileLinks?.map(link => markdownLink(link.label, link.url)).join('  ·  ');
  const visibleTitle = hub.hideTitle ? '' : hub.title;
  const primaryHeading = hub.creatorName || visibleTitle;
  const intro = [
    primaryHeading && '# ' + literal(primaryHeading),
    hub.creatorName && visibleTitle && visibleTitle !== hub.creatorName && '## ' + literal(visibleTitle),
    hub.introduction && literal(hub.introduction),
    extraLinks && '### More socials\n' + extraLinks,
  ].filter(Boolean).join('\n');
  if (intro) top.push({ id: 'hub-intro', type: 'text_display', content: intro });
  const useProfileButton = accounts.map(section => !!section.profileUrl && !isExpanded);
  const directoryPortraits = new Set<number>();
  const directoryBlocks = (): ComponentsV2Block[] => {
    const blocks: ComponentsV2Block[] = [];
    let lines = ['## More profiles'];
    const flush = () => {
      if (!lines.length) return;
      blocks.push({ id: 'hub-directory-text-' + blocks.length, type: 'text_display', content: lines.join('\n') });
      lines = [];
    };
    directoryAccounts.forEach((section, index) => {
      const { info, avatar } = creatorDirectoryEntry(section);
      if (directoryPortraits.has(index) && avatar) {
        flush();
        blocks.push({ id: 'hub-directory-profile-' + index, type: 'section', texts: [info], accessory: { type: 'thumbnail', url: avatar } });
      } else {
        lines.push(info);
      }
    });
    flush();
    return blocks;
  };
  let room = DISCORD_LIMITS.V2_TOTAL_COMPONENTS_MAX - top.length - Number(Boolean(hub.coverUrl)) -
    accounts.reduce((total, section, i) => total + 2 + (useProfileButton[i] ? 2 : 0) + (section.coverUrl ? 2 : 0), 0) -
    (isExpanded ? 2 : 0) - (directoryHasNext ? 2 : 0); // directory text + optional paging control
  const isYouTube = accounts.map(section => section.platform.toLowerCase() === 'youtube');
  const leadCandidates = accounts.map((section, index) => isYouTube[index] && (section.layout ?? 'showcase') === 'showcase' &&
    section.cards[0] && isCreatorYouTubeVideo(section.cards[0].url) ? section.cards[0] : undefined);
  const artwork = accounts.map((section, index) => {
    if (!section.cards.length || section.layout === 'links') return [];
    if (section.previewBannerUrl) return [section.previewBannerUrl];
    const lead = leadCandidates[index];
    return lead ? (lead.imageUrl ? [lead.imageUrl] : []) : section.cards.flatMap(card => card.imageUrl ? [card.imageUrl] : []);
  });
  const youtubeMediaReserve = accounts.reduce((total, section, i) =>
    total + (isYouTube[i] && section.cards.length ? 2 : 0) + (leadCandidates[i] && artwork[i][0] ? 2 : 0), 0);
  // Identity is more important than secondary post artwork. Reserve avatars
  // before optional media/controls so a second YouTube account does not lose its photo.
  const avatars = accounts.map(() => false);
  const byAvatarPriority = accounts.map((section, index) => ({ section, index })).sort((a, b) =>
    (isExpanded ? Number(isYouTube[b.index]) - Number(isYouTube[a.index]) : 0) ||
    Number(Boolean(b.section.avatarOverrideUrl)) - Number(Boolean(a.section.avatarOverrideUrl)) ||
    Number(isYouTube[b.index]) - Number(isYouTube[a.index]));
  for (const { section, index } of byAvatarPriority) {
    if (!(section.avatarOverrideUrl || section.avatarUrl) || room < 2 ||
        (isExpanded && !isYouTube[index] && room - 2 < youtubeMediaReserve)) continue;
    avatars[index] = true;
    room -= 2;
  }
  const shown = accounts.map((): string[] => []);
  leadCandidates.forEach((lead, index) => {
    if (!lead || !artwork[index][0] || room < 2) return;
    shown[index].push(artwork[index][0]);
    room -= 2;
  });
  // Keep paired YouTube layouts consistent: size all recent cards as a group.
  // At the component ceiling every account keeps its lead title/media; YouTube
  // switches all Watch buttons to inline links, or folds all recent cards in.
  const recentCosts = accounts.map((section, index) => isYouTube[index] && section.cards.length ? 2 : 0);
  const recentCost = recentCosts.reduce<number>((total, cost) => total + cost, 0);
  const splitRecent = recentCosts.map(cost => cost > 0 && room >= recentCost);
  if (splitRecent.some(Boolean)) room -= recentCost;
  if (isExpanded) {
    const directoryCost = () => directoryBlocks().reduce((total, block) => total + (block.type === 'section' ? 3 : 1), 0);
    let previous = directoryCost();
    for (const [index, section] of directoryAccounts.entries()) {
      if (room < 2) break;
      if (!section.avatarOverrideUrl && !section.avatarUrl) continue;
      directoryPortraits.add(index);
      const next = directoryCost();
      if (next - previous > room) {
        directoryPortraits.delete(index);
      } else {
        room -= next - previous;
        previous = next;
      }
    }
  }
  const watchCost = leadCandidates.filter((lead, index) => lead && splitRecent[index]).length * 2;
  const hasWatchButtons = watchCost > 0 && room >= watchCost;
  if (hasWatchButtons) room -= watchCost;
  const olderLinksCost = leadCandidates.filter((lead, index) =>
    lead && splitRecent[index] && accounts[index].cards.length > 1).length;
  const separateOlderLinks = hasWatchButtons && olderLinksCost > 0 && room >= olderLinksCost;
  if (separateOlderLinks) room -= olderLinksCost;
  if (isExpanded) {
    accounts.forEach((section, index) => {
      if (!section.profileUrl || room < 2) return;
      useProfileButton[index] = true;
      room -= 2;
    });
  }
  for (let order = 0; order < MAX_CREATOR_CARDS; order++) {
    for (const [index, images] of artwork.entries()) {
      const cost = order === 0 ? 2 : 1;
      if (!leadCandidates[index] && images[order] && !(order === 0 && shown[index].length) && room >= cost) {
        shown[index].push(images[order]);
        room -= cost;
      }
    }
  }
  const sections = accounts.flatMap((section, i): ComponentsV2Block[] => {
    const id = 'hub-' + i;
    const name = section.titleOverride || section.platform;
    const identity = [
      section.titleOverride && section.platform !== section.titleOverride && section.platform,
      section.displayName && section.displayName !== section.handle && section.displayName !== name && section.displayName,
      !section.hideHandle && section.handle,
    ].filter((value): value is string => Boolean(value)).map(literal).join(' · ');
    const profileLabel = section.profileLinkLabel || defaultCreatorProfileLabel(section);
    const heading = '## ' + literal(name) + (identity ? '\n' + identity : '') +
      (section.subtitle ? '\n' + literal(section.subtitle) : '') +
      (section.profileUrl && !useProfileButton[i] ? '\n' + markdownLink(profileLabel, section.profileUrl) : '');
    const links = section.cards.map(card => markdownLink(card.title +
      (!['Open post', 'Watch'].includes(card.buttonLabel) ? ' · ' + card.buttonLabel : ''), card.url) +
      (card.description ? '\n  ' + literal(card.description) : ''));
    const images = shown[i];
    const rowCost = section.cards.reduce((count, card) => count + (card.imageUrl ? 3 : 1), 0);
    const rowExtra = rowCost - (images.length ? 1 + images.length : 0);
    const rows = section.layout === 'rows' && !section.previewBannerUrl && section.cards.length > 0 && room >= rowExtra;
    if (rows) room -= rowExtra;
    const avatarUrl = section.avatarOverrideUrl || section.avatarUrl;
    const avatar = avatarUrl && avatars[i];
    const postsHeading = (isYouTube[i] ? '' : '### ') + literal(creatorSectionHeading(section));
    const uploadsHeading = (content: string): ComponentsV2Block => ({ id: id + '-uploads-heading', type: 'text_display', content });
    const lead = leadCandidates[i];
    const leadText = lead ? (splitRecent[i] && hasWatchButtons
      ? '**' + literal(lead.title) + '**'
      : '**' + markdownLink(lead.title, lead.url) + '**')
      + (lead.description ? '\n' + literal(lead.description) : '') : '';
    const remainingLinks = links.slice(1).map(link => '- ' + link).join('\n');
    const showcase = !lead && !splitRecent[i] && !rows && links.length > 0 && images.length > 0 && (section.layout ?? 'showcase') === 'showcase' && room >= 1;
    if (showcase) room -= 1;
    const list = links.map(link => '- ' + link).join('\n');
    const header = splitRecent[i] ? heading : lead
      ? heading + '\n\n' + postsHeading + '\n' + leadText + (remainingLinks ? '\n\n' + remainingLinks : '')
      : heading + (links.length && !showcase ? '\n\n' + postsHeading : '') +
        (!rows && !showcase && links.length ? '\n' + list : '');
    const blocks: ComponentsV2Block[] = [
      ...(section.coverUrl ? [gallery(id + '-cover', [section.coverUrl])] : []),
      avatar ? { id: id + '-heading', type: 'section', texts: [header], accessory: { type: 'thumbnail', url: avatarUrl } }
        : { id: id + '-heading', type: 'text_display', content: header },
    ];
    const postArt = () => gallery(id + (section.previewBannerUrl ? '-preview-cover' : '-media'), images);
    const postRows = section.cards.map((card, index): ComponentsV2Block => {
      const postId = id + '-post-' + index;
      return card.imageUrl
        ? { id: postId, type: 'section', texts: [links[index]], accessory: { type: 'thumbnail', url: card.imageUrl } }
        : { id: postId, type: 'text_display', content: links[index] };
    });
    if (!splitRecent[i]) {
      if (rows) blocks.push(...postRows);
      else if (images.length) {
        blocks.push(postArt());
        if (showcase) blocks.push({ id: id + '-recent', type: 'text_display', content: postsHeading + '\n' + list });
      }
    }
    if (useProfileButton[i]) blocks.push({ id: id + '-buttons', type: 'action_row', buttons: [
      { id: id + '-profile', label: profileLabel, url: section.profileUrl },
    ] });
    const profile: ComponentsV2Block = { id, type: 'container', accentColorHex: section.accent, blocks };
    if (!splitRecent[i]) return [profile];
    if (lead) {
      const separateLinks = separateOlderLinks && remainingLinks;
      const title = uploadsHeading(postsHeading + '\n' + leadText +
        (!separateLinks && remainingLinks ? '\n\n' + remainingLinks : ''));
      return [profile, {
        id: id + '-uploads', type: 'container', accentColorHex: section.accent,
        blocks: [
          title,
          ...(images.length ? [postArt()] : []),
          ...(hasWatchButtons ? [{ id: id + '-watch-row', type: 'action_row' as const, buttons: [
            { id: id + '-watch', label: 'Watch video', url: lead.url },
          ] }] : []),
          ...(separateLinks ? [{
            id: id + '-more-videos', type: 'text_display' as const, content: remainingLinks,
          }] : []),
        ],
      }];
    }
    const recent: ComponentsV2Block = {
      id: id + '-uploads', type: 'container', accentColorHex: section.accent,
      blocks: [
        uploadsHeading(postsHeading + (!rows ? '\n' + list : '')),
        ...(!rows && images.length ? [postArt()] : []),
        ...(rows ? postRows : []),
      ],
    };
    return [profile, recent];
  });
  const directory: ComponentsV2Block[] = isExpanded ? [{
    id: 'hub-directory', type: 'container', accentColorHex: '#5865F2',
    blocks: [
      ...directoryBlocks(),
      ...(directoryHasNext ? [{ id: 'hub-directory-controls', type: 'action_row' as const, buttons: [
        { id: 'creator-directory-open', label: 'All profiles', url: 'https://discord.com', action: 'creator_directory' as const },
      ] }] : []),
    ],
  }] : [];
  return creatorDraft([...top, ...sections, ...directory]);
}
