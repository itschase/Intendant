import type {
  ClassicEmbedSpec,
  ComponentsV2Block,
  EmbedAttachmentSpec,
  EmbedLinkButtonSpec,
  EmbedMessageDraft,
  EmbedMessageMode,
  EmbedTemplateCategory,
  GuildMediaAsset,
  PublishSenderMode,
  TemplateSampleVariables,
} from './types';

export const DISCORD_IS_COMPONENTS_V2_FLAG = 1 << 15; // 32768
export const DISCORD_SUPPRESS_EMBEDS_FLAG = 1 << 2; // 4

export const DISCORD_LIMITS = {
  CONTENT_MAX: 2000,
  EMBEDS_MAX: 10,
  EMBED_TOTAL_CHARS_MAX: 6000,
  EMBED_TITLE_MAX: 256,
  EMBED_DESCRIPTION_MAX: 4096,
  EMBED_FIELDS_MAX: 25,
  EMBED_FIELD_NAME_MAX: 256,
  EMBED_FIELD_VALUE_MAX: 1024,
  EMBED_FOOTER_TEXT_MAX: 2048,
  EMBED_AUTHOR_NAME_MAX: 256,
  BUTTON_LABEL_MAX: 80,
  ACTION_ROW_BUTTONS_MAX: 5,
  ATTACHMENTS_MAX: 10,
  V2_TOTAL_COMPONENTS_MAX: 40,
  V2_TEXT_TOTAL_MAX: 4000,
  V2_MEDIA_GALLERY_MAX: 10,
} as const;

export type VariableValueType = 'string' | 'id' | 'url' | 'timestamp';

export interface TemplateVariableSpec {
  key: string;
  group: 'server' | 'source' | 'author' | 'event' | 'media' | 'timestamp';
  label: string;
  valueType: VariableValueType;
  example: string;
  description: string;
}

export const TEMPLATE_VARIABLE_CATALOG: readonly TemplateVariableSpec[] = [
  {
    key: 'server.name',
    group: 'server',
    label: 'Server name',
    valueType: 'string',
    example: 'Alder Operations',
    description: 'Verified Discord server name.',
  },
  {
    key: 'server.id',
    group: 'server',
    label: 'Server ID',
    valueType: 'id',
    example: '100000000000000001',
    description: 'Discord guild snowflake ID.',
  },
  {
    key: 'source.name',
    group: 'source',
    label: 'Source name',
    valueType: 'string',
    example: 'AlderLive',
    description: 'Creator channel, feed, or repository display name.',
  },
  {
    key: 'source.handle',
    group: 'source',
    label: 'Source handle',
    valueType: 'string',
    example: 'alderlive',
    description: 'Canonical handle or slug for the source.',
  },
  {
    key: 'source.provider',
    group: 'source',
    label: 'Provider',
    valueType: 'string',
    example: 'Twitch',
    description: 'Platform label (Twitch, YouTube, RSS, etc.).',
  },
  {
    key: 'author.name',
    group: 'author',
    label: 'Author name',
    valueType: 'string',
    example: 'Alder Studio',
    description: 'Author, broadcaster, or publisher name.',
  },
  {
    key: 'author.avatarUrl',
    group: 'author',
    label: 'Author avatar URL',
    valueType: 'url',
    example: 'https://static-cdn.jtvnw.net/user-default-pictures-uv/29936122-7f95-4b11-9c7e-6e49e8a8a7be-profile_image-300x300.png',
    description: 'Verified HTTPS author avatar URL.',
  },
  {
    key: 'member.name',
    group: 'event',
    label: 'Server member name',
    valueType: 'string',
    example: 'Aster Lin',
    description: 'Name of the member in a server announcement, when available.',
  },
  {
    key: 'event.title',
    group: 'event',
    label: 'Event title',
    valueType: 'string',
    example: 'Patch 2.4 Developer Stream & Q&A',
    description: 'Stream title, upload title, or announcement headline.',
  },
  {
    key: 'event.summary',
    group: 'event',
    label: 'Event summary',
    valueType: 'string',
    example: 'Live walkthrough of the release notes and upcoming schedule.',
    description: 'Short description or summary text.',
  },
  {
    key: 'event.category',
    group: 'event',
    label: 'Category / game',
    valueType: 'string',
    example: 'Software and Game Development',
    description: 'Game, category, or feed tag when provided by source.',
  },
  {
    key: 'event.type',
    group: 'event',
    label: 'Event type',
    valueType: 'string',
    example: 'stream.online',
    description: 'Normalized provider event key.',
  },
  {
    key: 'event.url',
    group: 'event',
    label: 'Event URL',
    valueType: 'url',
    example: 'https://www.twitch.tv/alderlive',
    description: 'Canonical public HTTPS URL for the stream, video, or article.',
  },
  {
    key: 'media.thumbnailUrl',
    group: 'media',
    label: 'Thumbnail URL',
    valueType: 'url',
    example: 'https://cdn.example.com/alder/thumb.png',
    description: 'Permitted HTTPS thumbnail artwork URL.',
  },
  {
    key: 'media.imageUrl',
    group: 'media',
    label: 'Main artwork URL',
    valueType: 'url',
    example: 'https://cdn.example.com/alder/banner.png',
    description: 'Permitted HTTPS main image or branded card URL.',
  },
  {
    key: 'timestamp.iso',
    group: 'timestamp',
    label: 'Timestamp (ISO)',
    valueType: 'timestamp',
    example: '2026-12-05T18:00:00.000Z',
    description: 'ISO 8601 event or publication timestamp.',
  },
] as const;

