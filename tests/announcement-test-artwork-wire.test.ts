import { expect, it } from 'vitest';
import { defaultAnnouncementArtwork } from '../shared/announcement-artwork';
import { isAnnouncementTestWebp, packAnnouncementTestArtwork, unpackAnnouncementTestArtwork } from '../shared/announcement-test-artwork';
import { renderAnnouncementArtwork } from '../worker/lib/announcement-artwork';

it('wraps generated lossless art without base64 expansion and rejects mismatched dimensions or container framing', async () => {
  const { bytes } = await renderAnnouncementArtwork(defaultAnnouncementArtwork, { title: 'Test' });
  const packed = packAnnouncementTestArtwork({ testSend: true }, new Blob([Uint8Array.from(bytes)], { type: 'image/webp' }))!;
  const uploaded = unpackAnnouncementTestArtwork(new Uint8Array(await packed.arrayBuffer()))!;
  expect(packed.size).toBe(bytes.length + 4 + 17);
  expect(new TextDecoder().decode(uploaded.metadata)).toBe('{"testSend":true}');
  expect(isAnnouncementTestWebp(uploaded.artwork, 720, 320)).toBe(true);
  expect(isAnnouncementTestWebp(uploaded.artwork, 1400, 400)).toBe(false);
  expect(isAnnouncementTestWebp(uploaded.artwork.subarray(0, -1), 720, 320)).toBe(false);
  expect(isAnnouncementTestWebp(Uint8Array.of(...uploaded.artwork.slice(0, 20)), 720, 320)).toBe(false);
});
