import type { ClassicEmbedSpec, ComponentsV2Block, EmbedLinkButtonSpec, EmbedMessageDraft, EmbedMessageMode, TemplateSampleVariables } from '../../shared/types';

export const maxStudioShelfDrafts = 12;
export const maxStudioShelfName = 60;
const maxDraftSize = 48_000;
const maxShelfSize = maxStudioShelfDrafts * (maxDraftSize + 500);
type Dict = Record<string, unknown>;
type Storage = Pick<StorageLike, 'getItem' | 'setItem'>;
interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface StudioShelfDraft {
  id: string;
  name: string;
  savedAt: string;
  mode: EmbedMessageMode;
  payload: EmbedMessageDraft;
  sampleVars: TemplateSampleVariables;
}

const record = (x: unknown): Dict => {
  if (x === null || Array.isArray(x) || typeof x !== 'object') throw new Error('Invalid draft');
  return x as Dict;
};
const string = (x: unknown): string => {
  if (typeof x !== 'string') throw new Error('Invalid draft text');
  return x;
};
const bool = (x: unknown): boolean => {
  if (typeof x !== 'boolean') throw new Error('Invalid draft option');
  return x;
};
const list = <T>(x: unknown, map: (value: unknown) => T, max = 64): T[] => {
  if (!Array.isArray(x) || x.length > max) throw new Error('Invalid draft list');
  return x.map(map);
};
const optional = <T>(x: unknown, map: (value: unknown) => T) => x === undefined ? undefined : map(x);
const choice = <T extends string | number>(x: unknown, values: readonly T[]) => {
  if (!values.includes(x as T)) throw new Error('Invalid draft option');
  return x as T;
};

export function studioShelfKey(account: string | undefined, guild: string | undefined, fixture: boolean) {
  if (!account || !guild || account.length > 80 || guild.length > 80) return null;
  return ['intendant:studio-draft-shelf:v1', fixture ? 'fixture' : 'live', encodeURIComponent(account), encodeURIComponent(guild)].join(':');
}

export function studioShelfName(name: string) { return name.trim().replace(/\s+/g, ' '); }
export function sameStudioShelfName(a: string, b: string) {
  return a.normalize('NFKC').toLowerCase() === b.normalize('NFKC').toLowerCase();
}

function url(x: unknown) {
  const raw = string(x);
  if (/^\s*(?:blob|data|file):/i.test(raw)) throw new Error('Replace temporary or inline media URLs before saving.');
  let parsed: URL;
  try { parsed = new URL(raw); } catch { return raw; } // Permit variables and unfinished fields.
  if (parsed.username || parsed.password ||
    /(?:^|\/)webhooks(?:\/|$)/i.test(parsed.pathname) ||
    [...parsed.searchParams.keys()].some(key => /^(?:token|access_token|api[_-]?key|signature|x-amz-.+|x-goog-.+)$/i.test(key))) {
    throw new Error('Remove URLs containing access credentials before saving.');
  }
  return raw;
}

function linkButton(value: unknown): EmbedLinkButtonSpec {
  const v = record(value);
  return { id: string(v.id), label: string(v.label), url: url(v.url) };
}

function classic(value: unknown): ClassicEmbedSpec {
  const v = record(value);
  return {
    id: string(v.id), authorName: optional(v.authorName, string), authorUrl: optional(v.authorUrl, url),
    authorIconUrl: optional(v.authorIconUrl, url), title: optional(v.title, string), url: optional(v.url, url),
    description: optional(v.description, string), colorHex: optional(v.colorHex, string),
    thumbnailUrl: optional(v.thumbnailUrl, url), imageUrl: optional(v.imageUrl, url),
    fields: list(v.fields, value => {
      const field = record(value);
      return {
        id: string(field.id), name: string(field.name), value: string(field.value), inline: bool(field.inline),
        missingBehavior: optional(field.missingBehavior, x => choice(x, ['hide_field', 'fallback'] as const)),
        fallback: optional(field.fallback, string),
      };
    }),
    footerText: optional(v.footerText, string), footerIconUrl: optional(v.footerIconUrl, url),
    timestampMode: optional(v.timestampMode, x => choice(x, ['none', 'now', 'event', 'custom'] as const)),
    customTimestamp: optional(v.customTimestamp, string),
  };
}