const ALLOWED_VAR_MAP = new Map<string, TemplateVariableSpec>(
  TEMPLATE_VARIABLE_CATALOG.map((spec) => [spec.key, spec]),
);

export const DISCORD_GENERATED_FIELDS = [
  'provider',
  'video',
  'proxy_url',
  'proxyUrl',
  'type',
] as const;

export interface EmbedValidationIssue {
  path: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface EmbedValidationStats {
  contentLength: number;
  embedCount: number;
  totalEmbedChars: number;
  fieldCount: number;
  componentCount: number;
  v2TextLength: number;
  attachmentCount: number;
}

export interface EmbedValidationResult {
  valid: boolean;
  errors: EmbedValidationIssue[];
  warnings: EmbedValidationIssue[];
  stats: EmbedValidationStats;
  rendered: EmbedMessageDraft;
  discordPayload: Record<string, unknown>;
}

/**
 * Prevents untrusted provider or draft strings from becoming Discord pings (@everyone, @here, role/user mentions).
 */
export function escapeDiscordMentions(value: string): string {
  return value
    .replace(/@everyone/gi, '@\u200Beveryone')
    .replace(/@here/gi, '@\u200Bhere')
    .replace(/<@([!&]?\d+)>/g, '<@\u200B$1>');
}

export function isValidSafeExternalUrl(raw: string, allowHttp = false): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.length > 500) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  const allowedProtocols = allowHttp ? ['https:', 'http:'] : ['https:'];
  if (!allowedProtocols.includes(parsed.protocol)) return false;
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host.startsWith('169.254.')
  ) {
    return false;
  }
  return true;
}

export function validateDiscordMediaUrl(
  raw: string,
  options: { allowAttachmentScheme?: boolean; allowGuildMediaRef?: boolean } = {},
): { ok: boolean; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true };
  if (options.allowAttachmentScheme && /^attachment:\/\/[A-Za-z0-9._-]{1,80}$/.test(trimmed)) {
    if (/\.svg$/i.test(trimmed)) {
      return { ok: false, error: 'SVG attachments are blocked for security.' };
    }
    return { ok: true };
  }
  if (options.allowGuildMediaRef && /^guild_media:[A-Za-z0-9_-]{3,80}$/.test(trimmed)) {
    return { ok: true };
  }
  if (!isValidSafeExternalUrl(trimmed, false)) {
    return {
      ok: false,
      error: 'Media URLs must use public https:// without local/private addresses or credentials.',
    };
  }
  if (/\.svg(?:$|\?)/i.test(new URL(trimmed).pathname)) {
    return { ok: false, error: 'SVG images are blocked. Use PNG, WebP, JPG, or GIF.' };
  }
  return { ok: true };
}

export function resolveGuildMediaReference(
  rawUrl: string | undefined,
  mediaAssets: GuildMediaAsset[],
): string | undefined {
  if (!rawUrl) return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('guild_media:')) {
    const assetId = trimmed.slice('guild_media:'.length);
    const asset = mediaAssets.find((a) => a.id === assetId);
    return asset ? asset.discordFetchUrl : undefined;
  }
  return trimmed;
}

export function interpolateTemplateString(
  template: string | undefined,
  variables: TemplateSampleVariables,
  options: {
    expectUrl?: boolean;
    escapeMentions?: boolean;
    fallback?: string;
  } = {},
): { text: string; hadMissing: boolean; unknownTokens: string[] } {
  if (!template) return { text: '', hadMissing: false, unknownTokens: [] };
  let hadMissing = false;
  const unknownTokens: string[] = [];

  const replaced = template.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_full, key: string) => {
    const spec = ALLOWED_VAR_MAP.get(key);
    if (!spec) {
      unknownTokens.push(key);
      return '';
    }
    const rawVal = variables[key];
    if (typeof rawVal !== 'string' || rawVal.trim().length === 0) {
      hadMissing = true;
      return '';
    }
    const val = rawVal.trim();
    if (spec.valueType === 'url' || options.expectUrl) {
      if (!isValidSafeExternalUrl(val, false)) {
        hadMissing = true;
        return '';
      }
      return val;
    }
    return options.escapeMentions !== false ? escapeDiscordMentions(val) : val;
  });

  const cleaned = replaced.trim();
  if (!cleaned && hadMissing && options.fallback) {
    return {
      text: options.escapeMentions !== false ? escapeDiscordMentions(options.fallback) : options.fallback,
      hadMissing,
      unknownTokens,
    };
  }
  return { text: replaced, hadMissing, unknownTokens };
}

export function parseColorHexToInt(hex: string | undefined): number | null {
  if (!hex || !hex.trim()) return null;
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return null;
  return Number.parseInt(cleaned, 16);
}

export function detectDisallowedDiscordGeneratedFields(
  input: unknown,
  path = 'payload',
): string[] {
  const hits: string[] = [];
  if (!input || typeof input !== 'object') return hits;
  if (Array.isArray(input)) {
    input.forEach((item, idx) => {
      hits.push(...detectDisallowedDiscordGeneratedFields(item, `${path}[${idx}]`));
    });
    return hits;
  }
  const obj = input as Record<string, unknown>;
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'provider' || k === 'video' || k === 'proxy_url' || k === 'proxyUrl') {
      hits.push(`${path}.${k}`);
    }
    if (v && typeof v === 'object') {
      hits.push(...detectDisallowedDiscordGeneratedFields(v, `${path}.${k}`));
    }
  }
  return hits;
}

