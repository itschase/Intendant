import { DISCORD_IS_COMPONENTS_V2_FLAG, DISCORD_LIMITS, parseColorHexToInt } from './embed-validation';
import { reactionEmojiKey } from './reaction-role-events';
import { colorPaletteLayout, discordChannelPaletteCapacity } from './color-palette-layout';

export const COLOR_ROLE_GROUP_LIMIT = 10;
export const COLOR_ROLE_BUTTONS_PER_PAGE = 20;
export const COLOR_ROLE_SELECT_PER_PAGE = 25;
export const COLOR_ROLE_REACTIONS_PER_PAGE = 20;
export const COLOR_ROLE_MAX_OPTIONS_INTERACTIVE = 50;
export const COLOR_ROLE_MAX_OPTIONS_REACTIONS = 40;

export type ColorTransportMode = 'buttons' | 'select' | 'reactions';
export type ColorRoleStyle = 'none' | 'solid' | 'gradient' | 'holographic';
export type ColorBackplateTone = 'charcoal' | 'slate' | 'light';
export type ColorPaletteDensity = 'compact' | 'comfortable';
export type ColorPalettePageSize = 'auto' | '10' | '12' | '15' | '20' | '25';
const colorPalettePageSizes = ['10', '12', '15', '20', '25'] as const;
export type ColorPaletteColumns = 'auto' | 1 | 2 | 3 | 4;

export interface ColorPaletteStyle {
  columns: ColorPaletteColumns;
  density: ColorPaletteDensity;
  showHex: boolean;
  showNumbers: boolean;
  backplateTone: ColorBackplateTone;
  accentColorHex: string | null;
  buttonLabelMode?: 'name' | 'number' | 'both';
  swatchAppearance?: 'chip' | 'filled';
  colorsPerPage?: ColorPalettePageSize;
  artworkShape?: 'standard' | 'tall' | 'channel' | 'single';
  balanceRows?: boolean;
}

export interface ColorRoleOption {
  roleId: string;
  label: string;
  emoji?: string;
  colorHexSnapshot: string | null;
  roleColorStyle?: ColorRoleStyle;
}

export interface ColorRoleGroupSettings {
  title: string;
  description: string;
  channelId: string;
  privatePaging?: true;
  showAllCards?: true;
  transportMode: ColorTransportMode;
  singleChoice: boolean;
  allowDeselect: boolean;
  adoptedRoleIds?: string[];
  paletteStyle: ColorPaletteStyle;
  options: ColorRoleOption[];
}

export interface ColorRoleGroupPage {
  pageIndex: number;
  messageId: string | null;
  attachmentName: string;
  contentHash: string;
}

export interface ColorRoleGroup extends ColorRoleGroupSettings {
  id: string;
  revision: string;
  styleHash: string;
  enabled: boolean;
  pages: ColorRoleGroupPage[];
  updatedAt?: number;
}

export interface ColorRoleInventoryRole {
  id: string;
  name: string;
  position: number;
  colorHex: string | null;
  roleColorStyle: ColorRoleStyle;
  assignable: boolean;
  blockedReason: string | null;
}

export interface ColorRoleInventory {
  channels: Array<{ id: string; name: string; type: number }>;
  roles: ColorRoleInventoryRole[];
  placementAnchors?: Array<{ id: string; name: string; position: number }>;
  canReadAuditLog: boolean;
  reactionGatewayReady: boolean;
  reactionGatewayNote: string;
}

export interface ColorPresetSwatch {
  id: string;
  name: string;
  hex: string;
  emoji: string;
}

export interface ColorPresetPalette {
  id: 'essentials' | 'pastels' | 'jewel' | 'neon';
  name: string;
  description: string;
  swatches: readonly ColorPresetSwatch[];
}

