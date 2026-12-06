export const announcementLayerMax = 12;
export const announcementLayerPaintBudget = 14_000; // 140% of a canvas, measured in square percentage points.
const tokenPattern = /\{(?:member\.name|server\.name|event\.title)\}/g;

export type ArtworkVariables = { member?: string; server: string; rule: string };
export type ArtworkLayer = {
  kind: 'rectangle' | 'ellipse' | 'text' | 'initials';
  x: number; y: number; width: number; height: number;
  color: string; opacity: number;
  text?: string;
  align?: 'left' | 'center' | 'right';
  size?: number;
};

const bounded = (value: unknown, low: number, high: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= low && value <= high;

export function validArtworkLine(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 120 && !/[{}]/.test(value.replace(tokenPattern, ''));
}

export function substituteArtworkVariables(line: string, variables: ArtworkVariables) {
  return line.replace(tokenPattern, token => token === '{member.name}' ? variables.member ?? 'Member' :
    token === '{server.name}' ? variables.server : variables.rule);
}

export function parseArtworkLayers(input: unknown): ArtworkLayer[] | null {
  if (!Array.isArray(input) || input.length < 1 || input.length > announcementLayerMax) return null;
  const layers: ArtworkLayer[] = [];
  let paintedArea = 0;
  for (const value of input) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const { kind, x, y, width, height, color, opacity, text, align, size } = value as Record<string, unknown>;
    if ((kind !== 'rectangle' && kind !== 'ellipse' && kind !== 'text' && kind !== 'initials') ||
        !bounded(x, 0, 99) || !bounded(y, 0, 99) || !bounded(width, 1, 100 - x) || !bounded(height, 1, 100 - y) ||
        !bounded(opacity, 5, 100) || typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return null;
    if ((kind === 'text' && !validArtworkLine(text)) || (text !== undefined && !validArtworkLine(text)) ||
        (align !== undefined && align !== 'left' && align !== 'center' && align !== 'right') ||
        (size !== undefined && !bounded(size, 10, 100))) return null;
    if (kind === 'rectangle' || kind === 'ellipse') paintedArea += width * height;
    layers.push({ kind, x, y, width, height, color, opacity, ...(text === undefined ? {} : { text }),
      ...(align === undefined ? {} : { align }), ...(size === undefined ? {} : { size }) });
  }
  return paintedArea <= announcementLayerPaintBudget ? layers : null;
}

export function newArtworkLayer(kind: ArtworkLayer['kind'], foreground: string, accent: string): ArtworkLayer {
  const common = { x: 15, y: 30, width: 70, height: 30, opacity: 100 };
  if (kind === 'text') return { ...common, kind, color: foreground, align: 'center', size: 70, text: '{event.title}' };
  if (kind === 'initials') return { ...common, kind, x: 3, y: 26, width: 22, height: 48, color: foreground, align: 'center', size: 60 };
  return { ...common, kind, color: accent, opacity: 80 };
}

export function starterArtworkLayers(foreground: string, accent: string): ArtworkLayer[] {
  return [
    { ...newArtworkLayer('ellipse', foreground, accent), x: 5, y: 26, width: 18, height: 48, opacity: 100 },
    { ...newArtworkLayer('initials', foreground, accent), x: 5, y: 26, width: 18, height: 48 },
    { ...newArtworkLayer('text', foreground, accent), x: 28, y: 20, width: 67, height: 30, align: 'left' },
    { ...newArtworkLayer('text', foreground, accent), x: 28, y: 55, width: 67, height: 25, align: 'left',
      text: '{member.name} / {server.name}', size: 50 },
  ];
}
