import { colorPaletteInk, colorPaletteLayout } from '../../shared/color-palette-layout';
import type { BannerTypography } from '../../shared/announcement-design';
import {
  paginateColorRoleOptions,
  showColorRoleNumbers,
  type ColorPaletteOptionPageItem,
  type ColorRoleGroupSettings,
} from '../../shared/color-roles';
import { paintBannerText, radiusAlpha, type Paint } from './announcement-design-render';
import { encodeAnnouncementWebp } from './announcement-webp';

type Rgb = readonly [number, number, number];

function parseHexRgb(hex: string): Rgb {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

function relativeLuminance([r, g, b]: Rgb): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

const BACKPLATES = {
  charcoal: {
    bg: [24, 25, 29] as Rgb,
    card: [35, 37, 44] as Rgb,
    border: [58, 61, 72] as Rgb,
    text: [244, 245, 248] as Rgb,
    muted: [168, 175, 188] as Rgb,
    badgeBg: [50, 53, 63] as Rgb,
    badgeText: [232, 236, 244] as Rgb,
  },
  slate: {
    bg: [28, 34, 44] as Rgb,
    card: [41, 49, 63] as Rgb,
    border: [68, 79, 98] as Rgb,
    text: [244, 246, 250] as Rgb,
    muted: [176, 187, 206] as Rgb,
    badgeBg: [56, 66, 84] as Rgb,
    badgeText: [234, 240, 248] as Rgb,
  },
  light: {
    bg: [243, 245, 248] as Rgb,
    card: [255, 255, 255] as Rgb,
    border: [212, 217, 226] as Rgb,
    text: [22, 24, 30] as Rgb,
    muted: [94, 102, 118] as Rgb,
    badgeBg: [232, 235, 242] as Rgb,
    badgeText: [36, 40, 50] as Rgb,
  },
} as const;

function baseTypography(fontSize: number, fontWeight: 400 | 700, font: 'sans' | 'mono' = 'sans'): BannerTypography {
  return {
    font,
    fontSize,
    fontWeight,
    italic: false,
    leading: 120,
    tracking: 0,
    casing: 'none',
    wrap: false,
    outline: 0,
    outlineColor: '#000000',
    shadowOpacity: 0,
    shadowBlur: 0,
    shadowX: 0,
    shadowY: 0,
    shadowColor: '#000000',
    textOpacity: 100,
  };
}

function channelLabelFontSize(label: string, width: number, preferred: number) {
  // Favor keeping short role names on one line without measuring extra glyph
  // plans or scaling long names down to tiny type.
  const length = Math.max(1, Array.from(label).length);
  return Math.max(20, Math.min(preferred, Math.floor(width / (length * 0.59))));
}

function createRgbaSurface(width: number, height: number, bg: Rgb) {
  const stride = width * 4 + 1;
  const rows = new Uint8Array(stride * height);
  for (let x = 0; x < width; x++) {
    const i = 1 + x * 4;
    rows[i] = bg[0];
    rows[i + 1] = bg[1];
    rows[i + 2] = bg[2];
    rows[i + 3] = 255;
  }
  const background = rows.subarray(0, stride);
  for (let y = 1; y < height; y++) rows.set(background, y * stride);
  const paint: Paint = (px, py, ink, opacity) => {
    const x = Math.round(px);
    const y = Math.round(py);
    if (opacity <= 0 || x < 0 || y < 0 || x >= width || y >= height) return;
    const i = y * stride + 1 + x * 4;
    if (opacity >= 1) {
      rows[i] = ink[0];
      rows[i + 1] = ink[1];
      rows[i + 2] = ink[2];
      return;
    }
    const a = opacity;
    const inv = 1 - a;
    rows[i] = Math.round(rows[i] * inv + ink[0] * a);
    rows[i + 1] = Math.round(rows[i + 1] * inv + ink[1] * a);
    rows[i + 2] = Math.round(rows[i + 2] * inv + ink[2] * a);
  };
  return { rows, paint };
}

function fillRoundedRect(
  paint: Paint,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: Rgb,
  opacity = 1,
) {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const inCorner = (dx < r || dx >= w - r) && (dy < r || dy >= h - r);
      const a = inCorner ? radiusAlpha(dx, dy, w, h, r) : 1;
      if (a > 0) paint(x + dx, y + dy, fill, a * opacity);
    }
  }
}