export const COLOR_ROLE_PRESETS: readonly ColorPresetPalette[] = [
  {
    id: 'essentials',
    name: 'Essentials',
    description: 'Balanced high-legibility hues for everyday servers.',
    swatches: [
      { id: 'essentials-crimson', name: 'Crimson', hex: '#e11d48', emoji: '🔴' },
      { id: 'essentials-tangerine', name: 'Tangerine', hex: '#f97316', emoji: '🟠' },
      { id: 'essentials-amber', name: 'Amber', hex: '#eab308', emoji: '🟡' },
      { id: 'essentials-emerald', name: 'Emerald', hex: '#10b981', emoji: '🟢' },
      { id: 'essentials-sky', name: 'Sky', hex: '#0ea5e9', emoji: '🩵' },
      { id: 'essentials-cobalt', name: 'Cobalt', hex: '#3b82f6', emoji: '🔵' },
      { id: 'essentials-violet', name: 'Violet', hex: '#8b5cf6', emoji: '🟣' },
      { id: 'essentials-magenta', name: 'Magenta', hex: '#d946ef', emoji: '🩷' },
    ],
  },
  {
    id: 'pastels',
    name: 'Pastels',
    description: 'Soft low-glare shades tuned for dark and light themes.',
    swatches: [
      { id: 'pastels-blush', name: 'Blush', hex: '#fda4af', emoji: '🌸' },
      { id: 'pastels-peach', name: 'Peach', hex: '#fdba74', emoji: '🍑' },
      { id: 'pastels-butter', name: 'Butter', hex: '#fde047', emoji: '🍋' },
      { id: 'pastels-mint', name: 'Mint', hex: '#86efac', emoji: '🌿' },
      { id: 'pastels-glacier', name: 'Glacier', hex: '#7dd3fc', emoji: '🧊' },
      { id: 'pastels-periwinkle', name: 'Periwinkle', hex: '#a5b4fc', emoji: '🫧' },
      { id: 'pastels-lavender', name: 'Lavender', hex: '#d8b4fe', emoji: '🪻' },
      { id: 'pastels-rosewater', name: 'Rosewater', hex: '#f9a8d4', emoji: '🌷' },
    ],
  },
  {
    id: 'jewel',
    name: 'Jewel',
    description: 'Deep saturated tones with refined contrast.',
    swatches: [
      { id: 'jewel-ruby', name: 'Ruby', hex: '#be123c', emoji: '♦️' },
      { id: 'jewel-citrine', name: 'Citrine', hex: '#d97706', emoji: '🍯' },
      { id: 'jewel-jade', name: 'Jade', hex: '#047857', emoji: '🍀' },
      { id: 'jewel-teal', name: 'Teal', hex: '#0f766e', emoji: '🦚' },
      { id: 'jewel-sapphire', name: 'Sapphire', hex: '#1d4ed8', emoji: '💠' },
      { id: 'jewel-amethyst', name: 'Amethyst', hex: '#6d28d9', emoji: '🔮' },
      { id: 'jewel-plum', name: 'Plum', hex: '#a21caf', emoji: '🍇' },
      { id: 'jewel-slate', name: 'Slate', hex: '#64748b', emoji: '🪨' },
    ],
  },
  {
    id: 'neon',
    name: 'Neon',
    description: 'High-chroma electric accents that pop against dark chat.',
    swatches: [
      { id: 'neon-hot-pink', name: 'Hot Pink', hex: '#ff2e93', emoji: '💖' },
      { id: 'neon-flare', name: 'Flare Orange', hex: '#ff6b1a', emoji: '🔥' },
      { id: 'neon-lime', name: 'Acid Lime', hex: '#a3e635', emoji: '⚡' },
      { id: 'neon-cyber-mint', name: 'Cyber Mint', hex: '#2dd4bf', emoji: '🧪' },
      { id: 'neon-cyan', name: 'Cyan Pulse', hex: '#22d3ee', emoji: '💎' },
      { id: 'neon-electric', name: 'Electric Blue', hex: '#38bdf8', emoji: '🌀' },
      { id: 'neon-ultraviolet', name: 'Ultraviolet', hex: '#a855f7', emoji: '👾' },
      { id: 'neon-coral', name: 'Laser Coral', hex: '#fb7185', emoji: '🌺' },
    ],
  },
] as const;

export const DEFAULT_COLOR_PALETTE_STYLE: ColorPaletteStyle = {
  columns: 'auto',
  density: 'comfortable',
  showHex: true,
  showNumbers: true,
  backplateTone: 'charcoal',
  accentColorHex: null,
};

export function colorRoleSnowflake(value: unknown): value is string {
  return typeof value === 'string' && /^\d{17,20}$/.test(value);
}

export function colorRoleKey(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
}

export function resolveRoleColorData(role: {
  color?: number;
  colors?: {
    primary_color?: number | null;
    secondary_color?: number | null;
    tertiary_color?: number | null;
  } | null;
}): {
  colorInt: number;
  colorHex: string | null;
  roleColorStyle: ColorRoleStyle;
} {
  const colors = role.colors;
  const primary = typeof colors?.primary_color === 'number' && Number.isFinite(colors.primary_color)
    ? colors.primary_color
    : typeof role.color === 'number' && Number.isFinite(role.color)
      ? role.color
      : 0;
  const colorInt = primary > 0 && primary <= 0xffffff ? primary : 0;
  const hasTertiary = typeof colors?.tertiary_color === 'number' && colors.tertiary_color > 0;
  const hasSecondary = typeof colors?.secondary_color === 'number' && colors.secondary_color > 0;
  const roleColorStyle: ColorRoleStyle = hasTertiary
    ? 'holographic'
    : hasSecondary
      ? 'gradient'
      : colorInt > 0
        ? 'solid'
        : 'none';
  return {
    colorInt,
    colorHex: colorInt > 0 ? `#${colorInt.toString(16).padStart(6, '0').toLowerCase()}` : null,
    roleColorStyle,
  };
}

export function describeRoleColorHonesty(colorHex: string | null, style: ColorRoleStyle = colorHex ? 'solid' : 'none'): string {
  if (style === 'none' || !colorHex) return 'No color (Discord default)';
  if (style === 'gradient') return `${colorHex.toUpperCase()} · Gradient role (base color previewed)`;
  if (style === 'holographic') return `${colorHex.toUpperCase()} · Holographic role (base color previewed)`;
  return colorHex.toUpperCase();
}

