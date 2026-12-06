export const paletteFields = ['background', 'foreground', 'accent', 'gradientEnd'] as const;
export type PaletteField = typeof paletteFields[number];
export type PaletteColors = Record<Exclude<PaletteField, 'gradientEnd'>, string> & { gradientEnd?: string };
export interface PaletteDraft { name: string; colors: PaletteColors }
export interface GuildPalette extends PaletteDraft { id: string; version: number }
export interface PalettePage { palettes: GuildPalette[]; next: string | null }

export function parsePalette(input: unknown): PaletteDraft | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const { name, colors } = input as Record<string, unknown>;
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 64 || !colors ||
      typeof colors !== 'object' || Array.isArray(colors)) return null;
  const { background, foreground, accent, gradientEnd } = colors as Record<string, unknown>;
  const hex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
  if (!hex(background) || !hex(foreground) || !hex(accent) || (gradientEnd !== undefined && !hex(gradientEnd))) return null;
  return { name: name.trim(), colors: { background: background.toLowerCase(), foreground: foreground.toLowerCase(),
    accent: accent.toLowerCase(), ...(gradientEnd === undefined ? {} : { gradientEnd: gradientEnd.toLowerCase() }) } };
}