function countV2BlockStats(
  blocks: ComponentsV2Block[],
  depth = 0,
  basePath = 'componentsV2',
): { count: number; textLength: number; errors: EmbedValidationIssue[] } {
  let count = 0;
  let textLength = 0;
  const errors: EmbedValidationIssue[] = [];

  for (let i = 0; i < blocks.length; i += 1) {
    const b = blocks[i];
    const path = `${basePath}[${i}]`;
    count += 1;
    if (b.type === 'text_display') {
      textLength += b.content.length;
      if (!b.content.trim()) {
        errors.push({
          path: `${path}.content`,
          message: 'Text Display block cannot be empty.',
          severity: 'error',
        });
      }
    } else if (b.type === 'media_gallery') {
      if (b.items.length === 0) {
        errors.push({
          path: `${path}.items`,
          message: 'Media Gallery requires at least 1 image item.',
          severity: 'error',
        });
      }
      if (b.items.length > DISCORD_LIMITS.V2_MEDIA_GALLERY_MAX) {
        errors.push({
          path: `${path}.items`,
          message: `Media Gallery allows at most ${DISCORD_LIMITS.V2_MEDIA_GALLERY_MAX} items.`,
          severity: 'error',
        });
      }
      for (const item of b.items) {
        count += 1;
        const urlCheck = validateDiscordMediaUrl(item.url, {
          allowAttachmentScheme: true,
          allowGuildMediaRef: true,
        });
        if (!item.url.trim() || !urlCheck.ok) {
          errors.push({
            path: `${path}.items`,
            message: urlCheck.error ?? 'Media Gallery item URL is required.',
            severity: 'error',
          });
        }
      }
    } else if (b.type === 'section') {
      if (b.texts.length === 0 || b.texts.length > 3) {
        errors.push({
          path: `${path}.texts`,
          message: 'Section supports 1 to 3 text blocks.',
          severity: 'error',
        });
      }
      for (const [textIndex, t] of b.texts.entries()) {
        if (!t.trim()) errors.push({ path: `${path}.texts[${textIndex}]`, message: 'Section paragraph cannot be empty.', severity: 'error' });
        count += 1;
        textLength += t.length;
      }
      if (!b.accessory) errors.push({ path: `${path}.accessory`, message: 'A section needs an image or link button. Use a text display for text alone.', severity: 'error' });
      if (b.accessory) {
        count += 1;
        if (b.accessory.type === 'link_button') {
          if (!b.accessory.label.trim() || b.accessory.label.length > DISCORD_LIMITS.BUTTON_LABEL_MAX) {
            errors.push({
              path: `${path}.accessory.label`,
              message: `Section button label must be 1-${DISCORD_LIMITS.BUTTON_LABEL_MAX} characters.`,
              severity: 'error',
            });
          }
          if (!isValidSafeExternalUrl(b.accessory.url, false)) {
            errors.push({
              path: `${path}.accessory.url`,
              message: 'Section button URL must be a valid public HTTPS URL.',
              severity: 'error',
            });
          }
        } else if (b.accessory.type === 'thumbnail') {
          const check = validateDiscordMediaUrl(b.accessory.url, {
            allowAttachmentScheme: true,
            allowGuildMediaRef: true,
          });
          if (!b.accessory.url.trim() || !check.ok) {
            errors.push({
              path: `${path}.accessory.url`,
              message: check.error ?? 'Section thumbnail requires a valid image URL.',
              severity: 'error',
            });
          }
        }
      }
    } else if (b.type === 'action_row') {
      if (b.buttons.length === 0 || b.buttons.length > DISCORD_LIMITS.ACTION_ROW_BUTTONS_MAX) {
        errors.push({
          path: `${path}.buttons`,
          message: `Action row supports 1-${DISCORD_LIMITS.ACTION_ROW_BUTTONS_MAX} link buttons.`,
          severity: 'error',
        });
      }
      for (const btn of b.buttons) {
        count += 1;
        if (!btn.label.trim() || btn.label.length > DISCORD_LIMITS.BUTTON_LABEL_MAX) {
          errors.push({
            path: `${path}.buttons`,
            message: `Button label must be 1-${DISCORD_LIMITS.BUTTON_LABEL_MAX} characters.`,
            severity: 'error',
          });
        }
        if (btn.action !== 'creator_directory' && !isValidSafeExternalUrl(btn.url, false)) {
          errors.push({
            path: `${path}.buttons`,
            message: `Link button "${btn.label || 'Untitled'}" requires a valid public HTTPS URL.`,
            severity: 'error',
          });
        }
      }
    } else if (b.type === 'container') {
      if (depth >= 1) {
        errors.push({
          path,
          message: 'Nested containers inside containers are not allowed in Discord Components V2.',
          severity: 'error',
        });
      }
      if (b.accentColorHex && parseColorHexToInt(b.accentColorHex) === null) {
        errors.push({
          path: `${path}.accentColorHex`,
          message: 'Container accent color must be #RRGGBB hex.',
          severity: 'error',
        });
      }
      if (b.blocks.length === 0) errors.push({ path, message: 'Add a block inside the Card.', severity: 'error' });
      const inner = countV2BlockStats(b.blocks, depth + 1, `${path}.blocks`);
      count += inner.count;
      textLength += inner.textLength;
      errors.push(...inner.errors);
    }
  }

  return { count, textLength, errors };
}