export function colorRolePageCapacity(mode: ColorTransportMode, style?: ColorPaletteStyle): number {
  if (mode === 'select' && style?.artworkShape === 'single') return COLOR_ROLE_SELECT_PER_PAGE;
  const limit = mode === 'reactions' ? COLOR_ROLE_REACTIONS_PER_PAGE : mode === 'select' ? COLOR_ROLE_SELECT_PER_PAGE : COLOR_ROLE_BUTTONS_PER_PAGE;
  if (mode === 'reactions' && style?.artworkShape !== 'channel') return limit;
  const size = colorPalettePageSizes.find(option => option === style?.colorsPerPage);
  const requested = size ? Math.min(Number(size), limit) : limit;
  if (style?.artworkShape === 'channel') return Math.min(limit, discordChannelPaletteCapacity(style, requested));
  if (!style?.balanceRows) return requested;
  const { columns } = colorPaletteLayout(style, requested);
  const filled = Math.ceil(requested / columns) * columns;
  return filled <= limit ? filled : Math.floor(limit / columns) * columns;
}

export function colorRoleMaxTotalOptions(mode: ColorTransportMode): number {
  return mode === 'reactions' ? COLOR_ROLE_MAX_OPTIONS_REACTIONS : COLOR_ROLE_MAX_OPTIONS_INTERACTIVE;
}

export interface ColorPaletteOptionPageItem extends ColorRoleOption {
  globalIndex: number;
  displayNumber: number;
}

export interface PaginatedColorRolePage {
  pageIndex: number;
  startNumber: number;
  options: ColorPaletteOptionPageItem[];
}

export function paginateColorRoleOptions(
  options: readonly ColorRoleOption[],
  mode: ColorTransportMode,
  style?: ColorPaletteStyle,
): PaginatedColorRolePage[] {
  const perPage = colorRolePageCapacity(mode, style);
  const pages: PaginatedColorRolePage[] = [];
  for (let start = 0; start < options.length; start += perPage) {
    const slice = options.slice(start, start + perPage);
    pages.push({
      pageIndex: pages.length,
      startNumber: start + 1,
      options: slice.map((opt, idx) => ({
        ...opt,
        globalIndex: start + idx,
        displayNumber: start + idx + 1,
      })),
    });
  }
  return pages;
}

export function normalizeHexInput(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^#[0-9a-f]{6}$/i.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

export function normalizeEmojiInput(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 80) return undefined;
  return reactionEmojiKey(trimmed) ? trimmed : undefined;
}

export function parsePaletteStyle(raw: unknown): ColorPaletteStyle {
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const columns: ColorPaletteColumns =
    input.columns === 1 || input.columns === 2 || input.columns === 3 || input.columns === 4 || input.columns === 'auto'
      ? input.columns
      : DEFAULT_COLOR_PALETTE_STYLE.columns;
  const density: ColorPaletteDensity =
    input.density === 'compact' || input.density === 'comfortable'
      ? input.density
      : DEFAULT_COLOR_PALETTE_STYLE.density;
  const backplateTone: ColorBackplateTone =
    input.backplateTone === 'charcoal' || input.backplateTone === 'slate' || input.backplateTone === 'light'
      ? input.backplateTone
      : DEFAULT_COLOR_PALETTE_STYLE.backplateTone;
  const accentColorHex = normalizeHexInput(input.accentColorHex);
  const colorsPerPage = colorPalettePageSizes.find(option => option === input.colorsPerPage);
  return {
    columns,
    density,
    showHex: typeof input.showHex === 'boolean' ? input.showHex : DEFAULT_COLOR_PALETTE_STYLE.showHex,
    showNumbers: typeof input.showNumbers === 'boolean' ? input.showNumbers : DEFAULT_COLOR_PALETTE_STYLE.showNumbers,
    backplateTone,
    accentColorHex,
    ...((input.buttonLabelMode === 'name' || input.buttonLabelMode === 'number' || input.buttonLabelMode === 'both')
      ? { buttonLabelMode: input.buttonLabelMode } : {}),
    ...(input.swatchAppearance === 'filled' ? { swatchAppearance: 'filled' as const } : {}),
    ...(colorsPerPage ? { colorsPerPage } : {}),
    ...((input.artworkShape === 'tall' || input.artworkShape === 'channel' || input.artworkShape === 'single') ? { artworkShape: input.artworkShape } : {}),
    ...(input.balanceRows === true ? { balanceRows: true } : {}),
  };
}

