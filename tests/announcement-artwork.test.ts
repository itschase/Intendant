import { inflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { defaultAnnouncementArtwork, parseAnnouncementArtwork } from '../shared/announcement-artwork';
import { renderAnnouncementArtwork } from '../worker/lib/announcement-artwork';

it('creates a deterministic RGB PNG with visible artwork', async () => {
  const input = { title: 'Welcome, Léa! 👋', subtitle: 'You are member #56', initials: 'L' };
  const attachment = await renderAnnouncementArtwork({ ...defaultAnnouncementArtwork, format: 'png' }, input);
  const duplicate = await renderAnnouncementArtwork({ ...defaultAnnouncementArtwork, format: 'png' }, input);
  expect(attachment).toMatchObject({ filename: 'welcome-card.png', contentType: 'image/png' });
  expect(duplicate.bytes).toEqual(attachment.bytes);
  const png = Buffer.from(attachment.bytes);
  expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(png.toString('ascii', 12, 16)).toBe('IHDR');
  expect(png.readUInt32BE(16)).toBe(720);
  expect(png.readUInt32BE(20)).toBe(320);
  expect(png.toString('ascii', 37, 41)).toBe('IDAT');
  const rgb = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
  const stride = 720 * 3 + 1;
  expect(rgb.length).toBe(stride * 320);
  expect([...rgb.subarray(0, 4)]).toEqual([0, 0x20, 0x23, 0x2b]);
  expect([...rgb.subarray(319 * stride + 1, 319 * stride + 4)]).toEqual([0x3f, 0x56, 0x78]);
  expect(rgb.includes(Buffer.from([0xf6, 0xf7, 0xfb]))).toBe(true);
  expect(png.length).toBeLessThan(25_000);
});

it('defaults to deterministic lossless WebP and falls back before delivery on encoder error', async () => {
  const settings = { ...defaultAnnouncementArtwork, width: 320, height: 180, format: undefined };
  const input = { title: 'Welcome!', subtitle: 'Our Discord', initials: 'AL' };
  const card = await renderAnnouncementArtwork(settings, input);
  expect(card).toMatchObject({ filename: 'welcome-card.webp', contentType: 'image/webp' });
  const bytes = Buffer.from(card.bytes);
  expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
  expect(bytes.toString('ascii', 8, 16)).toBe('WEBPVP8L');
  expect((await renderAnnouncementArtwork(settings, input)).bytes).toEqual(card.bytes);
  const fallback = await renderAnnouncementArtwork(settings, input, async () => { throw new Error('encoder unavailable'); });
  expect(fallback).toMatchObject({ filename: 'welcome-card.png', contentType: 'image/png' });
  expect([...fallback.bytes.subarray(0, 4)]).toEqual([137, 80, 78, 71]);
});

it('validates allocation bounds and renders long Unicode input across all layouts', async () => {
  const invalid = { ...defaultAnnouncementArtwork, width: 1200, height: 600 };
  expect(parseAnnouncementArtwork(invalid)).toBeNull();
  expect(parseAnnouncementArtwork({ ...defaultAnnouncementArtwork, accent: 'url(javascript:...)' })).toBeNull();
  await expect(renderAnnouncementArtwork(invalid, { title: 'Welcome' })).rejects.toThrow('Invalid announcement artwork');
  const files = await Promise.all((['centered', 'left', 'right', 'text-only'] as const).map(layout => renderAnnouncementArtwork(
    { ...defaultAnnouncementArtwork, width: 320, height: 180, layout },
    { title: '漢字🙂'.repeat(500), subtitle: 'Member joined'.repeat(500) },
  )));
  expect(new Set(files.map(file => Buffer.from(file.bytes).toString('base64'))).size).toBe(4);
});
