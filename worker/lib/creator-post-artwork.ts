import { visibleCreatorCards, type CreatorSection } from '../../shared/creator-hub';
import type { Env } from '../types';
import { readCreatorArtworkSource } from './creator-artwork-source';
import { sha256Hex } from './crypto';
import type { FetchLike } from './discord-api';
import { base64ToUint8Array, losslessWebpDimensions } from './media-safety';
import { youtubeVideoIdFromThumbnail, youtubeVideoIdFromUrl } from './youtube-thumbnail';

const width = 1200;
const height = 675;
const maxOverlayBytes = 512 * 1024;
const maxOutputBytes = 1280 * 1024;
const monthlyCacheLimit = 1500;
const prefix = 'creatormedia_';
const ownedMediaPath = /^\/api\/media\/public\/(med_[a-f0-9-]{36})\/([a-f0-9]{32})$/;
type ComposedArtwork = NonNullable<CreatorSection['renderedPostArtwork']>;
type OverlayStatus = 'ready' | 'not-needed' | 'unavailable';

export function creatorOverlayRef(raw: string, origin: string): { id: string; token: string } | null {
  try {
    const url = new URL(raw);
    if (url.origin !== origin || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
    const match = ownedMediaPath.exec(url.pathname);
    return match ? { id: match[1], token: match[2] } : null;
  } catch { return null; }
}

async function readBoundedBase64(stream: ReadableStream<Uint8Array>): Promise<string | null> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let base64 = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (base64.length + value.byteLength > 4 * Math.ceil(maxOutputBytes / 3)) return null;
      base64 += decoder.decode(value, { stream: true });
    }
    const head = base64ToUint8Array(base64.slice(0, 40));
    const dimensions = losslessWebpDimensions(head);
    return dimensions?.width === width && dimensions.height === height ? base64 : null;
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

/** Applies only to the visible, current provider lead; never changes post links,
 * the static profile cover, fixed banners, or manually edited post artwork. */
export function creatorLeadForOverlay(section: CreatorSection) {
  if (section.mode !== 'automatic' || !section.postArtwork || section.previewBannerUrl ||
      section.layout === 'links' || section.layout === 'rows') return null;
  const lead = visibleCreatorCards(section)[0];
  if (!lead?.imageUrl || !section.cards.some(post => post.url === lead.url && post.imageUrl === lead.imageUrl)) return null;
  if (section.cardOverrides?.some(post => post.url === lead.url && post.imageUrl)) return null;
  if (section.platform.toLowerCase() === 'youtube') {
    // This input is a public RSS/CDN asset, never a thumbnail from the YouTube
    // Data API service. Require exact same-video identity on both paths.
    const videoId = youtubeVideoIdFromUrl(lead.url);
    if (!videoId || youtubeVideoIdFromThumbnail(lead.imageUrl) !== videoId) return null;
  }
  return { postUrl: lead.url, sourceUrl: lead.imageUrl, overlayUrl: section.postArtwork.overlayUrl };
}

async function readGuildOverlay(db: D1Database, guildId: string, raw: string, origin: string) {
  const ref = creatorOverlayRef(raw, origin);
  if (!ref) return null;
  const row = await db.prepare(
    "SELECT data_base64, byte_size FROM guild_media_assets WHERE guild_id = ? AND id = ? AND public_token = ? AND source_type = 'generated_card' AND content_type = 'image/webp' AND width = ? AND height = ?",
  ).bind(guildId, ref.id, ref.token, width, height).first<{ data_base64: string | null; byte_size: number | null }>();
  if (!row?.data_base64 || !row.byte_size || row.byte_size > maxOverlayBytes) return null;
  const dimensions = losslessWebpDimensions(base64ToUint8Array(row.data_base64.slice(0, 40)));
  return dimensions?.hasAlpha ? row.data_base64 : null;
}

export type ApplyCreatorArtworkResult = { section: CreatorSection; status: OverlayStatus };

/** Images transformations are opt-in and immutable. Unchanged inputs keep
 * their exact URLs; a failed transform never changes the underlying post. */
