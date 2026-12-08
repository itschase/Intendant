import type { ColorPaletteStyle } from './color-roles';

export const COLOR_PALETTE_WIDTH = 1024;
export const COLOR_PALETTE_MAX_HEIGHT = 920;
export const DISCORD_FIT_PALETTE_WIDTH = 768;
export const DISCORD_FIT_MAX_ASPECT = 1.15;

export function colorPaletteInk(hex: string): '#000000' | '#FFFFFF' {
  const linear = (offset: number) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? '#000000' : '#FFFFFF';
}

export function colorPaletteLayout(style: ColorPaletteStyle, itemCount: number) {
  // "tall" is the persisted value from the first release. Keep old drafts
  // compatible, but render them at an aspect Discord is less likely to shrink.
  const fitDiscord = style.artworkShape === 'tall';
  const width = fitDiscord ? DISCORD_FIT_PALETTE_WIDTH : COLOR_PALETTE_WIDTH;
  const maxHeight = fitDiscord ? Math.floor(width * DISCORD_FIT_MAX_ASPECT) : COLOR_PALETTE_MAX_HEIGHT;
  const padX = fitDiscord ? 12 : 22;
  const padY = fitDiscord ? 12 : 24;
  const headerHeight = fitDiscord ? 42 : 54;
  const colGap = fitDiscord ? 8 : 14;
  const rowGap = fitDiscord ? (style.density === 'compact' ? 6 : 8) : style.density === 'compact' ? 10 : 13;
  const requestedColumns = style.columns === 'auto'
    ? (itemCount <= 1 ? 1 : itemCount <= 12 ? 2 : 3)
    : style.columns;
  const filled = style.swatchAppearance === 'filled';
  const baseTileHeight = fitDiscord
    ? (style.density === 'compact' ? (style.showHex ? 70 : 56) : (style.showHex ? 80 : 64))
    : filled
      ? (style.density === 'compact' ? (style.showHex ? 68 : 60) : (style.showHex ? 78 : 70))
      : (style.density === 'compact' ? (style.showHex ? 60 : 52) : (style.showHex ? 72 : 60));
  const fits = (rowHeight: number, columns: number) => {
    const rows = Math.ceil(itemCount / columns);
    return padY * 2 + headerHeight + rows * rowHeight + Math.max(0, rows - 1) * rowGap;
  };
  // Add columns only when required by the height cap; never stretch a row
  // to consume space, and keep enough vertical room for stacked four-up tiles.
  const fourTileHeight = fitDiscord ? (style.showHex ? 108 : 92) : filled ? (style.showHex ? 104 : 94) : baseTileHeight;
  let columns = requestedColumns;
  while (columns < 4 && fits(baseTileHeight, columns) > maxHeight) columns++;
  const tileHeight = columns === 4 ? fourTileHeight : baseTileHeight;
  return {
    width,
    fitDiscord,
    columns,
    requestedColumns,
    padX,
    padY,
    headerHeight,
    colGap,
    rowGap,
    tileHeight,
    tileWidth: Math.floor((width - padX * 2 - colGap * (columns - 1)) / columns),
    height: fits(tileHeight, columns),
  };
}