function component(value: unknown, depth = 0): ComponentsV2Block {
  const v = record(value);
  const id = string(v.id);
  switch (v.type) {
    case 'text_display': return { id, type: v.type, content: string(v.content) };
    case 'separator': return { id, type: v.type, divider: bool(v.divider), spacing: choice(v.spacing, [1, 2] as const) };
    case 'media_gallery': return { id, type: v.type, items: list(v.items, raw => {
      const item = record(raw);
      return { id: string(item.id), url: url(item.url), description: optional(item.description, string), spoiler: optional(item.spoiler, bool) };
    }) };
    case 'section': return { id, type: v.type, texts: list(v.texts, string), accessory: optional(v.accessory, raw => {
      const a = record(raw);
      return a.type === 'thumbnail'
        ? { type: a.type, url: url(a.url), description: optional(a.description, string) }
        : { type: choice(a.type, ['link_button'] as const), label: string(a.label), url: url(a.url) };
    }) };
    case 'action_row': return { id, type: v.type, buttons: list(v.buttons, linkButton) };
    case 'container':
      if (depth > 0) throw new Error('Containers cannot be nested.');
      return { id, type: v.type, accentColorHex: optional(v.accentColorHex, string), spoiler: optional(v.spoiler, bool), blocks: list(v.blocks, x => component(x, depth + 1)) };
    default: throw new Error('Invalid draft block');
  }
}

export function studioShelfHasContent(payload: EmbedMessageDraft) {
  return Boolean(payload.content.trim() || payload.embeds.length || payload.linkButtons.length ||
    payload.componentsV2.length || payload.attachments.length || payload.suppressEmbeds);
}

function parse(value: unknown): StudioShelfDraft {
  const v = record(value);
  const id = string(v.id);
  const name = studioShelfName(string(v.name));
  const savedAt = string(v.savedAt);
  if (!/^[0-9a-f-]{36}$/.test(id) || !name || name.length > maxStudioShelfName || !Number.isFinite(Date.parse(savedAt))) {
    throw new Error('Invalid saved draft details');
  }
  const msg = record(v.payload);
  const payload: EmbedMessageDraft = {
    content: string(msg.content), embeds: list(msg.embeds, classic), linkButtons: list(msg.linkButtons, linkButton),
    attachments: list(msg.attachments, raw => {
      const a = record(raw);
      return { mediaAssetId: string(a.mediaAssetId), filename: string(a.filename), description: optional(a.description, string) };
    }),
    componentsV2: list(msg.componentsV2, x => component(x)), suppressEmbeds: optional(msg.suppressEmbeds, bool),
  };
  const pairs = Object.entries(record(v.sampleVars));
  if (pairs.length > 64) throw new Error('Too many sample variables.');
  const sampleVars = Object.fromEntries(pairs.filter(([key]) => /^[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(key)).map(([key, value]) =>
    [key, key.startsWith('media.') ? url(value) : string(value)]));
  const draft = { id, name, savedAt, mode: choice(v.mode, ['classic', 'components_v2'] as const), payload, sampleVars };
  if (JSON.stringify(draft).length > maxDraftSize) throw new Error('This draft is too large to save in this browser.');
  return draft;
}

export function makeStudioShelfDraft(input: StudioShelfDraft) {
  return parse(input);
}

export function readStudioShelf(storage: Storage, key: string): StudioShelfDraft[] {
  const raw = storage.getItem(key);
  if (!raw) return [];
  if (raw.length > maxShelfSize) return [];
  let decoded: unknown;
  try { decoded = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(decoded)) return [];
  const entries: StudioShelfDraft[] = [];
  for (const value of decoded.slice(0, maxStudioShelfDrafts)) {
    try {
      const entry = parse(value);
      if (!entries.some(other => other.id === entry.id || sameStudioShelfName(other.name, entry.name))) entries.push(entry);
    } catch { /* Keep other drafts accessible when one row is damaged. */ }
  }
  return entries;
}

export function writeStudioShelf(storage: Storage, key: string, drafts: StudioShelfDraft[]) {
  const serialized = JSON.stringify(drafts);
  if (drafts.length > maxStudioShelfDrafts || serialized.length > maxShelfSize) throw new Error('The draft shelf is full.');
  storage.setItem(key, serialized);
}

