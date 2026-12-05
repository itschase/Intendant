import { describe, expect, it, vi } from 'vitest';
import { resolveYouTubeThumbnail } from '../worker/lib/youtube-thumbnail';
import { matchesAuthoredComponents, upgradeVideoGallery } from '../worker/lib/youtube-thumbnail-backfill';
const id = 'hLUJo_DYSQg';
const initial = 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg';
const max = 'https://i.ytimg.com/vi/' + id + '/maxresdefault.jpg';
describe('YouTube thumbnail delivery and backfill', () => {
  it('uses real max-resolution JPEGs and rejects YouTube missing-image placeholders', async () => {
    const ok = vi.fn().mockResolvedValue(new Response(null, { headers: { 'Content-Type': 'image/jpeg' } }));
    expect(await resolveYouTubeThumbnail(id, ok)).toBe(max);
    expect(ok).toHaveBeenCalledWith(max, expect.objectContaining({ method: 'HEAD', redirect: 'manual' }));
    const missing = vi.fn().mockResolvedValue(new Response(null, { status: 404, headers: { 'Content-Type': 'image/jpeg' } }));
    expect(await resolveYouTubeThumbnail(id, missing)).toBe('https://i.ytimg.com/vi/' + id + '/mqdefault.jpg');
    expect(await resolveYouTubeThumbnail('../bad', missing)).toBe('');
    expect(missing).toHaveBeenCalledTimes(1);
  });
  it('changes only the matching gallery and refuses divergent or ambiguous payloads', () => {
    const original = [{ type: 10, content: '<@&123>' }, { type: 17, accent_color: 123, components: [
      { type: 10, content: 'User-edited text' },
      { type: 12, items: [{ media: { url: initial }, description: 'Alt text' }] },
      { type: 1, components: [{ type: 2, label: 'Watch', url: 'https://www.youtube.com/watch?v=' + id }] },
    ] }];
    const upgraded = JSON.parse(JSON.stringify(original).replace(initial, max));
    expect(upgradeVideoGallery(original, id, max)).toEqual(upgraded);
    expect(upgradeVideoGallery(upgraded, id, max)).toBeUndefined();
    expect(upgradeVideoGallery([...original, ...original], id, max)).toBeUndefined();
    expect(matchesAuthoredComponents([{ id: 2, ...original[0] }, original[1]], original)).toBe(true);
    expect(matchesAuthoredComponents(upgraded, original)).toBe(false);
  });
});
