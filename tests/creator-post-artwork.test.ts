import { Miniflare } from 'miniflare';
import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { validateCreatorHub, type CreatorSection } from '../shared/creator-hub';
import { applyCreatorPostArtwork, creatorLeadForOverlay, creatorOverlayRef } from '../worker/lib/creator-post-artwork';
import type { FetchLike } from '../worker/lib/discord-api';
import { inspectUploadedImageData } from '../worker/lib/media-safety';

const guildId = '123456789012345678';
const secondGuild = '234567890123456789';
const actor = '334567890123456789';
const app = 'https://intendant.example.com';
const overlayId = 'med_abcd0000-1234-5678-1234-567812345678';
const token = '0123456789abcdef0123456789abcdef';
const overlayUrl = app + '/api/media/public/' + overlayId + '/' + token;
const video = 'ByhQjJ_f8xo', secondVideo = 'jNQXAC9IVRw';
const videoUrl = (id: string) => 'https://www.youtube.com/watch?v=' + id;
const thumbnail = (id: string) => 'https://i.ytimg.com/vi/' + id + '/hq720_2.jpg';
const now = Date.UTC(2026, 11, 8);
const imageHeader = (transparent: boolean) => {
  const header = Buffer.from('RIFF0000WEBPVP8L0000/0000');
  header.writeUInt32LE((1199 + 674 * 16384 + (transparent ? 268435456 : 0)) >>> 0, 21);
  return header.toString('base64');
};
const transparentWebp = imageHeader(true), opaqueWebp = imageHeader(false);
const jpgFixture = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 8, 11, 12, 13, 14, 15, 16]);
const card = (id: string) => ({ title: 'Latest upload', url: videoUrl(id), description: '', buttonLabel: 'Watch', imageUrl: thumbnail(id) });
const section = (id: string): CreatorSection => validateCreatorHub({ title: 'Community', sections: [{
  platform: 'YouTube', mode: 'automatic', layout: 'showcase', profileUrl: 'https://www.youtube.com/@Example',
  handle: '@Example', subtitle: '', accent: '#ff0000', cards: [card(id)], postArtwork: { overlayUrl },
}] }).sections[0];

let runtime: Miniflare;
let db: D1Database;
beforeAll(async () => {
  runtime = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response() } }', d1Databases: { DB: 'creator-post-artwork' } });
  db = await runtime.getD1Database('DB') as unknown as D1Database;
  await db.prepare('CREATE TABLE guilds (id TEXT PRIMARY KEY)').run();
  const migration = await readFile(new URL('../migrations/0004_embed_studio_social_alerts.sql', import.meta.url), 'utf8');
  const schema = migration.split(';').find(query => query.includes('CREATE TABLE IF NOT EXISTS guild_media_assets'));
  await db.prepare(schema!).run();
  await db.prepare('INSERT INTO guilds VALUES (?), (?)').bind(guildId, secondGuild).run();
  await db.prepare("INSERT INTO guild_media_assets (id,guild_id,name,kind,source_type,content_type,byte_size,width,height,data_base64,public_token,created_by_user_id,created_at) VALUES (?,?, 'Logo overlay','thumbnail','generated_card','image/webp',25,1200,675,?,?,?,'2026-12-01')")
    .bind(overlayId, guildId, transparentWebp, token, actor).run();
});
afterAll(async () => { await runtime?.dispose(); });

function fixture() {
  const result = { contentType: vi.fn(() => 'image/webp'), image: vi.fn(() => new Blob([opaqueWebp]).stream()) };
  const transformer = { transform: vi.fn().mockReturnThis(), draw: vi.fn().mockReturnThis(),
    output: vi.fn(async () => result) };
  const IMAGES = { input: vi.fn(() => transformer) } as unknown as ImagesBinding;
  const fetcher = vi.fn<FetchLike>(async () => new Response(jpgFixture, { headers: { 'Content-Type': 'image/jpeg' } }));
  return { env: { DB: db, IMAGES }, fetcher, result, transformer };
}

