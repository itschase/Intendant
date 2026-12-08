import type { ColorPaletteStyle } from './color-roles';

export const COLOR_PALETTE_WIDTH = 1024;
export const COLOR_PALETTE_MAX_HEIGHT = 920;

export function colorPaletteInk(hex: string): '#000000' | '#FFFFFF' {
  const linear = (offset: number) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? '#000000' : '#FFFFFF';
}

export function colorPaletteLayout(style: ColorPaletteStyle, itemCount: number) {
  const padX = 22;
  const padY = 24;
  const headerHeight = 54;
  const colGap = 14;
  const rowGap = style.density === 'compact' ? 10 : 13;
  const tileHeight = style.swatchAppearance === 'filled'
    ? style.columns === 4 ? (style.showHex ? 104 : 94)
      : style.density === 'compact' ? (style.showHex ? 68 : 60) : (style.showHex ? 78 : 70)
    : style.density === 'compact' ? (style.showHex ? 60 : 52) : (style.showHex ? 72 : 60);
  const requestedColumns = style.columns === 'auto' ? (itemCount <= 1 ? 1 : itemCount <= 12 ? 2 : 3) : style.columns;
  const maxRows = Math.floor((COLOR_PALETTE_MAX_HEIGHT - padY * 2 - headerHeight + rowGap) / (tileHeight + rowGap));
  // A dense page can require more columns, but must never clip the final rows.
  const columns = Math.max(requestedColumns, Math.ceil(itemCount / maxRows));
  const rows = Math.ceil(itemCount / columns);
  return {
    columns,
    requestedColumns,
    padX,
    padY,
    headerHeight,
    colGap,
    rowGap,
    tileHeight,
    tileWidth: Math.floor((COLOR_PALETTE_WIDTH - padX * 2 - colGap * (columns - 1)) / columns),
    height: padY * 2 + headerHeight + rows * tileHeight + Math.max(0, rows - 1) * rowGap,
  };
}