export function parseColorRoleSettings(raw: unknown): ColorRoleGroupSettings | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.title !== 'string') return null;
  const title = value.title.trim();
  const description = typeof value.description === 'string' ? value.description.trim() : '';
  const channelId = value.channelId;
  const transportMode = value.transportMode;
  const singleChoice = typeof value.singleChoice === 'boolean' ? value.singleChoice : true;
  const allowDeselect = typeof value.allowDeselect === 'boolean' ? value.allowDeselect : true;
  if (
    !title || title.length > 100 ||
    description.length > 1500 ||
    (channelId !== '' && !colorRoleSnowflake(channelId)) ||
    (transportMode !== 'buttons' && transportMode !== 'select' && transportMode !== 'reactions') ||
    !Array.isArray(value.options)
  ) {
    return null;
  }
  const paletteStyle = parsePaletteStyle(value.paletteStyle);
  const single = paletteStyle.artworkShape === 'single';
  if (single && (transportMode !== 'select' || value.options.length > COLOR_ROLE_SELECT_PER_PAGE)) return null;
  const maxTotal = colorRoleMaxTotalOptions(transportMode);
  if (value.options.length < 1 || value.options.length > maxTotal) return null;

  const seenRoles = new Set<string>();
  const seenEmojis = new Set<string>();
  const options: ColorRoleOption[] = [];

  for (const item of value.options) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const rawOpt = item as Record<string, unknown>;
    if (!colorRoleSnowflake(rawOpt.roleId) || typeof rawOpt.label !== 'string') return null;
    const label = rawOpt.label.trim();
    if (!label || label.length > 80 || seenRoles.has(rawOpt.roleId)) return null;
    seenRoles.add(rawOpt.roleId);

    let emoji: string | undefined;
    if (typeof rawOpt.emoji === 'string' && rawOpt.emoji.trim().length > 0) {
      const normalized = reactionEmojiKey(rawOpt.emoji);
      if (!normalized) return null;
      if (transportMode === 'reactions') {
        if (seenEmojis.has(normalized)) return null;
        seenEmojis.add(normalized);
      }
      emoji = rawOpt.emoji.trim();
    } else if (transportMode === 'reactions') {
      return null;
    }

    const colorHexSnapshot = rawOpt.colorHexSnapshot == null ? null : normalizeHexInput(rawOpt.colorHexSnapshot);
    if (rawOpt.colorHexSnapshot != null && colorHexSnapshot === null) return null;
    const roleColorStyle: ColorRoleStyle | undefined =
      rawOpt.roleColorStyle === 'none' || rawOpt.roleColorStyle === 'solid' ||
      rawOpt.roleColorStyle === 'gradient' || rawOpt.roleColorStyle === 'holographic'
        ? rawOpt.roleColorStyle
        : undefined;

    options.push({
      roleId: rawOpt.roleId,
      label,
      ...(emoji ? { emoji } : {}),
      colorHexSnapshot,
      ...(roleColorStyle ? { roleColorStyle } : {}),
    });
  }

  return {
    title,
    description,
    channelId,
    ...(!single && value.showAllCards === true && transportMode === 'select' ? { showAllCards: true as const }
      : !single && value.privatePaging === true && transportMode !== 'reactions' ? { privatePaging: true as const } : {}),
    transportMode,
    singleChoice,
    allowDeselect,
    ...(Array.isArray(value.adoptedRoleIds) && value.adoptedRoleIds.length <= options.length ? { adoptedRoleIds: options.filter(option => (value.adoptedRoleIds as unknown[]).includes(option.roleId)).map(option => option.roleId) } : {}),
    paletteStyle,
    options,
  };
}

export function validateColorRoleDraft(settings: Partial<ColorRoleGroupSettings>): string[] {
  const issues: string[] = [];
  if (!settings.title?.trim()) issues.push('Enter a message title.');
  else if (settings.title.trim().length > 100) issues.push('Title must be 100 characters or fewer.');
  if ((settings.description ?? '').trim().length > 1500) issues.push('Message text must be 1500 characters or fewer.');
  if (settings.channelId && !colorRoleSnowflake(settings.channelId)) issues.push('Choose a verified text or announcement channel.');
  const mode: ColorTransportMode = settings.transportMode === 'select' || settings.transportMode === 'reactions' ? settings.transportMode : 'buttons';
  const opts = settings.options ?? [];
  if (!opts.length) issues.push('Add at least one color role.');
  if (settings.paletteStyle?.artworkShape === 'single') {
    if (mode !== 'select') issues.push('One image uses one dropdown. Choose Dropdown to save this layout.');
    if (opts.length > COLOR_ROLE_SELECT_PER_PAGE) issues.push('One image supports up to 25 colors. Remove colors or choose a layout with more pages.');
  }
  const maxTotal = colorRoleMaxTotalOptions(mode);
  if (opts.length > maxTotal) issues.push(`${mode === 'reactions' ? 'Emoji reactions' : 'Color roles'} support up to ${maxTotal} colors per group.`);
  const seenRoles = new Set<string>();
  const seenEmojis = new Set<string>();
  opts.forEach((opt, i) => {
    if (!colorRoleSnowflake(opt.roleId)) issues.push(`Color ${i + 1} needs a selected Discord role.`);
    else if (seenRoles.has(opt.roleId)) issues.push(`Role ${opt.label || i + 1} is selected more than once.`);
    else seenRoles.add(opt.roleId);
    if (!opt.label.trim()) issues.push(`Color ${i + 1} needs a label.`);
    else if (opt.label.trim().length > 80) issues.push(`Label for color ${i + 1} exceeds 80 characters.`);
    if (mode === 'reactions') {
      const key = opt.emoji ? reactionEmojiKey(opt.emoji) : null;
      if (!key) issues.push(`Color ${opt.label || i + 1} needs a valid emoji for reaction mode.`);
      else if (seenEmojis.has(key)) issues.push(`Emoji ${opt.emoji} is used more than once.`);
      else seenEmojis.add(key);
    }
  });
  return issues;
}

export function colorPageAttachmentName(pageIndex: number): string {
  return `color-palette-p${pageIndex + 1}.webp`;
}

export function colorComponentCustomId(
  groupId: string,
  revision: string,
  pageIndex: number,
  choice: string,
): string {
  return `icr:${groupId}:${revision}:${pageIndex}:${choice}`;
}

