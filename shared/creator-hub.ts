import { parseCreatorFeedSource } from './creator-feed-sources';
import type { ComponentsV2Block, EmbedMessageDraft } from './types';

export const MAX_CREATOR_SECTIONS = 4;
export const MAX_CREATOR_CARDS = 3;
export interface CreatorCard {
  title: string;
  description: string;
  url: string;
  buttonLabel: string;
  imageUrl?: string;
}
export interface CreatorSection {
  mode?: 'automatic' | 'links';
  displayName?: string;
  avatarUrl?: string;
  platform: string;
  handle: string;
  profileUrl: string;
  accent: string;
  subtitle: string;
  cards: CreatorCard[];
}
export interface CreatorHub {
  title: string;
  sections: CreatorSection[];
}
export interface CreatorHubRefreshState {
  enabled: boolean;
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  nextCheckAt: string | null;
  status: string;
  publicationId: string | null;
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
    return {
      ...(mode && { mode }),
      ...(displayName && { displayName }),
      ...(avatarUrl && { avatarUrl }),
      platform: line(section.platform, 28, `${label} platform`),
      handle: '@' + handle,
      profileUrl,
      accent,
      subtitle: line(section.subtitle, 120, `${label} subtitle`, false),
      cards: section.cards.map((rawCard, cardIndex): CreatorCard => {
        const card = record(rawCard);
        const cardLabel = `${label}, post ${cardIndex + 1}`;
        return {
          title: line(card.title, 80, `${cardLabel} title`),
          description: line(card.description, 140, `${cardLabel} caption`, false),
          url: safeLink(card.url, `${cardLabel} link`),
          buttonLabel: line(card.buttonLabel, 24, `${cardLabel} button label`),
          ...(card.imageUrl ? { imageUrl: safeLink(card.imageUrl, cardLabel + ' image') } : {}),
        };
      }),
    };
  });
  return { title, sections };
}

const literal = (text: string) => text.replace(/[\\*_~`|<>]/g, '\\$&').replace(/\{\{/g, '\uFF5B\uFF5B');

/** Render the saved snapshot without doing any provider lookup. */
export function createCreatorHubDraft(hub: CreatorHub): EmbedMessageDraft {
  return {
    content: '',
    attachments: [],
    embeds: [],
    linkButtons: [],
    componentsV2: [
      ...hub.sections.map((section, i): ComponentsV2Block => {
        const id = `hub-${i}`;
        const isAutomatic = section.mode === 'automatic';
        const images = isAutomatic ? section.cards.filter(card => !!card.imageUrl) : [];
        const buttons = (!isAutomatic ? section.cards : []).map((card, c) => ({ id: `${id}-link-${c}`, label: `${c + 1}. ${card.buttonLabel}`, url: card.url }));
        if (section.profileUrl) buttons.unshift({ id: `${id}-profile`, label: 'Profile', url: section.profileUrl });
        const sectionTitle = `${i === 0 ? `# ${literal(hub.title)}\n` : ''}## ${literal(section.platform)} \u00b7 ${literal(section.handle)}${section.displayName && section.displayName !== section.handle ? `\n${literal(section.displayName)}` : ''}${section.subtitle ? `\n${literal(section.subtitle)}` : ''}`;
        const recentLinks = isAutomatic ? section.cards.map(card =>
          '[' + literal(card.title).replaceAll('[', '\\[').replaceAll(']', '\\]') + '](<' + card.url + '>)').join('\n') : '';
        const headingText = recentLinks ? sectionTitle + '\n\n' + recentLinks : sectionTitle;
        return {
          id,
          type: 'container',
          accentColorHex: section.accent,
          blocks: [
            isAutomatic && section.avatarUrl
              ? { id: id + '-heading', type: 'section', texts: [headingText], accessory: { type: 'thumbnail', url: section.avatarUrl } }
              : { id: id + '-heading', type: 'text_display', content: headingText },
            ...(!isAutomatic ? section.cards : []).map((card, c): ComponentsV2Block => ({
              id: `${id}-post-${c}`, type: 'text_display',
              content: `**${c + 1}. ${literal(card.title)}**${card.description ? `\n${literal(card.description)}` : ''}`,
            })),
            ...(images.length ? [{ id: id + '-media', type: 'media_gallery' as const, items: images.map((card, c) => ({ id: id + '-image-' + c, url: card.imageUrl!, description: card.title })) }] : []),
            ...(buttons.length > 0 ? [{ id: `${id}-buttons`, type: 'action_row' as const, buttons }] : []),
          ],
        };
      }),
    ],
  };
}
