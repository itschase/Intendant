import { describe, expect, it } from 'vitest';
import { COLOR_PALETTE_MAX_HEIGHT, COLOR_PALETTE_WIDTH, colorPaletteInk, colorPaletteLayout } from '../shared/color-palette-layout';
import { DEFAULT_COLOR_PALETTE_STYLE, type ColorRoleGroupSettings } from '../shared/color-roles';
import { renderColorPalettePageWebp } from '../worker/lib/color-palette-render';
import { decodeBannerWebp } from './banner-webp-helpers';

const settings: ColorRoleGroupSettings = {
  title: 'Server swatches',
  description: '',
  channelId: '',
  transportMode: 'select',
  allowDeselect: true,
  singleChoice: true,
  paletteStyle: {
    ...DEFAULT_COLOR_PALETTE_STYLE,
    columns: 1,
    density: 'comfortable',
    showHex: true,
    swatchAppearance: 'filled',
  },
  options: Array.from({ length: 25 }, (_, index) => ({
    roleId: String(195000000000000200n + BigInt(index)),
    label: `Color ${index + 1}`,
    colorHexSnapshot: index === 24 ? '#1a2b3c' : '#da55ce',
    roleColorStyle: 'solid',
  })),
};

describe('Color Roles full-width palette artwork', () => {
  it('fits the maximum legacy page without clipping a final swatch', async () => {
    const page = colorPaletteLayout(settings.paletteStyle, 25);
    const rendered = await renderColorPalettePageWebp({ settings, pageIndex: 0 });
    expect(rendered.width).toBe(COLOR_PALETTE_WIDTH);
    expect(rendered.height).toBe(page.height);
    expect(rendered.height).toBeLessThanOrEqual(COLOR_PALETTE_MAX_HEIGHT);
    expect(page.columns).toBe(3);
    expect(new TextDecoder().decode(rendered.bytes.subarray(8, 16))).toBe('WEBPVP8L');

    const pixels = await decodeBannerWebp(rendered.bytes);
    expect([pixels.width, pixels.height]).toEqual([rendered.width, rendered.height]);
    const x = page.padX + page.tileWidth - 10;
    const y = page.padY + page.headerHeight + 8 * (page.tileHeight + page.rowGap) + Math.floor(page.tileHeight / 2);
    const pos = (y * pixels.width + x) * 4;
    expect([...pixels.rgba.subarray(pos, pos + 4)]).toEqual([26, 43, 60, 255]);
  });

  it('renders four tall columns and preserves the final swatch at full resolution', async () => {
    const wideSettings: ColorRoleGroupSettings = { ...settings, transportMode: 'buttons', paletteStyle: { ...settings.paletteStyle, columns: 4, colorsPerPage: '10', showNumbers: false, buttonLabelMode: 'number' } };
    const shape = colorPaletteLayout(wideSettings.paletteStyle, 10);
    expect(shape.columns).toBe(4);
    expect(shape.tileHeight).toBeGreaterThan(90);
    expect(colorPaletteLayout(wideSettings.paletteStyle, 25).columns).toBe(4);
    const image = await renderColorPalettePageWebp({ settings: wideSettings, pageIndex: 0 });
    expect([image.width, image.height]).toEqual([1024, shape.height]);
    const data = await decodeBannerWebp(image.bytes);
    const x = shape.padX + (shape.tileWidth + shape.colGap) + 10;
    const y = shape.padY + shape.headerHeight + 2 * (shape.tileHeight + shape.rowGap) + 18;
    const pos = (y * data.width + x) * 4;
    expect([...data.rgba.subarray(pos, pos + 4)]).toEqual([218, 85, 206, 255]);
  });

  it('renders an exact tall WebP at 1:3 and stays within two columns for a full card', async () => {
    const tall: ColorRoleGroupSettings = { ...settings, paletteStyle: { ...settings.paletteStyle, columns: 4, artworkShape: 'tall' } };
    const layout = colorPaletteLayout(tall.paletteStyle, 25);
    expect(layout.columns).toBe(2);
    const rendered = await renderColorPalettePageWebp({ settings: tall, pageIndex: 0 });
    expect([rendered.width, rendered.height]).toEqual([512, 1536]);
    const { rgba } = await decodeBannerWebp(rendered.bytes);
    const x = layout.padX + layout.tileWidth - 10;
    const y = layout.padY + layout.headerHeight + 12 * (layout.tileHeight + layout.rowGap) + 12;
    const offset = (y * rendered.width + x) * 4;
    expect([...rgba.subarray(offset, offset + 4)]).toEqual([26, 43, 60, 255]);
  });

  it('uses the requested columns on smaller pages and contrasts text against each solid fill', () => {
    expect(colorPaletteLayout(settings.paletteStyle, 8).columns).toBe(1);
    expect(colorPaletteInk('#000000')).toBe('#FFFFFF');
    expect(colorPaletteInk('#ffffff')).toBe('#000000');
    expect(colorPaletteInk('#1a2b3c')).toBe('#FFFFFF');
    expect(colorPaletteInk('#ff0000')).toBe('#000000');
  });
});