export function parseColorComponentCustomId(customId: unknown): {
  groupId: string;
  revision: string;
  pageIndex: number;
  choice: string;
  recipientId?: string;
} | null {
  if (typeof customId !== 'string') return null;
  const match = /^(icr|icp):([a-f0-9]{32}):([a-f0-9]{32}):(\d{1,2}):(\d{1,2}|s|x|o|p)(?::(\d{17,20}))?$/.exec(customId);
  if (!match || (match[1] === 'icp') !== Boolean(match[6]) || (match[1] === 'icr' ? match[5] === 'p' : match[5] === 'o')) return null;
  const pageIndex = Number.parseInt(match[4], 10);
  if (!Number.isSafeInteger(pageIndex) || pageIndex < 0 || pageIndex > 9) return null;
  return {
    groupId: match[2],
    revision: match[3],
    pageIndex,
    choice: match[5],
    ...(match[6] ? { recipientId: match[6] } : {}),
  };
}

export function emojiToDiscordComponentEmoji(rawEmoji: string | undefined): { id?: string; name?: string } | undefined {
  if (!rawEmoji) return undefined;
  const trimmed = rawEmoji.trim();
  const customMatch = /^<(a?):(\w{2,32}):(\d{17,20})>$/.exec(trimmed);
  if (customMatch) {
    return { id: customMatch[3], name: customMatch[2] };
  }
  if (/^\d{17,20}$/.test(trimmed)) {
    return { id: trimmed };
  }
  const key = reactionEmojiKey(trimmed);
  if (!key || !key.startsWith('unicode:')) return undefined;
  return { name: trimmed };
}

export function emojiToDiscordReactionPathSegment(rawEmoji: string): string | null {
  const trimmed = rawEmoji.trim();
  const customMatch = /^<(a?):(\w{2,32}):(\d{17,20})>$/.exec(trimmed);
  if (customMatch) {
    return encodeURIComponent(`${customMatch[2]}:${customMatch[3]}`);
  }
  if (/^\d{17,20}$/.test(trimmed)) {
    return encodeURIComponent(`emoji:${trimmed}`);
  }
  const key = reactionEmojiKey(trimmed);
  if (!key || !key.startsWith('unicode:')) return null;
  return encodeURIComponent(trimmed);
}

