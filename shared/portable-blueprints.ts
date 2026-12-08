import { brandAssets, parseBrandKit, type BrandKitInput } from './brand-kits';
import { parseContentBundleDraft, type ContentBundleDraft } from './content-bundles';
import { validateCreatorHub, visibleCreatorCards, type CreatorHub } from './creator-hub';

export const BLUEPRINT_LIMIT = 24 * 1024;
export type PortableBlueprint =
  | { schema: 'intendant-blueprint'; version: 1; kind: 'brand-kit'; data: BrandKitInput }
  | { schema: 'intendant-blueprint'; version: 1; kind: 'creator-hub'; data: CreatorHub }
  | { schema: 'intendant-blueprint'; version: 1; kind: 'content-bundle'; data: ContentBundleDraft };

const schema = 'intendant-blueprint';
const badLink = () => new Error('Blueprints need public links without credentials, invite, webhook or private server references.');
function portableLink(raw: string): string {
  const url = new URL(raw);
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const segments = url.pathname.split('/').map(segment => decodeURIComponent(segment).toLowerCase());
  const discord = /(^|\.)discord(?:app)?\.com$/.test(host) || /(^|\.)discord\.gg$/.test(host) || /(^|\.)discordapp\.net$/.test(host);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !host.includes('.') ||
      /^(?:\d{1,3}\.){3}\d{1,3}$/.test(host) || /\.(local|internal|localhost|test|invalid)$/.test(host) ||
      segments.some(segment => ['webhook', 'webhooks', 'token', 'secret', 'secrets'].includes(segment)) ||
      (discord && !(['cdn.discordapp.com', 'media.discordapp.net'].includes(host) && url.pathname.startsWith('/emojis/')))) throw badLink();
  const selectors = /(^|\.)youtube\.com$/.test(host) ? ['v', 't', 'start', 'list', 'index']
    : /(^|\.)facebook\.com$/.test(host) ? ['v', 'story_fbid', 'id', 'fbid'] : [];
  // Only known public content selectors belong in a portable file. Never carry
  // bearer/signed URLs or transfer arbitrary source-server query parameters.
  if ([...url.searchParams.keys()].some(key => /(?:token|secret|session|signature|expires?|credential|^key$|^sig$|^hm$|^ex$)/i.test(key)))
    throw badLink();
  for (const key of [...url.searchParams.keys()]) {
    if (!selectors.includes(key)) url.searchParams.delete(key);
    else if (!url.searchParams.getAll(key).every(value => /^[A-Za-z0-9_-]{1,128}$/.test(value))) throw badLink();
  }
  url.hash = '';
  return url.href;
}

function portableBrand(raw: unknown): BrandKitInput {
  const input = parseBrandKit(raw);
  if (!input) throw new Error('The Brand Kit is incomplete or invalid.');
  const assets: BrandKitInput['assets'] = {};
  for (const key of brandAssets) {
    const url = input.assets[key];
    if (url) assets[key] = portableLink(url);
  }
  return { ...input, assets };
}

function portableHub(raw: unknown): CreatorHub {
  const hub = validateCreatorHub(raw);
  if (!hub.sections.length && !hub.profileLinks?.length) throw new Error('The Creator Hub has no social accounts or links.');
  return {
    ...hub,
    ...(hub.coverUrl && { coverUrl: portableLink(hub.coverUrl) }),
    ...(hub.profileLinks && { profileLinks: hub.profileLinks.map(link => ({ ...link, url: portableLink(link.url) })) }),
    sections: hub.sections.map(section => ({
      ...section, profileUrl: section.profileUrl ? portableLink(section.profileUrl) : '',
      ...(section.avatarUrl && { avatarUrl: portableLink(section.avatarUrl) }),
      ...(section.avatarOverrideUrl && { avatarOverrideUrl: portableLink(section.avatarOverrideUrl) }),
      ...(section.previewBannerUrl && { previewBannerUrl: portableLink(section.previewBannerUrl) }),
      ...(section.coverUrl && { coverUrl: portableLink(section.coverUrl) }),
      ...(section.cardOverrides && { cardOverrides: section.cardOverrides.map(override => ({
        ...override,
        url: portableLink(override.url),
        ...(override.imageUrl && { imageUrl: portableLink(override.imageUrl) }),
      })) }),
      ...(section.pinnedCards && { pinnedCards: section.pinnedCards.map(card => ({
        ...card, url: portableLink(card.url),
        ...(card.imageUrl && { imageUrl: portableLink(card.imageUrl) }),
      })) }),
      cards: section.cards.map(card => ({
        ...card, url: portableLink(card.url),
        ...(card.imageUrl && { imageUrl: portableLink(card.imageUrl) }),
      })),
    })),
  };
}

export function prepareBlueprintHub(hub: CreatorHub): CreatorHub {
  // The normal Hub save enables refresh on automatic sources. Portable imports
  // must not activate that work in a different server.
  return { ...hub, sections: hub.sections.map(section => {
    if (section.mode !== 'automatic') return section;
    const saved = { ...section, mode: 'links' as const, cards: visibleCreatorCards(section) };
    delete saved.cardOverrides;
    delete saved.pinnedCards;
    return saved;
  }) };
}

export function makeBrandBlueprint({ name, colors, cta, layout, assets }: BrandKitInput): PortableBlueprint {
  return { schema, version: 1, kind: 'brand-kit', data: portableBrand({ name, colors, cta, layout, assets }) };
}

export function makeCreatorBlueprint(hub: CreatorHub): Extract<PortableBlueprint, { kind: 'creator-hub' }> {
  return { schema, version: 1, kind: 'creator-hub', data: portableHub(hub) };
}

export function makeBundleBlueprint(raw: unknown): Extract<PortableBlueprint, { kind: 'content-bundle' }> {
  const draft = parseContentBundleDraft(raw);
  if (!draft) throw new Error('The Content Bundle is incomplete or invalid.');
  const primaryIndex = draft.links.findIndex(link => link.id === draft.primaryId);
  const links = draft.links.map((link, index) => ({ ...link, id: 'link-' + (index + 1), url: portableLink(link.url) }));
  const data = parseContentBundleDraft({ ...draft, primaryId: links[primaryIndex].id, links });
  if (!data) throw new Error('Blueprint links must stay distinct after removing tracking parameters.');
  return { schema, version: 1, kind: 'content-bundle', data };
}

export function parsePortableBlueprint(json: string): PortableBlueprint {
  if (new TextEncoder().encode(json).byteLength > BLUEPRINT_LIMIT) throw new Error('Blueprint must be 24 KB or smaller.');
  let raw: unknown;
  try { raw = JSON.parse(json); }
  catch { throw new Error('Choose an Intendant blueprint JSON file.'); }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid blueprint.');
  const { version, schema: format, kind, data } = raw as Record<string, unknown>;
  if (format !== schema || version !== 1) throw new Error('This blueprint version is not supported.');
  if (kind === 'brand-kit') return { schema, version, kind, data: portableBrand(data) };
  if (kind === 'creator-hub') return { schema, version, kind, data: portableHub(data) };
  if (kind === 'content-bundle') return makeBundleBlueprint(data);
  throw new Error('This blueprint type is not supported.');
}
