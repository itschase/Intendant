import type { PaletteColors } from '../../shared/color-palettes';

const hex = /^#[\da-f]{6}$/i;

export function brandProofContrast(colors: PaletteColors) {
  const { foreground, background, accent, gradientEnd } = colors;
  if (![foreground, background, accent, ...(gradientEnd ? [gradientEnd] : [])].every(value => hex.test(value))) return null;
  const luminance = (color: string) => {
    const [r, g, b] = [1, 3, 5].map(offset => {
      const value = parseInt(color.slice(offset, offset + 2), 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return r * 0.2126 + g * 0.7152 + b * 0.0722;
  };
  const ratio = (a: string, b: string) => {
    const pair = [luminance(a), luminance(b)];
    return (Math.max(...pair) + 0.05) / (Math.min(...pair) + 0.05);
  };
  return {
    text: Math.min(ratio(foreground, background), ratio(foreground, gradientEnd ?? background)),
    button: ratio(foreground, accent),
  };
}