function renderV2Blocks(
  blocks: ComponentsV2Block[],
  variables: TemplateSampleVariables,
  mediaAssets: GuildMediaAsset[],
  unknownTokens: Set<string>,
): ComponentsV2Block[] {
  const out: ComponentsV2Block[] = [];
  for (const b of blocks) {
    if (b.type === 'text_display') {
      const r = interpolateTemplateString(b.content, variables);
      r.unknownTokens.forEach((t) => unknownTokens.add(t));
      out.push({ ...b, content: r.text });
    } else if (b.type === 'separator') {
      out.push({ ...b });
    } else if (b.type === 'media_gallery') {
      const items = b.items
        .map((item) => {
          const r = interpolateTemplateString(item.url, variables, { expectUrl: true });
          r.unknownTokens.forEach((t) => unknownTokens.add(t));
          const resolved = resolveGuildMediaReference(r.text, mediaAssets) ?? r.text;
          const desc = item.description
            ? interpolateTemplateString(item.description, variables)
            : null;
          desc?.unknownTokens.forEach((t) => unknownTokens.add(t));
          return {
            ...item,
            url: resolved,
            description: desc ? desc.text : undefined,
          };
        });
      out.push({ ...b, items });
    } else if (b.type === 'section') {
      const texts = b.texts.map((t) => {
        const r = interpolateTemplateString(t, variables);
        r.unknownTokens.forEach((k) => unknownTokens.add(k));
        return r.text;
      });
      let accessory = b.accessory;
      if (accessory?.type === 'thumbnail') {
        const u = interpolateTemplateString(accessory.url, variables, { expectUrl: true });
        u.unknownTokens.forEach((k) => unknownTokens.add(k));
        const resolved = resolveGuildMediaReference(u.text, mediaAssets) ?? u.text;
        accessory = resolved ? { ...accessory, url: resolved } : undefined;
      } else if (accessory?.type === 'link_button') {
        const u = interpolateTemplateString(accessory.url, variables, { expectUrl: true });
        const lbl = interpolateTemplateString(accessory.label, variables);
        u.unknownTokens.forEach((k) => unknownTokens.add(k));
        lbl.unknownTokens.forEach((k) => unknownTokens.add(k));
        accessory = u.text
          ? { type: 'link_button', label: lbl.text || 'Open link', url: u.text }
          : undefined;
      }
      out.push({ ...b, texts, accessory });
    } else if (b.type === 'action_row') {
      const buttons: EmbedLinkButtonSpec[] = [];
      for (const btn of b.buttons) {
        const lbl = interpolateTemplateString(btn.label, variables);
        const url = interpolateTemplateString(btn.url, variables, { expectUrl: true });
        lbl.unknownTokens.forEach((k) => unknownTokens.add(k));
        url.unknownTokens.forEach((k) => unknownTokens.add(k));
        buttons.push({ id: btn.id, label: lbl.text.trim(), url: url.text.trim(), ...(btn.action === 'creator_directory' && { action: btn.action }) });
      }
      out.push({ ...b, buttons });
    } else if (b.type === 'container') {
      out.push({
        ...b,
        blocks: renderV2Blocks(b.blocks, variables, mediaAssets, unknownTokens),
      });
    }
  }
  return out;
}

function toDiscordV2Components(blocks: ComponentsV2Block[]): Array<Record<string, unknown>> {
  return blocks.map((b) => {
    switch (b.type) {
      case 'text_display':
        return { type: 10, content: b.content };
      case 'separator':
        return { type: 14, divider: b.divider, spacing: b.spacing };
      case 'media_gallery':
        return {
          type: 12,
          items: b.items.map((item) => ({
            media: { url: item.url },
            description: item.description || undefined,
            spoiler: item.spoiler || false,
          })),
        };
      case 'section': {
        const section: Record<string, unknown> = {
          type: 9,
          components: b.texts.map((content) => ({ type: 10, content })),
        };
        if (b.accessory?.type === 'thumbnail') {
          section.accessory = {
            type: 11,
            media: { url: b.accessory.url },
            description: b.accessory.description || undefined,
          };
        } else if (b.accessory?.type === 'link_button') {
          section.accessory = {
            type: 2,
            style: 5,
            label: b.accessory.label,
            url: b.accessory.url,
          };
        }
        return section;
      }
      case 'action_row':
        return {
          type: 1,
          components: b.buttons.map((btn) => btn.action === 'creator_directory' ? { type: 2, style: 2, label: btn.label, custom_id: 'ich:0' } : ({
            type: 2,
            style: 5,
            label: btn.label,
            url: btn.url,
          })),
        };
      case 'container': {
        const accent = parseColorHexToInt(b.accentColorHex);
        return {
          type: 17,
          accent_color: accent ?? undefined,
          spoiler: b.spoiler || false,
          components: toDiscordV2Components(b.blocks),
        };
      }
    }
  });
}

