import { CONTENT_BUNDLE_PLATFORM_LABELS, parseContentBundleLink, type ContentBundleLink, type ContentBundlePlatform } from '../../shared/content-bundles';

interface Seed { title: string; link: ContentBundleLink; created: number }
const key = (guildId: string, fixture: boolean) => 'intendant:bundle-seed:' + (fixture ? 'demo:' : 'live:') + guildId;
const maxAge = 30 * 60_000;

export function queueCreatorBundle(guildId: string, fixture: boolean, input: { title: string; platform: string; url: string }): boolean {
  if (!/^\d{17,20}$/.test(guildId)) return false;
  const label = input.platform.trim().toLowerCase();
  const platform = (Object.hasOwn(CONTENT_BUNDLE_PLATFORM_LABELS, label) ? label : 'other') as ContentBundlePlatform;
  const link = parseContentBundleLink({ id: crypto.randomUUID(), platform, label: CONTENT_BUNDLE_PLATFORM_LABELS[platform], url: input.url });
  const title = input.title.replace(/\p{Cc}+/gu, ' ').trim().slice(0, 100);
  if (!link || !title) return false;
  try { sessionStorage.setItem(key(guildId, fixture), JSON.stringify({ title, link, created: Date.now() })); return true; }
  catch { return false; }
}

export function readCreatorBundle(guildId: string, fixture: boolean): Seed | null {
  try {
    const seed = JSON.parse(sessionStorage.getItem(key(guildId, fixture)) ?? 'null') as Partial<Seed> | null;
    if (!seed || typeof seed.created !== 'number' || seed.created > Date.now() || seed.created < Date.now() - maxAge ||
        typeof seed.title !== 'string' || !seed.title.trim() || seed.title.length > 100) return null;
    const link = parseContentBundleLink(seed.link);
    return link ? { created: seed.created, title: seed.title, link } : null;
  } catch { return null; }
}

export function clearCreatorBundle(guildId: string, fixture: boolean): void {
  try { sessionStorage.removeItem(key(guildId, fixture)); } catch { /* storage may be disabled */ }
}