export async function applyCreatorPostArtwork(
  env: Env, guildId: string, origin: string, section: CreatorSection,
  fetcher: FetchLike, actorUserId: string, previous?: CreatorSection,
  now = Date.now(),
): Promise<ApplyCreatorArtworkResult> {
  const draft = { ...section };
  delete draft.renderedPostArtwork;
  const lead = creatorLeadForOverlay(section);
  if (!lead) return { section: draft, status: 'not-needed' };
  const fallback = { section: draft, status: 'unavailable' } as const;
  if (!env.IMAGES) return fallback;
  try {
    // Match only server-produced records, never a URL sent by the browser.
    const previousArtwork = previous?.renderedPostArtwork;
    if (previousArtwork && previousArtwork.overlayUrl === lead.overlayUrl &&
        previousArtwork.postUrl === lead.postUrl && previousArtwork.sourceUrl === lead.sourceUrl) {
      return { section: { ...draft, renderedPostArtwork: previousArtwork }, status: 'ready' };
    }
    const overlay = await readGuildOverlay(env.DB, guildId, lead.overlayUrl, origin);
    if (!overlay) return fallback;
    const monthPrefix = prefix + new Date(now).toISOString().slice(0, 7) + '_';
    const id = monthPrefix + await sha256Hex(JSON.stringify(['v1', guildId, lead]));
    const cached = await env.DB.prepare(
      "SELECT public_token FROM guild_media_assets WHERE id = ? AND guild_id = ? AND source_type = 'generated_card' AND content_type = 'image/webp'",
    ).bind(id, guildId).first<{ public_token: string }>();
    const result = (token: string): ApplyCreatorArtworkResult => {
      const artifact: ComposedArtwork = { ...lead, imageUrl: origin + '/api/media/public/' + id + '/' + token };
      return { section: { ...draft, renderedPostArtwork: artifact }, status: 'ready' };
    };
    if (cached?.public_token) return result(cached.public_token);

    // Hard app headroom below Images Free's 5,000 unique transformations per month.
    // The prefix range uses the primary key and the inner LIMIT bounds work.
    const count = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM (SELECT id FROM guild_media_assets WHERE id >= ? AND id < ? LIMIT ?)",
    ).bind(monthPrefix, monthPrefix + '~', monthlyCacheLimit).first<{ n: number }>();
    if ((count?.n ?? 0) >= monthlyCacheLimit) return fallback;
    const source = await readCreatorArtworkSource(lead.sourceUrl, fetcher);
    if (!source?.body) return fallback;
    const layer = env.IMAGES.input(new Blob([overlay]).stream(), { encoding: 'base64' });
    const image = await env.IMAGES.input(source.body)
      .transform({ width, height, fit: 'cover', gravity: 'center' })
      .draw(layer, { top: 0, left: 0, opacity: 1, repeat: false })
      .output({ format: 'image/webp', quality: 100, anim: false });
    if (image.contentType() !== 'image/webp') return fallback;
    const base64 = await readBoundedBase64(image.image({ encoding: 'base64' }));
    if (!base64) return fallback;
    const token = crypto.randomUUID().replaceAll('-', '');
    const byteSize = 3 * (base64.length / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
    const saved = await env.DB.prepare(
      "INSERT INTO guild_media_assets (id, guild_id, name, kind, source_type, content_type, byte_size, width, height, data_base64, public_token, created_by_user_id, created_at) " +
      "VALUES (?, ?, 'Creator Hub rendered artwork', 'thumbnail', 'generated_card', 'image/webp', ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
    ).bind(id, guildId, byteSize, width, height, base64, token, actorUserId, new Date(now).toISOString()).run();
    if (saved.meta.changes === 1) return result(token);
    const winner = await env.DB.prepare("SELECT public_token FROM guild_media_assets WHERE id = ? AND guild_id = ?").bind(id, guildId)
      .first<{ public_token: string }>();
    return winner?.public_token ? result(winner.public_token) : fallback;
  } catch { return fallback; }
}