export function validateAndRenderEmbedDraft(params: {
  messageMode: EmbedMessageMode;
  draft: EmbedMessageDraft;
  variables?: TemplateSampleVariables;
  senderMode?: PublishSenderMode;
  mediaAssets?: GuildMediaAsset[];
  nowIso?: string;
}): EmbedValidationResult {
  const variables = params.variables ?? {};
  const mediaAssets = params.mediaAssets ?? [];
  const nowIso = params.nowIso ?? new Date().toISOString();
  const errors: EmbedValidationIssue[] = [];
  const warnings: EmbedValidationIssue[] = [];
  const unknownTokens = new Set<string>();

  const disallowed = detectDisallowedDiscordGeneratedFields(params.draft);
  for (const fieldPath of disallowed) {
    errors.push({
      path: fieldPath,
      message: `Discord-generated field "${fieldPath}" is read-only and excluded from editable templates.`,
      severity: 'error',
    });
  }

  // Validate attachments against guild media library
  const attachments: EmbedAttachmentSpec[] = (params.draft.attachments ?? []).slice(
    0,
    DISCORD_LIMITS.ATTACHMENTS_MAX,
  );
  if ((params.draft.attachments?.length ?? 0) > DISCORD_LIMITS.ATTACHMENTS_MAX) {
    errors.push({
      path: 'attachments',
      message: `Discord allows at most ${DISCORD_LIMITS.ATTACHMENTS_MAX} attachments per message.`,
      severity: 'error',
    });
  }

  if (params.messageMode === 'components_v2') {
    if (params.draft.content.trim().length > 0 || (params.draft.embeds?.length ?? 0) > 0) {
      errors.push({
        path: 'messageMode',
        message: 'Components V2 messages cannot include top-level content or classic embeds (IS_COMPONENTS_V2 forbids them).',
        severity: 'error',
      });
    }
    if (params.senderMode === 'existing_webhook') {
      errors.push({
        path: 'senderMode',
        message: 'Existing non-application webhooks cannot send Components V2 payloads reliably. Choose Send as Intendant or Create a managed webhook.',
        severity: 'error',
      });
    }

    const renderedV2 = renderV2Blocks(
      params.draft.componentsV2 ?? [],
      variables,
      mediaAssets,
      unknownTokens,
    );
    const v2Stats = countV2BlockStats(renderedV2);
    errors.push(...v2Stats.errors);

    if (renderedV2.length === 0 && attachments.length === 0) {
      errors.push({
        path: 'componentsV2',
        message: 'Add at least one Components V2 block before previewing or publishing.',
        severity: 'error',
      });
    }
    if (v2Stats.count > DISCORD_LIMITS.V2_TOTAL_COMPONENTS_MAX) {
      errors.push({
        path: 'componentsV2',
        message: `Components V2 messages support at most ${DISCORD_LIMITS.V2_TOTAL_COMPONENTS_MAX} total components (${v2Stats.count} present).`,
        severity: 'error',
      });
    }
    if (v2Stats.textLength > DISCORD_LIMITS.V2_TEXT_TOTAL_MAX) {
      errors.push({
        path: 'componentsV2',
        message: `Total text across Components V2 text displays cannot exceed ${DISCORD_LIMITS.V2_TEXT_TOTAL_MAX} characters.`,
        severity: 'error',
      });
    }
    for (const key of unknownTokens) {
      warnings.push({
        path: 'variables',
        message: `Unknown variable "{{${key}}}" was stripped (not in typed variable catalog).`,
        severity: 'warning',
      });
    }

    const rendered: EmbedMessageDraft = {
      content: '',
      embeds: [],
      linkButtons: [],
      attachments,
      componentsV2: renderedV2,
    };

    const discordPayload: Record<string, unknown> = {
      flags: DISCORD_IS_COMPONENTS_V2_FLAG,
      components: toDiscordV2Components(renderedV2),
    };

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      stats: {
        contentLength: 0,
        embedCount: 0,
        totalEmbedChars: 0,
        fieldCount: 0,
        componentCount: v2Stats.count,
        v2TextLength: v2Stats.textLength,
        attachmentCount: attachments.length,
      },
      rendered,
      discordPayload,
    };
  }

  // Classic mode validation & rendering
  const renderedContentRes = interpolateTemplateString(params.draft.content, variables);
  renderedContentRes.unknownTokens.forEach((t) => unknownTokens.add(t));
  const renderedContent = renderedContentRes.text.trimEnd();

  if (renderedContent.length > DISCORD_LIMITS.CONTENT_MAX) {
    errors.push({
      path: 'content',
      message: `Message content exceeds ${DISCORD_LIMITS.CONTENT_MAX} characters (${renderedContent.length}).`,
      severity: 'error',
    });
  }

  const rawEmbeds = params.draft.embeds ?? [];
  if (rawEmbeds.length > DISCORD_LIMITS.EMBEDS_MAX) {
    errors.push({
      path: 'embeds',
      message: `Discord allows at most ${DISCORD_LIMITS.EMBEDS_MAX} embeds per message.`,
      severity: 'error',
    });
  }

  let totalEmbedChars = 0;
  let totalFields = 0;
  const renderedEmbeds: ClassicEmbedSpec[] = [];

  for (let i = 0; i < rawEmbeds.length; i += 1) {
    const e = rawEmbeds[i];
    const authorNameRes = interpolateTemplateString(e.authorName, variables);
    const authorUrlRes = interpolateTemplateString(e.authorUrl, variables, { expectUrl: true });
    const authorIconRes = interpolateTemplateString(e.authorIconUrl, variables, { expectUrl: true });
    const titleRes = interpolateTemplateString(e.title, variables);
    const urlRes = interpolateTemplateString(e.url, variables, { expectUrl: true });
    const descRes = interpolateTemplateString(e.description, variables);
    const thumbRes = interpolateTemplateString(e.thumbnailUrl, variables, { expectUrl: true });
    const imgRes = interpolateTemplateString(e.imageUrl, variables, { expectUrl: true });
    const footerRes = interpolateTemplateString(e.footerText, variables);
    const footerIconRes = interpolateTemplateString(e.footerIconUrl, variables, { expectUrl: true });

    [
      authorNameRes,
      authorUrlRes,
      authorIconRes,
      titleRes,
      urlRes,
      descRes,
      thumbRes,
      imgRes,
      footerRes,
      footerIconRes,
    ].forEach((r) => r.unknownTokens.forEach((t) => unknownTokens.add(t)));

    const authorName = authorNameRes.text.trim();
    const authorUrl = authorUrlRes.text.trim();
    const authorIconUrl = resolveGuildMediaReference(authorIconRes.text.trim(), mediaAssets) ?? authorIconRes.text.trim();
    const title = titleRes.text.trim();
    const url = urlRes.text.trim();
    const description = descRes.text;
    const thumbnailUrl = resolveGuildMediaReference(thumbRes.text.trim(), mediaAssets) ?? thumbRes.text.trim();
    const imageUrl = resolveGuildMediaReference(imgRes.text.trim(), mediaAssets) ?? imgRes.text.trim();
    const footerText = footerRes.text.trim();
    const footerIconUrl = resolveGuildMediaReference(footerIconRes.text.trim(), mediaAssets) ?? footerIconRes.text.trim();

    if (authorName.length > DISCORD_LIMITS.EMBED_AUTHOR_NAME_MAX) {
      errors.push({
        path: `embeds[${i}].authorName`,
        message: `Embed #${i + 1} author name exceeds ${DISCORD_LIMITS.EMBED_AUTHOR_NAME_MAX} characters.`,
        severity: 'error',
      });
    }
    if (title.length > DISCORD_LIMITS.EMBED_TITLE_MAX) {
      errors.push({
        path: `embeds[${i}].title`,
        message: `Embed #${i + 1} title exceeds ${DISCORD_LIMITS.EMBED_TITLE_MAX} characters.`,
        severity: 'error',
      });
    }
    if (description.length > DISCORD_LIMITS.EMBED_DESCRIPTION_MAX) {
      errors.push({
        path: `embeds[${i}].description`,
        message: `Embed #${i + 1} description exceeds ${DISCORD_LIMITS.EMBED_DESCRIPTION_MAX} characters.`,
        severity: 'error',
      });
    }
    if (footerText.length > DISCORD_LIMITS.EMBED_FOOTER_TEXT_MAX) {
      errors.push({
        path: `embeds[${i}].footerText`,
        message: `Embed #${i + 1} footer exceeds ${DISCORD_LIMITS.EMBED_FOOTER_TEXT_MAX} characters.`,
        severity: 'error',
      });
    }
    if (e.colorHex && e.colorHex.trim() && parseColorHexToInt(e.colorHex) === null) {
      errors.push({
        path: `embeds[${i}].colorHex`,
        message: `Embed #${i + 1} color must be a valid 6-digit hex color (e.g. #3B82F6).`,
        severity: 'error',
      });
    }

    for (const [label, candidate, allowAttachment] of [
      ['authorUrl', authorUrl, false],
      ['authorIconUrl', authorIconUrl, true],
      ['url', url, false],
      ['thumbnailUrl', thumbnailUrl, true],
      ['imageUrl', imageUrl, true],
      ['footerIconUrl', footerIconUrl, true],
    ] as const) {
      if (!candidate) continue;
      if (label === 'authorUrl' || label === 'url') {
        if (!isValidSafeExternalUrl(candidate, false)) {
          errors.push({
            path: `embeds[${i}].${label}`,
            message: `Embed #${i + 1} ${label} must be a valid public HTTPS URL.`,
            severity: 'error',
          });
        }
      } else {
        const mediaCheck = validateDiscordMediaUrl(candidate, {
          allowAttachmentScheme: allowAttachment,
          allowGuildMediaRef: true,
        });
        if (!mediaCheck.ok) {
          errors.push({
            path: `embeds[${i}].${label}`,
            message: `Embed #${i + 1} ${label}: ${mediaCheck.error}`,
            severity: 'error',
          });
        }
      }
    }

    if (e.fields.length > DISCORD_LIMITS.EMBED_FIELDS_MAX) {
      errors.push({
        path: `embeds[${i}].fields`,
        message: `Embed #${i + 1} allows at most ${DISCORD_LIMITS.EMBED_FIELDS_MAX} fields.`,
        severity: 'error',
      });
    }

    const renderedFields = [];
    for (let fIdx = 0; fIdx < e.fields.length; fIdx += 1) {
      const f = e.fields[fIdx];
      const fNameRes = interpolateTemplateString(f.name, variables);
      const fValRes = interpolateTemplateString(f.value, variables, {
        fallback: f.missingBehavior === 'fallback' ? f.fallback : undefined,
      });
      fNameRes.unknownTokens.forEach((t) => unknownTokens.add(t));
      fValRes.unknownTokens.forEach((t) => unknownTokens.add(t));

      const fName = fNameRes.text.trim();
      const fValue = fValRes.text.trim();
      if (!fValue && fValRes.hadMissing && (f.missingBehavior ?? 'hide_field') === 'hide_field') {
        continue; // Cleanly hide field when optional variable is absent
      }
      if (!fName || !fValue) {
        errors.push({
          path: `embeds[${i}].fields[${fIdx}]`,
          message: `Embed #${i + 1} field #${fIdx + 1} requires both a name and value.`,
          severity: 'error',
        });
      }
      if (fName.length > DISCORD_LIMITS.EMBED_FIELD_NAME_MAX) {
        errors.push({
          path: `embeds[${i}].fields[${fIdx}].name`,
          message: `Embed #${i + 1} field name exceeds ${DISCORD_LIMITS.EMBED_FIELD_NAME_MAX} characters.`,
          severity: 'error',
        });
      }
      if (fValue.length > DISCORD_LIMITS.EMBED_FIELD_VALUE_MAX) {
        errors.push({
          path: `embeds[${i}].fields[${fIdx}].value`,
          message: `Embed #${i + 1} field value exceeds ${DISCORD_LIMITS.EMBED_FIELD_VALUE_MAX} characters.`,
          severity: 'error',
        });
      }
      renderedFields.push({ ...f, name: fName, value: fValue });
      totalEmbedChars += fName.length + fValue.length;
      totalFields += 1;
    }

    let resolvedTs: string | undefined;
    if (e.timestampMode === 'now') {
      resolvedTs = nowIso;
    } else if (e.timestampMode === 'event') {
      const candidate = variables['timestamp.iso'];
      resolvedTs = candidate && !Number.isNaN(Date.parse(candidate)) ? candidate : nowIso;
    } else if (e.timestampMode === 'custom' && e.customTimestamp) {
      if (Number.isNaN(Date.parse(e.customTimestamp))) {
        errors.push({
          path: `embeds[${i}].customTimestamp`,
          message: `Embed #${i + 1} custom timestamp must be a valid ISO 8601 date.`,
          severity: 'error',
        });
      } else {
        resolvedTs = new Date(e.customTimestamp).toISOString();
      }
    }

    const embedCharCount =
      authorName.length + title.length + description.length + footerText.length;
    totalEmbedChars += embedCharCount;

    renderedEmbeds.push({
      ...e,
      authorName: authorName || undefined,
      authorUrl: authorUrl || undefined,
      authorIconUrl: authorIconUrl || undefined,
      title: title || undefined,
      url: url || undefined,
      description: description || undefined,
      thumbnailUrl: thumbnailUrl || undefined,
      imageUrl: imageUrl || undefined,
      footerText: footerText || undefined,
      footerIconUrl: footerIconUrl || undefined,
      customTimestamp: resolvedTs,
      fields: renderedFields,
    });
  }

  if (totalEmbedChars > DISCORD_LIMITS.EMBED_TOTAL_CHARS_MAX) {
    errors.push({
      path: 'embeds',
      message: `Total characters across all embeds (${totalEmbedChars}) exceed Discord's ${DISCORD_LIMITS.EMBED_TOTAL_CHARS_MAX}-character limit.`,
      severity: 'error',
    });
  }

  const renderedButtons: EmbedLinkButtonSpec[] = [];
  for (let bIdx = 0; bIdx < (params.draft.linkButtons ?? []).length; bIdx += 1) {
    const btn = params.draft.linkButtons[bIdx];
    const lblRes = interpolateTemplateString(btn.label, variables);
    const urlRes = interpolateTemplateString(btn.url, variables, { expectUrl: true });
    lblRes.unknownTokens.forEach((t) => unknownTokens.add(t));
    urlRes.unknownTokens.forEach((t) => unknownTokens.add(t));
    const lbl = lblRes.text.trim();
    const url = urlRes.text.trim();
    if (!url && urlRes.hadMissing) continue;
    if (!lbl || lbl.length > DISCORD_LIMITS.BUTTON_LABEL_MAX) {
      errors.push({
        path: `linkButtons[${bIdx}].label`,
        message: `Link button #${bIdx + 1} label must be 1-${DISCORD_LIMITS.BUTTON_LABEL_MAX} characters.`,
        severity: 'error',
      });
    }
    if (!isValidSafeExternalUrl(url, false)) {
      errors.push({
        path: `linkButtons[${bIdx}].url`,
        message: `Link button #${bIdx + 1} URL must be a valid public HTTPS URL.`,
        severity: 'error',
      });
    }
    renderedButtons.push({ id: btn.id, label: lbl, url });
  }

  if (renderedButtons.length > DISCORD_LIMITS.ACTION_ROW_BUTTONS_MAX) {
    errors.push({
      path: 'linkButtons',
      message: `Discord allows at most ${DISCORD_LIMITS.ACTION_ROW_BUTTONS_MAX} link buttons per action row.`,
      severity: 'error',
    });
  }

  if (renderedButtons.length > 0 && params.senderMode === 'existing_webhook') {
    errors.push({
      path: 'linkButtons',
      message:
        'Existing external webhooks cannot attach interactive/link button components unless application-owned. Remove link buttons or publish as Intendant / managed webhook.',
      severity: 'error',
    });
  }

  if (
    !renderedContent.trim() &&
    renderedEmbeds.length === 0 &&
    renderedButtons.length === 0 &&
    attachments.length === 0
  ) {
    errors.push({
      path: 'content',
      message: 'Message cannot be completely empty. Add content, an embed, or an attachment.',
      severity: 'error',
    });
  }

  for (const key of unknownTokens) {
    warnings.push({
      path: 'variables',
      message: `Unknown variable "{{${key}}}" was stripped (not in typed variable catalog).`,
      severity: 'warning',
    });
  }

  const discordEmbeds = renderedEmbeds.map((e) => {
    const out: Record<string, unknown> = {};
    if (e.title) out.title = e.title;
    if (e.url) out.url = e.url;
    if (e.description) out.description = e.description;
    const color = parseColorHexToInt(e.colorHex);
    if (color !== null) out.color = color;
    if (e.authorName) {
      out.author = {
        name: e.authorName,
        url: e.authorUrl || undefined,
        icon_url: e.authorIconUrl || undefined,
      };
    }
    if (e.thumbnailUrl) out.thumbnail = { url: e.thumbnailUrl };
    if (e.imageUrl) out.image = { url: e.imageUrl };
    if (e.fields.length > 0) {
      out.fields = e.fields.map((f) => ({
        name: f.name,
        value: f.value,
        inline: f.inline,
      }));
    }
    if (e.footerText) {
      out.footer = {
        text: e.footerText,
        icon_url: e.footerIconUrl || undefined,
      };
    }
    if (e.customTimestamp) out.timestamp = e.customTimestamp;
    return out;
  });

  const discordPayload: Record<string, unknown> = {};
  if (renderedContent.trim()) discordPayload.content = renderedContent;
  if (discordEmbeds.length > 0) discordPayload.embeds = discordEmbeds;
  if (renderedButtons.length > 0) {
    discordPayload.components = [
      {
        type: 1,
        components: renderedButtons.map((b) => ({
          type: 2,
          style: 5,
          label: b.label,
          url: b.url,
        })),
      },
    ];
  }
  if (params.draft.suppressEmbeds) {
    discordPayload.flags = DISCORD_SUPPRESS_EMBEDS_FLAG;
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    stats: {
      contentLength: renderedContent.length,
      embedCount: renderedEmbeds.length,
      totalEmbedChars,
      fieldCount: totalFields,
      componentCount: renderedButtons.length > 0 ? 1 + renderedButtons.length : 0,
      v2TextLength: 0,
      attachmentCount: attachments.length,
    },
    rendered: {
      content: renderedContent,
      embeds: renderedEmbeds,
      linkButtons: renderedButtons,
      attachments,
      componentsV2: [],
      suppressEmbeds: params.draft.suppressEmbeds,
    },
    discordPayload,
  };
}