function truncateLabel(value: string, max: number): string {
  const clean = value.trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(1, max - 1))}…`;
}

export function showColorRoleNumbers(mode: ColorTransportMode, style: ColorPaletteStyle): boolean {
  return style.showNumbers || (mode === 'buttons' && (style.buttonLabelMode === 'number' || style.buttonLabelMode === 'both'));
}

export function colorRoleButtonLabel(option: ColorPaletteOptionPageItem, style: ColorPaletteStyle): string {
  const mode = style.buttonLabelMode ?? (style.showNumbers ? 'both' : 'name');
  const label = mode === 'number' ? String(option.displayNumber) : mode === 'both' ? `${option.displayNumber}. ${option.label}` : option.label;
  return truncateLabel(label, DISCORD_LIMITS.BUTTON_LABEL_MAX);
}

export function buildColorRolePageMessage(params: {
  settings: ColorRoleGroupSettings;
  groupId: string;
  revision: string;
  pageIndex: number;
  disabled?: boolean;
  display?: { style: 'public' } | { style: 'private'; recipientId: string; imageUrl: string };
}): {
  payload: Record<string, unknown>;
  attachmentName: string;
  page: PaginatedColorRolePage;
  totalPages: number;
} {
  const pages = paginateColorRoleOptions(params.settings.options, params.settings.transportMode, params.settings.paletteStyle);
  const page = pages[params.pageIndex] ?? pages[0];
  if (!page) {
    throw new Error('Color role group has no pages.');
  }
  const totalPages = pages.length;
  const attachmentName = colorPageAttachmentName(page.pageIndex);

  const display = params.display;
  const customId = (pageIndex: number, choice: string) => display?.style === 'private'
    ? `icp:${params.groupId}:${params.revision}:${pageIndex}:${choice}:${display.recipientId}`
    : colorComponentCustomId(params.groupId, params.revision, pageIndex, choice);
  const showAll = params.settings.showAllCards === true;
  const heading = showAll ? page.pageIndex === 0 ? `**${params.settings.title}**` : ''
    : page.pageIndex > 0 ? `**Page ${page.pageIndex + 1} of ${totalPages}**` : totalPages > 1 && display?.style !== 'public'
      ? `**${params.settings.title}** · Page ${page.pageIndex + 1} of ${totalPages}`
      : `**${params.settings.title}**`;

  const descriptionLines: string[] = heading ? [heading] : [];
  if (page.pageIndex === 0 && params.settings.description) {
    descriptionLines.push('', params.settings.description);
  }
  if (params.settings.transportMode === 'reactions' && !params.disabled) {
    const modeHint = params.settings.allowDeselect
      ? 'React below to pick your color. Picking a new color replaces your previous color; remove your reaction to clear.'
      : 'React below to pick your color. Picking a new color replaces your previous color.';
    descriptionLines.push('', modeHint);
    const legend = page.options.map((opt) => {
      const num = params.settings.paletteStyle.showNumbers ? `${opt.displayNumber}. ` : '';
      const hex = params.settings.paletteStyle.showHex && opt.colorHexSnapshot ? ` (${opt.colorHexSnapshot.toUpperCase()})` : '';
      return `${num}${opt.emoji ?? ''} **${opt.label}**${hex}`.trim();
    });
    descriptionLines.push('', legend.join('\n'));
  } else if (params.disabled) {
    descriptionLines.push('', '*This color picker has been paused.*');
  }
  const numberedButtonLegend = !params.disabled && params.settings.transportMode === 'buttons' && params.settings.paletteStyle.buttonLabelMode === 'number'
    ? page.options.map((option) => `${option.displayNumber}. ${option.label.replace(/[\r\n]+/g, ' ').replace(/([\\*_~`|<>[\]])/g, '\\$1')}`).join(' · ')
    : null;

  let bodyText = descriptionLines.join('\n');
  if (bodyText.length > DISCORD_LIMITS.V2_TEXT_TOTAL_MAX) {
    bodyText = `${bodyText.slice(0, DISCORD_LIMITS.V2_TEXT_TOTAL_MAX - 1)}…`;
  }

  const containerBlocks: Array<Record<string, unknown>> = [
    ...(bodyText ? [{ type: 10, content: bodyText }] : []),
    {
      type: 12,
      items: [
        {
          media: { url: display?.style === 'private' ? display.imageUrl : `attachment://${attachmentName}` },
        },
      ],
    },
  ];

  if (!params.disabled && display?.style === 'public') {
    containerBlocks.push({ type: 1, components: [{ type: 2, style: 1, label: 'Browse colors', custom_id: customId(0, 'o') }] });
  } else if (!params.disabled) {
    if (numberedButtonLegend) containerBlocks.push({ type: 10, content: numberedButtonLegend });
    if (params.settings.transportMode === 'buttons') {
      const buttons = page.options.map((opt, localIdx) => {
        const emoji = params.settings.paletteStyle.buttonLabelMode === 'number' ? undefined : emojiToDiscordComponentEmoji(opt.emoji);
        return {
          type: 2,
          style: 2,
          label: colorRoleButtonLabel(opt, params.settings.paletteStyle),
          ...(emoji ? { emoji } : {}),
          custom_id: customId(page.pageIndex, String(localIdx)),
        };
      });
      if (params.settings.allowDeselect) {
        buttons.push({
          type: 2,
          style: 2,
          label: 'Clear color',
          custom_id: customId(page.pageIndex, 'x'),
        });
      }
      for (let idx = 0; idx < buttons.length; idx += DISCORD_LIMITS.ACTION_ROW_BUTTONS_MAX) {
        containerBlocks.push({
          type: 1,
          components: buttons.slice(idx, idx + DISCORD_LIMITS.ACTION_ROW_BUTTONS_MAX),
        });
      }
    } else if (params.settings.transportMode === 'select') {
      const selectOptions = page.options.map((opt) => {
        const prefix = params.settings.paletteStyle.showNumbers ? `${opt.displayNumber}. ` : '';
        const emoji = emojiToDiscordComponentEmoji(opt.emoji);
        const desc = opt.colorHexSnapshot
          ? (opt.roleColorStyle === 'gradient'
            ? `${opt.colorHexSnapshot.toUpperCase()} · Gradient`
            : opt.roleColorStyle === 'holographic'
              ? `${opt.colorHexSnapshot.toUpperCase()} · Holographic`
              : opt.colorHexSnapshot.toUpperCase())
          : 'No color set';
        return {
          label: truncateLabel(`${prefix}${opt.label}`, 100),
          value: opt.roleId,
          description: truncateLabel(desc, 100),
          ...(emoji ? { emoji } : {}),
        };
      });
      containerBlocks.push({
        type: 1,
        components: [
          {
            type: 3,
            custom_id: customId(page.pageIndex, 's'),
            placeholder: totalPages > 1 && !showAll
              ? `Choose a color (Page ${page.pageIndex + 1} of ${totalPages})`
              : 'Choose a color',
            min_values: params.settings.allowDeselect ? 0 : 1,
            max_values: 1,
            options: selectOptions,
          },
        ],
      });
      if (params.settings.allowDeselect) {
        containerBlocks.push({
          type: 1,
          components: [
            {
              type: 2,
              style: 2,
              label: 'Clear color',
              custom_id: customId(page.pageIndex, 'x'),
            },
          ],
        });
      }
    }
  }

  if (display?.style === 'private' && !params.disabled && totalPages > 1) {
    const navigation = [];
    if (page.pageIndex > 0) navigation.push({ type: 2, style: 2, label: 'Previous', custom_id: customId(page.pageIndex - 1, 'p') });
    if (page.pageIndex < totalPages - 1) navigation.push({ type: 2, style: 2, label: 'Next', custom_id: customId(page.pageIndex + 1, 'p') });
    containerBlocks.push({ type: 1, components: navigation });
  }
  const fallbackAccent = page.options.find((o) => o.colorHexSnapshot)?.colorHexSnapshot ?? null;
  const accentInt = parseColorHexToInt(params.settings.paletteStyle.accentColorHex ?? fallbackAccent ?? '');

  return {
    attachmentName,
    page,
    totalPages,
    payload: {
      flags: DISCORD_IS_COMPONENTS_V2_FLAG,
      components: [
        {
          type: 17,
          ...(accentInt !== null ? { accent_color: accentInt } : {}),
          components: containerBlocks,
        },
      ],
    },
  };
}

export type ColorSelectionPlan =
  | { status: 'apply'; add: string[]; remove: string[]; selectedRoleId: string | null }
  | { status: 'deselect_disabled'; add: []; remove: []; selectedRoleId: null }
  | { status: 'invalid'; add: []; remove: []; selectedRoleId: null };

export function planColorRoleSelection(params: {
  settings: ColorRoleGroupSettings;
  pageIndex: number;
  choice: string;
  values?: unknown;
  currentRoles: readonly string[];
}): ColorSelectionPlan {
  const { settings, pageIndex, choice, values, currentRoles } = params;
  const allOptionRoleIds = settings.options.map((o) => o.roleId);
  const heldGroupRoles = allOptionRoleIds.filter((roleId) => currentRoles.includes(roleId));

  if (choice === 'x') {
    if (!settings.allowDeselect) {
      return { status: 'deselect_disabled', add: [], remove: [], selectedRoleId: null };
    }
    return { status: 'apply', add: [], remove: heldGroupRoles, selectedRoleId: null };
  }

  const pages = paginateColorRoleOptions(settings.options, settings.transportMode, settings.paletteStyle);
  const page = pages[pageIndex];
  if (!page) {
    return { status: 'invalid', add: [], remove: [], selectedRoleId: null };
  }

  let targetRoleId: string | null = null;
  if (choice === 's') {
    if (settings.transportMode !== 'select' || !Array.isArray(values)) {
      return { status: 'invalid', add: [], remove: [], selectedRoleId: null };
    }
    if (values.length === 0) {
      if (!settings.allowDeselect) {
        return { status: 'deselect_disabled', add: [], remove: [], selectedRoleId: null };
      }
      return { status: 'apply', add: [], remove: heldGroupRoles, selectedRoleId: null };
    }
    if (values.length !== 1 || typeof values[0] !== 'string') {
      return { status: 'invalid', add: [], remove: [], selectedRoleId: null };
    }
    const matched = page.options.find((opt) => opt.roleId === values[0]);
    if (!matched) {
      return { status: 'invalid', add: [], remove: [], selectedRoleId: null };
    }
    targetRoleId = matched.roleId;
  } else {
    if (settings.transportMode !== 'buttons' || !/^\d{1,2}$/.test(choice)) {
      return { status: 'invalid', add: [], remove: [], selectedRoleId: null };
    }
    const idx = Number.parseInt(choice, 10);
    const matched = page.options[idx];
    if (!matched) {
      return { status: 'invalid', add: [], remove: [], selectedRoleId: null };
    }
    targetRoleId = matched.roleId;
  }

  const alreadyHeld = heldGroupRoles.includes(targetRoleId);
  if (alreadyHeld) {
    // In single-choice toggle mode, clicking the currently active color clears it ONLY if allowDeselect is enabled.
    if (choice !== 's' && settings.allowDeselect && heldGroupRoles.length === 1) {
      return { status: 'apply', add: [], remove: [targetRoleId], selectedRoleId: null };
    }
    if (!settings.allowDeselect && heldGroupRoles.length === 1) {
      return { status: 'apply', add: [], remove: [], selectedRoleId: targetRoleId };
    }
  }

  const remove = settings.singleChoice
    ? heldGroupRoles.filter((id) => id !== targetRoleId)
    : [];
  const add = alreadyHeld ? [] : [targetRoleId];
  return { status: 'apply', add, remove, selectedRoleId: targetRoleId };
}

export function planColorRoleReaction(params: {
  settings: ColorRoleGroupSettings;
  pageIndex: number;
  emojiKey: string | null;
  kind: 'add' | 'remove' | 'clear' | 'clear_emoji';
  currentRoles: readonly string[];
}): ColorSelectionPlan {
  const { settings, pageIndex, emojiKey, kind, currentRoles } = params;
  if (settings.transportMode !== 'reactions' || !emojiKey) {
    return { status: 'invalid', add: [], remove: [], selectedRoleId: null };
  }
  const pages = paginateColorRoleOptions(settings.options, 'reactions', settings.paletteStyle);
  const page = pages[pageIndex];
  if (!page) {
    return { status: 'invalid', add: [], remove: [], selectedRoleId: null };
  }
  const matched = page.options.find((opt) => opt.emoji && reactionEmojiKey(opt.emoji) === emojiKey);
  if (!matched) {
    return { status: 'invalid', add: [], remove: [], selectedRoleId: null };
  }
  const heldGroupRoles = settings.options
    .map((opt) => opt.roleId)
    .filter((roleId) => currentRoles.includes(roleId));

  if (kind === 'remove') {
    if (!settings.allowDeselect) {
      return { status: 'deselect_disabled', add: [], remove: [], selectedRoleId: null };
    }
    if (!heldGroupRoles.includes(matched.roleId)) {
      return { status: 'apply', add: [], remove: [], selectedRoleId: null };
    }
    return { status: 'apply', add: [], remove: [matched.roleId], selectedRoleId: null };
  }

  if (kind !== 'add') {
    return { status: 'invalid', add: [], remove: [], selectedRoleId: null };
  }

  const alreadyHeld = heldGroupRoles.includes(matched.roleId);
  const remove = settings.singleChoice
    ? heldGroupRoles.filter((id) => id !== matched.roleId)
    : [];
  const add = alreadyHeld ? [] : [matched.roleId];
  return { status: 'apply', add, remove, selectedRoleId: matched.roleId };
}

export interface HigherColoredRoleNotice {
  roleId: string;
  roleName: string;
  colorHex: string;
}

export function findHigherColoredRoleOverride(params: {
  guildRoles: ReadonlyArray<{
    id: string;
    name: string;
    position: number;
    color?: number;
    colors?: { primary_color?: number | null } | null;
  }>;
  memberRoles: readonly string[];
  targetRoleId: string;
}): HigherColoredRoleNotice | null {
  const target = params.guildRoles.find((r) => r.id === params.targetRoleId);
  if (!target) return null;
  const memberSet = new Set(params.memberRoles);
  const sorted = [...params.guildRoles].sort((a, b) => {
    if (a.position !== b.position) return b.position - a.position;
    const aId = BigInt(a.id);
    const bId = BigInt(b.id);
    return aId === bId ? 0 : aId < bId ? -1 : 1;
  });

  for (const role of sorted) {
    if (role.id === target.id) return null;
    if (!memberSet.has(role.id)) continue;
    const color = resolveRoleColorData(role);
    if (color.colorHex) {
      return {
        roleId: role.id,
        roleName: role.name,
        colorHex: color.colorHex,
      };
    }
  }
  return null;
}

export interface PresetRoleConflict {
  swatchId: string;
  name: string;
  hex: string;
  emoji: string;
  existingRole: {
    id: string;
    name: string;
    colorHex: string | null;
    assignable: boolean;
  } | null;
}

export function detectPresetRoleConflicts(
  swatches: readonly ColorPresetSwatch[],
  existingRoles: readonly ColorRoleInventoryRole[],
): PresetRoleConflict[] {
  const byName = new Map<string, ColorRoleInventoryRole>();
  for (const role of existingRoles) {
    const normalized = role.name.trim().toLowerCase();
    if (!byName.has(normalized)) byName.set(normalized, role);
  }
  return swatches.map((swatch) => {
    const match = byName.get(swatch.name.trim().toLowerCase());
    return {
      swatchId: swatch.id,
      name: swatch.name,
      hex: swatch.hex,
      emoji: swatch.emoji,
      existingRole: match
        ? {
            id: match.id,
            name: match.name,
            colorHex: match.colorHex,
            assignable: match.assignable,
          }
        : null,
    };
  });
}

export interface RoleColorDriftItem {
  roleId: string;
  label: string;
  previousHex: string | null;
  currentHex: string | null;
  currentStyle: ColorRoleStyle;
}

export function detectRoleColorDrift(
  options: readonly ColorRoleOption[],
  inventoryRoles: readonly ColorRoleInventoryRole[],
): RoleColorDriftItem[] {
  const byId = new Map(inventoryRoles.map((r) => [r.id, r]));
  const diffs: RoleColorDriftItem[] = [];
  for (const opt of options) {
    const live = byId.get(opt.roleId);
    if (!live) continue;
    if (live.colorHex !== opt.colorHexSnapshot || (opt.roleColorStyle && opt.roleColorStyle !== live.roleColorStyle)) {
      diffs.push({
        roleId: opt.roleId,
        label: opt.label,
        previousHex: opt.colorHexSnapshot,
        currentHex: live.colorHex,
        currentStyle: live.roleColorStyle,
      });
    }
  }
  return diffs;
}

/** Combine every dropdown card into one Components V2 container. A maximum of five cards fits the component budget. */
export function buildColorRoleAllCardsMessage(settings: ColorRoleGroupSettings, groupId: string, revision: string) {
  const pages = paginateColorRoleOptions(settings.options, settings.transportMode, settings.paletteStyle);
  const cards = pages.map(({ pageIndex }) => buildColorRolePageMessage({
    settings: { ...settings, allowDeselect: false }, groupId, revision, pageIndex,
  }));
  const containers = cards.flatMap(card => card.payload.components as Array<{ components: unknown[]; accent_color?: number }>);
  return {
    ...cards[0],
    payload: {
      flags: DISCORD_IS_COMPONENTS_V2_FLAG,
      components: [{ ...containers[0], components: [
        ...containers.flatMap(({ components }) => components),
        ...(settings.allowDeselect ? [{ type: 1, components: [{ type: 2, style: 2, label: 'Clear color', custom_id: colorComponentCustomId(groupId, revision, 0, 'x') }] }] : []),
      ] }],
    },
  };
}

export function computeColorPageDigest(params: {
  settings: ColorRoleGroupSettings;
  pageIndex: number;
}): string {
  const page = paginateColorRoleOptions(params.settings.options, params.settings.transportMode, params.settings.paletteStyle)[params.pageIndex];
  return JSON.stringify({
    title: params.settings.title,
    description: params.settings.description,
    transportMode: params.settings.transportMode,
    privatePaging: params.settings.privatePaging,
    showAllCards: params.settings.showAllCards,
    singleChoice: params.settings.singleChoice,
    allowDeselect: params.settings.allowDeselect,
    paletteStyle: params.settings.paletteStyle,
    page: page ? page.options.map((o) => [o.roleId, o.label, o.emoji ?? null, o.colorHexSnapshot, o.roleColorStyle ?? null]) : [],
  });
}

export function computeColorStyleDigest(settings: ColorRoleGroupSettings): string {
  return JSON.stringify({
    paletteStyle: settings.paletteStyle,
    transportMode: settings.transportMode,
    options: settings.options.map((o) => [o.roleId, o.label, o.emoji ?? null, o.colorHexSnapshot, o.roleColorStyle ?? null]),
  });
}