function strokeRoundedRect(
  paint: Paint,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  stroke: Rgb,
  opacity = 1,
) {
  const innerR = Math.max(0, r - 1);
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      if (dx >= 2 && dx < w - 2 && dy >= 2 && dy < h - 2) {
        const inCorner = (dx < r || dx >= w - r) && (dy < r || dy >= h - r);
        if (!inCorner) {
          if (dy >= r && dy < h - r) dx = w - 3;
          else if (dx >= r && dx < w - r) dx = w - r - 1;
          continue;
        }
      }
      const outer = radiusAlpha(dx, dy, w, h, r);
      if (outer <= 0) continue;
      const inner = radiusAlpha(dx - 1, dy - 1, w - 2, h - 2, innerR);
      const ring = Math.max(0, outer - inner);
      if (ring > 0) paint(x + dx, y + dy, stroke, ring * opacity);
    }
  }
}

function drawNoColorSwatch(paint: Paint, x: number, y: number, size: number, r: number, lightBg: boolean) {
  const c1: Rgb = lightBg ? [232, 235, 240] : [48, 52, 62];
  const c2: Rgb = lightBg ? [214, 219, 228] : [62, 67, 80];
  const slash: Rgb = lightBg ? [168, 72, 72] : [208, 102, 102];
  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      const a = radiusAlpha(dx, dy, size, size, r);
      if (a <= 0) continue;
      const checker = ((Math.floor(dx / 5) + Math.floor(dy / 5)) & 1) === 0;
      paint(x + dx, y + dy, checker ? c1 : c2, a);
      if (Math.abs((size - 1 - dx) - dy) <= 1.1) {
        paint(x + dx, y + dy, slash, a * 0.85);
      }
    }
  }
}

function drawSwatch(
  paint: Paint,
  x: number,
  y: number,
  size: number,
  item: ColorPaletteOptionPageItem,
  lightTheme: boolean,
) {
  const radius = 8;
  if (!item.colorHexSnapshot || item.roleColorStyle === 'none') {
    drawNoColorSwatch(paint, x, y, size, radius, lightTheme);
    strokeRoundedRect(paint, x, y, size, size, radius, lightTheme ? [150, 158, 172] : [110, 118, 134], 0.85);
    return;
  }

  const rgb = parseHexRgb(item.colorHexSnapshot);
  fillRoundedRect(paint, x, y, size, size, radius, rgb, 1);

  if (item.roleColorStyle === 'gradient' || item.roleColorStyle === 'holographic') {
    const sheen: Rgb = item.roleColorStyle === 'holographic' ? [236, 246, 255] : [255, 255, 255];
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) {
        if (dx + dy < size * 0.72 || dx + dy > size * 1.15) continue;
        const a = radiusAlpha(dx, dy, size, size, radius);
        if (a > 0) paint(x + dx, y + dy, sheen, a * 0.24);
      }
    }
  }

  const lum = relativeLuminance(rgb);
  const borderRgb: Rgb = lum > 0.72 ? [30, 34, 42] : [255, 255, 255];
  const borderOpacity = lum > 0.72 || lum < 0.14 ? 0.52 : 0.22;
  strokeRoundedRect(paint, x, y, size, size, radius, borderRgb, borderOpacity);
}

export const COLOR_PALETTE_RENDER_WIDTH = 1280;