export interface PortableTemplateExport {
  schemaVersion: 1;
  name: string;
  description: string | null;
  category: EmbedTemplateCategory;
  messageMode: EmbedMessageMode;
  payload: EmbedMessageDraft;
  sampleVars: TemplateSampleVariables;
}

export function exportPortableTemplate(input: {
  name: string;
  description: string | null;
  category: EmbedTemplateCategory;
  messageMode: EmbedMessageMode;
  payload: EmbedMessageDraft;
  sampleVars: TemplateSampleVariables;
}): PortableTemplateExport {
  // Strip server-specific mediaAssetIds and guild identifiers on portable export
  const cleanPayload: EmbedMessageDraft = {
    ...input.payload,
    attachments: [],
  };
  const cleanSampleVars: TemplateSampleVariables = { ...input.sampleVars };
  delete cleanSampleVars['server.id'];
  return {
    schemaVersion: 1,
    name: input.name,
    description: input.description,
    category: input.category,
    messageMode: input.messageMode,
    payload: cleanPayload,
    sampleVars: cleanSampleVars,
  };
}

export function buildStarterTemplates(
  guildId: string,
  guildName: string,
  nowIso: string,
): Array<{
  idSuffix: string;
  name: string;
  description: string;
  category: EmbedTemplateCategory;
  messageMode: EmbedMessageMode;
  payload: EmbedMessageDraft;
  sampleVars: TemplateSampleVariables;
}> {
  return [
    {
      idSuffix: 'starter_announcement',
      name: 'Server Announcement',
      description: 'Clean community announcement with summary, category badge, timestamp, and action link.',
      category: 'announcement',
      messageMode: 'classic',
      payload: {
        content: '',
        embeds: [
          {
            id: 'emb_ann_1',
            authorName: '{{server.name}}',
            title: '{{event.title}}',
            url: '{{event.url}}',
            description: '{{event.summary}}',
            colorHex: '#38BDF8',
            fields: [
              {
                id: 'fld_ann_1',
                name: 'Topic',
                value: '{{event.category}}',
                inline: true,
                missingBehavior: 'hide_field',
              },
              {
                id: 'fld_ann_2',
                name: 'Published by',
                value: '{{author.name}}',
                inline: true,
                missingBehavior: 'hide_field',
              },
            ],
            footerText: '{{server.name}} · Intendant',
            timestampMode: 'event',
          },
        ],
        linkButtons: [
          {
            id: 'btn_ann_1',
            label: 'Read announcement',
            url: '{{event.url}}',
          },
        ],
        attachments: [],
        componentsV2: [],
      },
      sampleVars: {
        'server.name': guildName,
        'server.id': guildId,
        'author.name': 'Operations Team',
        'event.title': 'Community Maintenance & Changelog',
        'event.summary': 'Scheduled maintenance begins at 20:00 UTC. Channel permissions and roles remain preserved.',
        'event.category': 'Operations',
        'event.url': 'https://example.com/announcements/maintenance',
        'timestamp.iso': nowIso,
      },
    },
    {
      idSuffix: 'starter_creator',
      name: 'Creator Activity Alert',
      description: 'Shared creator alert template for Twitch streams, YouTube uploads, and RSS feeds.',
      category: 'creator_activity',
      messageMode: 'classic',
      payload: {
        content: '**{{source.name}}** is live on {{source.provider}}: {{event.url}}',
        embeds: [
          {
            id: 'emb_crt_1',
            authorName: '{{source.name}} · {{source.provider}}',
            authorIconUrl: '{{author.avatarUrl}}',
            title: '{{event.title}}',
            url: '{{event.url}}',
            description: '{{event.summary}}',
            colorHex: '#22C55E',
            thumbnailUrl: '{{media.thumbnailUrl}}',
            imageUrl: '{{media.imageUrl}}',
            fields: [
              {
                id: 'fld_crt_1',
                name: 'Category',
                value: '{{event.category}}',
                inline: true,
                missingBehavior: 'hide_field',
              },
            ],
            footerText: '{{server.name}} · {{source.provider}}',
            timestampMode: 'event',
          },
        ],
        linkButtons: [
          {
            id: 'btn_crt_1',
            label: 'Watch stream',
            url: '{{event.url}}',
          },
        ],
        attachments: [],
        componentsV2: [],
      },
      sampleVars: {
        'server.name': guildName,
        'server.id': guildId,
        'source.name': 'AlderLive',
        'source.handle': 'alderlive',
        'source.provider': 'Twitch',
        'author.name': 'AlderLive',
        'event.title': 'Friday Build & Community Q&A',
        'event.summary': 'Live now with weekly Discord workflow walkthroughs.',
        'event.category': 'Software and Game Development',
        'event.type': 'stream.online',
        'event.url': 'https://www.twitch.tv/alderlive',
        'timestamp.iso': nowIso,
      },
    },
  ];
}