describe('Creator Hub automatic artwork', () => {
  it('applies a guild-owned alpha layer, stores a real lossless format header, and reuses results', async () => {
    expect(inspectUploadedImageData(transparentWebp)).toMatchObject({ ok: true, image: { width: 1200, height: 675 } });
    const { env, fetcher, transformer, result } = fixture();
    const initial = await applyCreatorPostArtwork(env, guildId, app, section(video), fetcher, actor, undefined, now);
    expect(initial.status).toBe('ready');
    expect(initial.section.cards[0]).toEqual(card(video));
    expect(initial.section.renderedPostArtwork).toEqual({
      overlayUrl, sourceUrl: thumbnail(video), postUrl: videoUrl(video),
      imageUrl: expect.stringMatching(/^https:\/\/intendant.example.com\/api\/media\/public\/creatormedia_2026-12_[\da-f]{64}\/[\da-f]{32}$/),
    });
    expect(transformer.transform).toHaveBeenCalledWith({ width: 1200, height: 675, fit: 'cover', gravity: 'center' });
    expect(transformer.output).toHaveBeenCalledWith({ format: 'image/webp', quality: 100, anim: false });
    expect(result.image).toHaveBeenCalledWith({ encoding: 'base64' });
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(thumbnail(video), expect.objectContaining({ redirect: 'manual' }));
    const again = await applyCreatorPostArtwork(env, guildId, app, section(video), fetcher, actor, initial.section, now);
    expect(again.section.renderedPostArtwork).toEqual(initial.section.renderedPostArtwork);
    const cached = await applyCreatorPostArtwork(env, guildId, app, section(video), fetcher, actor, undefined, now);
    expect(cached.section.renderedPostArtwork).toEqual(initial.section.renderedPostArtwork);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const next = await applyCreatorPostArtwork(env, guildId, app, section(secondVideo), fetcher, actor, initial.section, now);
    expect(next.section.renderedPostArtwork).toMatchObject({ postUrl: videoUrl(secondVideo), sourceUrl: thumbnail(secondVideo), overlayUrl });
    expect(next.section.renderedPostArtwork?.imageUrl).not.toEqual(initial.section.renderedPostArtwork?.imageUrl);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('does not fetch cross-guild overlays, arbitrary links, or an override already designed by the operator', async () => {
    const { env, fetcher } = fixture();
    const x = section(video);
    expect(creatorOverlayRef(overlayUrl, app)).toEqual({ id: overlayId, token });
    expect(creatorOverlayRef(overlayUrl + '?token=test', app)).toBeNull();
    expect(creatorOverlayRef(overlayUrl.replace(app, 'https://example.org'), app)).toBeNull();
    expect(await applyCreatorPostArtwork(env, secondGuild, app, x, fetcher, actor, undefined, now)).toMatchObject({ status: 'unavailable' });
    expect(creatorLeadForOverlay({ ...x, cards: [{ ...x.cards[0], imageUrl: thumbnail(secondVideo) }] })).toBeNull();
    expect(creatorLeadForOverlay({ ...x, previewBannerUrl: overlayUrl })).toBeNull();
    expect(creatorLeadForOverlay({ ...x, cardOverrides: [{ url: videoUrl(video), imageUrl: overlayUrl }] })).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('keeps the source and strips browser-supplied rendered output when Images is unavailable', async () => {
    const x = section(video);
    const { fetcher } = fixture();
    const saved = await applyCreatorPostArtwork({ DB: db }, guildId, app, {
      ...x, renderedPostArtwork: { ...creatorLeadForOverlay(x)!, imageUrl: overlayUrl },
    }, fetcher, actor, undefined, now);
    expect(saved).toMatchObject({ status: 'unavailable', section: x });
    expect(saved.section.renderedPostArtwork).toBeUndefined();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
