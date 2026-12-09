import type { Env } from '../types';
import { sha256Hex } from './crypto';
import type { FetchLike } from './discord-api';
import { inspectUploadedImageData } from './media-safety';

const namePattern = /^[a-z0-9_.]{1,30}$/;
const photoHost = /^(?:scontent(?:-[a-z0-9-]+)?\.(?:cdninstagram\.com|fbcdn\.net))$/;
const maxPhoto = 192 * 1024;
const supportedPhotoTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const maxEmbed = 384 * 1024;

// The public profile embed carries its own context. Do not use an owner's
// image from a post, a different username, the site logo, or a sign-in page.
export function instagramEmbedPhoto(html: string, handle: string): URL | null {
  const flat = html.replace(/\\+(?=["/])/g, '');
  const context = /"isProfileEmbed"\s*:\s*true\s*,\s*"contextJSON"\s*:\s*"\{\s*"context"\s*:\s*\{\s*"username"\s*:\s*"([a-zA-Z0-9_.]{1,30})"/.exec(flat);
  if (!context || context[1].toLowerCase() !== handle) return null;
  const metadata = flat.slice(context.index + context[0].length).split(/"(?:latest_media|gating|profile_link|edge_owner_to_timeline_media)"\s*:/, 1)[0].slice(0, 1500);
  const photo = /"profile_pic_url"\s*:\s*"(https:[^"<> ]{10,900})"/.exec(metadata)?.[1];
  if (!photo) return null;
  try {
    const u = new URL(photo.replaceAll('&amp;', '&').replace(/\\+u0026/g, '&'));
    return u.protocol === 'https:' && photoHost.test(u.hostname) && !u.port && !u.username && !u.password && !u.hash &&
      /^\/v\/t[0-9a-z.-]+-19\/[\d_]+_n\.jpg$/i.test(u.pathname) ? u : null;
  } catch { return null; }
}

async function readBytes(response: Response, size: number): Promise<Uint8Array | null> {
  const body = response.body;
  if (!body) return null;
  if (!response.ok || Number(response.headers.get('content-length')) > size) { void body.cancel(); return null; }
  const reader = body.getReader();
  const pieces: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const piece = await reader.read();
      if (piece.done) break;
      bytes += piece.value.byteLength;
      if (bytes > size) return null;
      pieces.push(piece.value);
    }
  } finally { void reader.cancel().catch(() => undefined); }
  const result = new Uint8Array(bytes);
  let offset = 0;
  for (const piece of pieces) { result.set(piece, offset); offset += piece.length; }
  return result;
}

export async function refreshInstagramPublicAvatar(env: Env, guildId: string, handle: string, origin: string, fetcher: FetchLike): Promise<string | null> {
  if (!namePattern.test(handle)) return null;
  const signal = AbortSignal.timeout(5500);
  try {
    const source = await fetcher('https://www.instagram.com/' + encodeURIComponent(handle) + '/embed/', {
      redirect: 'manual', signal, headers: { Accept: 'text/html' },
    });
    if (!/^text\/html(?:;|$)/i.test(source.headers.get('content-type') ?? '')) { void source.body?.cancel(); return null; }
    const markup = await readBytes(source, maxEmbed);
    if (!markup) return null;
    const photo = instagramEmbedPhoto(new TextDecoder().decode(markup), handle);
    if (!photo) return null;
    return storeCreatorPublicAvatar(env, guildId, handle, origin, fetcher, photo, signal, 'Instagram public profile photo');
  } catch { return null; }
}

export async function storeCreatorPublicAvatar(env: Env, guildId: string, handle: string, origin: string,
  fetcher: FetchLike, photo: URL, signal: AbortSignal, name: string): Promise<string | null> {
  try {
    const id = 'creatoravatar_' + await sha256Hex(guildId + ':' + handle + ':' + photo.pathname);
    const query = "SELECT public_token FROM guild_media_assets WHERE id = ? AND guild_id = ? AND name = ?";
    const cached = await env.DB.prepare(query).bind(id, guildId, name).first<{ public_token: string }>();
    const asset = (token: string) => origin + '/api/media/public/' + id + '/' + token;
    if (cached?.public_token) return asset(cached.public_token);
    const image = await fetcher(photo.href, { redirect: 'manual', signal, headers: { Accept: 'image/jpeg,image/png,image/webp' } });
    const contentType = (image.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase();
    if (image.redirected || !supportedPhotoTypes.has(contentType)) { void image.body?.cancel(); return null; }
    const bytes = await readBytes(image, maxPhoto);
    if (!bytes) return null;
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const validated = inspectUploadedImageData(btoa(binary), maxPhoto);
    if (!validated.ok || validated.image.contentType !== contentType || !validated.image.width || !validated.image.height ||
        validated.image.width < 32 || validated.image.height < 32 || validated.image.width > 1024 || validated.image.height > 1024) return null;
    const token = crypto.randomUUID().replaceAll('-', '');
    const stored = await env.DB.prepare(
      "INSERT INTO guild_media_assets (id, guild_id, name, kind, source_type, content_type, byte_size, width, height, data_base64, public_token, created_by_user_id, created_at) " +
      "VALUES (?, ?, ?, 'thumbnail', 'generated_card', ?, ?, ?, ?, ?, ?, 'system_creator_hub', ?) ON CONFLICT(id) DO NOTHING",
    ).bind(id, guildId, name, validated.image.contentType, validated.image.byteSize, validated.image.width, validated.image.height, validated.image.base64, token, new Date().toISOString()).run();
    if (stored.meta.changes === 1) return asset(token);
    const winner = await env.DB.prepare(query).bind(id, guildId, name).first<{ public_token: string }>();
    return winner?.public_token ? asset(winner.public_token) : null;
  } catch { return null; }
}
