import type { ColorPaletteStyle } from './color-roles';

export const COLOR_PALETTE_WIDTH = 1024;
export const COLOR_PALETTE_MAX_HEIGHT = 920;
export const DISCORD_FIT_PALETTE_WIDTH = 768;
export const DISCORD_FIT_MAX_ASPECT = 1.15;
export const DISCORD_CHANNEL_PALETTE_MAX_HEIGHT = 460;
const DISCORD_CHANNEL_MIN_CAPACITY = 10;

export function colorPaletteInk(hex: string): '#000000' | '#FFFFFF' {
  const linear = (offset: number) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? '#000000' : '#FFFFFF';
}

function discordChannelRows(style: ColorPaletteStyle) {
  const padY = 12;
  const headerHeight = 42;
  const rowGap = style.density === 'compact' ? 6 : 8;
  const baseTileHeight = style.density === 'compact' ? (style.showHex ? 68 : 56) : (style.showHex ? 76 : 64);
  const fourTileHeight = style.showHex ? 108 : 92;
  const capacity = (columns: number) =>
    Math.floor((DISCORD_CHANNEL_PALETTE_MAX_HEIGHT - padY * 2 - headerHeight + rowGap)
      / ((columns === 4 ? fourTileHeight : baseTileHeight) + rowGap)) * columns;
  return { padY, headerHeight, rowGap, baseTileHeight, fourTileHeight, capacity };
}

export function discordChannelPaletteCapacity(style: ColorPaletteStyle, requested: number) {
  const grid = discordChannelRows(style);
  // Respect the requested columns unless they'd exceed the five-card budget
  // (50 roles). On small pages the renderer can still use fewer columns.
  let columns = style.columns === 'auto' ? (requested <= 12 ? 2 : 3) : style.columns;
  while (columns < 4 && grid.capacity(columns) < DISCORD_CHANNEL_MIN_CAPACITY) columns++;
  const cap = grid.capacity(columns);
  const perPage = Math.min(requested, cap);
  if (!style.balanceRows) return perPage;
  return Math.min(Math.ceil(perPage / columns) * columns, cap);
}

export function colorPaletteLayout(style: ColorPaletteStyle, itemCount: number) {
  // "tall" is the persisted value from the first release. Keep old drafts
  // compatible, but render them at an aspect Discord is less likely to shrink.
  const single = style.artworkShape === 'single';
  const fitChannel = style.artworkShape === 'channel';
  const fitDiscord = fitChannel || style.artworkShape === 'tall';
  const width = fitDiscord ? DISCORD_FIT_PALETTE_WIDTH : COLOR_PALETTE_WIDTH;
  const maxHeight = fitChannel ? DISCORD_CHANNEL_PALETTE_MAX_HEIGHT : fitDiscord ? Math.floor(width * DISCORD_FIT_MAX_ASPECT) : COLOR_PALETTE_MAX_HEIGHT;
  const padX = single || fitDiscord ? 12 : 22;
  const channelRows = fitChannel ? discordChannelRows(style) : null;
  const padY = channelRows?.padY ?? (single || fitDiscord ? 12 : 24);
  const headerHeight = channelRows?.headerHeight ?? (single || fitDiscord ? 42 : 54);
  const colGap = single || fitDiscord ? 8 : 14;
  const rowGap = single ? 6 : channelRows?.rowGap ?? (fitDiscord ? (style.density === 'compact' ? 6 : 8) : style.density === 'compact' ? 10 : 13);
  const requestedColumns = single ? Math.min(4, Math.max(1, itemCount)) : style.columns === 'auto'
    ? (itemCount <= 1 ? 1 : itemCount <= 12 ? 2 : 3)
    : style.columns;
  const filled = style.swatchAppearance === 'filled';
  const baseTileHeight = channelRows?.baseTileHeight ?? (fitDiscord
    ? (style.density === 'compact' ? (style.showHex ? 70 : 56) : (style.showHex ? 80 : 64))
    : filled
      ? (style.density === 'compact' ? (style.showHex ? 68 : 60) : (style.showHex ? 78 : 70))
      : (style.density === 'compact' ? (style.showHex ? 60 : 52) : (style.showHex ? 72 : 60)));
  const fits = (rowHeight: number, columns: number) => {
    const rows = Math.ceil(itemCount / columns);
    return padY * 2 + headerHeight + rows * rowHeight + Math.max(0, rows - 1) * rowGap;
  };
  // Add columns only when required by the height cap; never stretch a row
  // to consume space, and keep enough vertical room for stacked four-up tiles.
  const fourTileHeight = channelRows?.fourTileHeight ?? (fitDiscord ? (style.showHex ? 108 : 92) : filled ? (style.showHex ? 104 : 94) : baseTileHeight);
  let columns = requestedColumns;
  while (!single && columns < 4 && fits(baseTileHeight, columns) > maxHeight) columns++;
  const tileHeight = single ? (style.density === 'compact' ? (style.showHex ? 60 : 52) : (style.showHex ? 66 : 58)) : columns === 4 ? fourTileHeight : baseTileHeight;
  return {
    width,
    fitDiscord,
    fitChannel,
    single,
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