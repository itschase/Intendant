import { parsePalette, type PaletteColors } from './color-palettes';

export const brandSurfaces = ['studio', 'creator-hub', 'directory'] as const;
export type BrandSurface = typeof brandSurfaces[number];
export const brandLayouts = ['stacked', 'horizontal', 'compact'] as const;
export type BrandLayout = typeof brandLayouts[number];
export const brandAssets = ['logo', 'avatar', 'cover'] as const;
export type BrandAsset = typeof brandAssets[number];
export type BrandKitStyle = {
  colors: PaletteColors; assets: Partial<Record<BrandAsset, string>>; cta: string; layout: BrandLayout;
};
export type BrandKitInput = BrandKitStyle & { name: string };
export type BrandKitRevision = BrandKitInput & { id: string; version: number; createdAt: string };
export type BrandOverrides = { colors?: PaletteColors; assets?: Partial<Record<BrandAsset, string | null>>; cta?: string; layout?: BrandLayout };
export type BrandPlacement = {
  surface: BrandSurface; target: string; kitId: string; version: number;
  generation: number; overrides: BrandOverrides; kit: BrandKitRevision;
};
export interface BrandWorkspace { kits: BrandKitRevision[]; placements: BrandPlacement[]; canEdit: boolean; }

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function isBrandSurface(value: unknown): value is BrandSurface {
  return brandSurfaces.some(surface => surface === value);
}

export function isBrandTarget(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(value);
}

export function isBrandId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
}

export function isBrandVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 30;
}

function assetUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value || value.length > 500 || /[\s\\]/.test(value)) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.hash) return url.href;
  } catch { return; }
}

export function parseBrandOverrides(value: unknown): BrandOverrides | null {
  const data = record(value);
  if (!data || Object.keys(data).some(key => !['colors','assets','cta','layout'].includes(key))) return null;
  const result: BrandOverrides = {};
  if (data.colors !== undefined) {
    const palette = parsePalette({ name: 'Brand', colors: data.colors });
    if (!palette) return null;
    result.colors = palette.colors;
  }
  if (data.assets !== undefined) {
    const assets = record(data.assets);
    if (!assets || Object.keys(assets).some(key => !brandAssets.some(asset => asset === key))) return null;
    result.assets = {};
    for (const asset of brandAssets) {
      const value = assets[asset];
      if (value === undefined) continue;
      if (value === null) { result.assets[asset] = null; continue; }
      const parsed = assetUrl(value);
      if (!parsed) return null;
      result.assets[asset] = parsed;
    }
  }
  if (data.cta !== undefined) {
    if (typeof data.cta !== 'string' || data.cta.trim().length > 80) return null;
    result.cta = data.cta.trim();
  }
  if (data.layout !== undefined) {
    if (data.layout !== 'stacked' && data.layout !== 'horizontal' && data.layout !== 'compact') return null;
    result.layout = data.layout;
  }
  return result;
}

export function parseBrandKit(value: unknown): BrandKitInput | null {
  const data = record(value);
  if (!data) return null;
  const { name, ...style } = data;
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 64) return null;
  const parsed = parseBrandOverrides(style);
  if (!parsed?.colors || !parsed.assets || parsed.cta === undefined || parsed.layout === undefined) return null;
  const assets: BrandKitInput['assets'] = {};
  for (const asset of brandAssets) {
    const url = parsed.assets[asset];
    if (url === null) return null;
    if (url) assets[asset] = url;
  }
  return { name: name.trim(), colors: parsed.colors, assets, cta: parsed.cta, layout: parsed.layout };
}

// Consumers copy resolved values into the draft; Discord publication bodies must never retain a live kit pointer.
export function resolveBrandStyle(kit: BrandKitStyle, overrides: BrandOverrides = {}): BrandKitStyle {
  const assets = { ...kit.assets };
  for (const asset of brandAssets) {
    const override = overrides.assets?.[asset];
    if (override === null) delete assets[asset];
    else if (override !== undefined) assets[asset] = override;
  }
  return { colors: { ...(overrides.colors ?? kit.colors) }, assets, cta: overrides.cta ?? kit.cta, layout: overrides.layout ?? kit.layout };
}

export function diffBrandStyle(before: BrandKitInput, after: BrandKitInput): string[] {
  const labels: string[] = [];
  if (before.name !== after.name) labels.push('Name');
  for (const key of ['background','foreground','accent','gradientEnd'] as const) {
    if (before.colors[key] !== after.colors[key]) labels.push(key === 'gradientEnd' ? 'Gradient' : key[0].toUpperCase() + key.slice(1));
  }
  for (const key of brandAssets) {
    if (before.assets[key] !== after.assets[key]) labels.push(key[0].toUpperCase() + key.slice(1));
  }
  if (before.cta !== after.cta) labels.push('CTA label');
  if (before.layout !== after.layout) labels.push('Layout');
  return labels;
}