export async function renderColorPalettePageWebp(params: {
  settings: ColorRoleGroupSettings;
  pageIndex: number;
}): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const { settings, pageIndex } = params;
  const pages = paginateColorRoleOptions(settings.options, settings.transportMode, settings.paletteStyle);
  const page = pages[pageIndex] ?? pages[0];
  if (!page) {
    throw new Error('Cannot render an empty color palette.');
  }

  const style = settings.paletteStyle;
  const palette = BACKPLATES[style.backplateTone];
  const lightTheme = style.backplateTone === 'light';
  const { width, fitDiscord, fitChannel, single, padX, padY, columns: cols, colGap, rowGap, headerHeight, tileHeight, height, tileWidth } =
    colorPaletteLayout(style, page.options.length);

  const rasterWidth = COLOR_PALETTE_RENDER_WIDTH;
  const scale = rasterWidth / width;
  const px = (value: number) => Math.round(value * scale);
  const rasterHeight = px(height);
  const { rows, paint } = createRgbaSurface(rasterWidth, rasterHeight, palette.bg);
  const fill = (x: number, y: number, w: number, h: number, r: number, ink: Rgb, opacity?: number) =>
    fillRoundedRect(paint, px(x), px(y), px(x + w) - px(x), px(y + h) - px(y), px(r), ink, opacity);
  const stroke = (x: number, y: number, w: number, h: number, r: number, ink: Rgb, opacity?: number) =>
    strokeRoundedRect(paint, px(x), px(y), px(x + w) - px(x), px(y + h) - px(y), px(r), ink, opacity);
  const swatch = (x: number, y: number, size: number, item: ColorPaletteOptionPageItem, light: boolean) =>
    drawSwatch(paint, px(x), px(y), px(size), item, light);
  const text = (
    value: string,
    box: { x: number; y: number; w: number; h: number },
    ink: Rgb,
    typography: BannerTypography,
    align: 'left' | 'center' | 'right',
    maxLines: number,
  ) => paintBannerText(paint, value,
    { x: px(box.x), y: px(box.y), w: px(box.x + box.w) - px(box.x), h: px(box.y + box.h) - px(box.y) },
    ink, { ...typography, fontSize: px(typography.fontSize) }, align, maxLines);


  // Subtle top accent bar across header
  const firstColor = page.options.find((o) => o.colorHexSnapshot)?.colorHexSnapshot ?? null;
  const accentRgb = parseHexRgb(style.accentColorHex ?? firstColor ?? '#5865f2');
  fill(0, 0, width, 5, 0, accentRgb, 0.95);

  const stacked = settings.showAllCards === true;
  const pageTag = !stacked && pages.length > 1 && page.pageIndex === 0 ? `Page 1 of ${pages.length} · ` : '';
  const headerLabel = page.pageIndex === 0 ? `${settings.title} (${page.options.length})` : stacked ? `${page.options.length} colors` : `Page ${page.pageIndex + 1} of ${pages.length}`;
  await text(
    headerLabel,
    { x: padX, y: padY - 2, w: width - padX * 2 - (fitDiscord ? 266 : 254), h: 32 },
    palette.text,
    baseTypography(fitDiscord ? 28 : 24, 700, 'sans'),
    'left',
    1,
  );
  await text(
    `${pageTag}${settings.singleChoice ? 'Pick one color' : 'Pick colors'}`,
    { x: width - padX - (fitDiscord ? 254 : 244), y: padY, w: fitDiscord ? 254 : 244, h: 28 },
    palette.muted,
    baseTypography(fitDiscord ? 19 : 17, 400, 'sans'),
    'right',
    1,
  );

  const swatchSize = single ? 36 : fitDiscord ? (style.density === 'compact' ? 38 : 48) : (style.density === 'compact' ? 35 : 43);
  const startY = padY + headerHeight;
  const showNumbers = showColorRoleNumbers(settings.transportMode, style);

  for (let i = 0; i < page.options.length; i++) {
    const item = page.options[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const remainder = page.options.length % cols;
    const lastPartialRow = style.balanceRows && remainder !== 0 && row === Math.floor(page.options.length / cols);
    const inset = lastPartialRow ? Math.floor((cols - remainder) * (tileWidth + colGap) / 2) : 0;
    const tx = padX + inset + col * (tileWidth + colGap);
    const ty = startY + row * (tileHeight + rowGap);

    const filled = style.swatchAppearance === 'filled' && item.colorHexSnapshot && item.roleColorStyle !== 'none'
      ? item.colorHexSnapshot
      : null;
    const tileFill = filled ? parseHexRgb(filled) : palette.card;
    const ink = filled ? parseHexRgb(colorPaletteInk(filled)) : palette.text;
    const mutedInk = filled ? ink : palette.muted;
    fill(tx, ty, tileWidth, tileHeight, 10, tileFill);
    stroke(tx, ty, tileWidth, tileHeight, 10, filled ? ink : palette.border, filled ? 0.18 : 0.9);

    if (!single && cols === 4 && (filled || fitDiscord)) {
      const centerX = tx + Math.floor(tileWidth / 2);
      if (!filled) {
        const chip = 32;
        swatch(centerX - (showNumbers ? 44 : 16), ty + 8, chip, item, lightTheme);
      }
      if (showNumbers) {
        const badge = { x: filled ? centerX - 25 : centerX - 4, y: ty + 8, w: 50, h: 35 };
        fill(badge.x, badge.y, badge.w, badge.h, 8, filled ? ink : palette.badgeBg, 1);
        await text(String(item.displayNumber), badge, filled ? tileFill : palette.badgeText, baseTypography(25, 700, 'mono'), 'center', 1);
      }
      const labelTop = showNumbers || !filled ? ty + 43 : ty + 12;
      const detailsHeight = style.showHex ? 24 : 0;
      await text(item.label, { x: tx + 8, y: labelTop, w: tileWidth - 16, h: ty + tileHeight - labelTop - detailsHeight - 4 }, ink, baseTypography(fitChannel ? channelLabelFontSize(item.label, tileWidth - 16, 26) : 29, 700, 'sans'), 'center', 1);
      if (style.showHex) {
        const detail = `${item.colorHexSnapshot?.toUpperCase() ?? 'NO COLOR'}${item.roleColorStyle === 'gradient' ? ' GRAD' : item.roleColorStyle === 'holographic' ? ' HOLO' : ''}`;
        await text(detail, { x: tx + 8, y: ty + tileHeight - 24, w: tileWidth - 16, h: 21 }, ink, baseTypography(16, 400, 'mono'), 'center', 1);
      }
      continue;
    }

    const centerY = ty + Math.floor((tileHeight - Math.min(88, tileHeight)) / 2);
    const labelHeight = Math.min(88, tileHeight);
    let textLeft = tx + (fitDiscord ? 8 : 12);
    if (!filled) {
      const sy = ty + Math.floor((tileHeight - swatchSize) / 2);
      swatch(textLeft, sy, swatchSize, item, lightTheme);
      textLeft += swatchSize + (fitDiscord ? 6 : 10);
    }

    if (showNumbers) {
      const numWidth = filled ? 40 : item.displayNumber >= 10 ? 38 : 34;
      const numHeight = filled ? 36 : 32;
      const ny = ty + Math.floor((tileHeight - numHeight) / 2);
      fill(textLeft, ny, numWidth, numHeight, 6, filled ? ink : palette.badgeBg, 1);
      if (!filled) stroke(textLeft, ny, numWidth, numHeight, 6, palette.border);
      await text(
        String(item.displayNumber),
        { x: textLeft, y: ny, w: numWidth, h: numHeight },
        filled ? tileFill : palette.badgeText,
        baseTypography(filled ? 25 : 22, 700, 'mono'),
        'center',
        1,
      );
      textLeft += numWidth + (fitChannel ? 6 : 8);
    }

    const textWidth = Math.max(40, tx + tileWidth - 10 - textLeft);
    const labelText = item.label;

    if (style.showHex) {
      const subText = item.colorHexSnapshot
        ? item.roleColorStyle === 'gradient'
          ? `${item.colorHexSnapshot.toUpperCase()} · GRAD`
          : item.roleColorStyle === 'holographic'
            ? `${item.colorHexSnapshot.toUpperCase()} · HOLO`
            : item.colorHexSnapshot.toUpperCase()
        : 'NO COLOR';
      await text(
        labelText,
        { x: textLeft, y: centerY + 7, w: textWidth, h: Math.floor(labelHeight / 2) - 4 },
        ink,
        baseTypography(fitChannel || single ? channelLabelFontSize(labelText, textWidth, filled ? 26 : 22) : filled ? 26 : fitDiscord ? 22 : style.density === 'compact' ? 18 : 20, 700, 'sans'),
        'left',
        1,
      );
      await text(
        subText,
        { x: textLeft, y: centerY + Math.floor(labelHeight / 2) + 1, w: textWidth, h: Math.floor(labelHeight / 2) - 6 },
        mutedInk,
        baseTypography(fitDiscord ? 17 : 14, 400, 'mono'),
        'left',
        1,
      );
    } else {
      await text(
        labelText,
        { x: textLeft, y: ty + 4, w: textWidth, h: tileHeight - 8 },
        ink,
        baseTypography(fitChannel || single ? channelLabelFontSize(labelText, textWidth, filled ? 28 : 23) : filled ? 28 : fitDiscord ? 23 : style.density === 'compact' ? 19 : 21, 700, 'sans'),
        'left',
        1,
      );
    }
  }

  const bytes = await encodeAnnouncementWebp(rows, rasterWidth, rasterHeight, true);
  return { bytes, width: rasterWidth, height: rasterHeight };
}
