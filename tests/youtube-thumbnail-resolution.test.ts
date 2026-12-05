import { describe, expect, it, vi } from 'vitest';
import { findSavedYouTubeMaxres, resolveYouTubeThumbnail } from '../worker/lib/youtube-thumbnail';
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
  it('keeps a saved full-resolution cover during a refresh without adopting other media', () => {
    const card = (url: string) => [{ type: 17, components: [{ type: 12, items: [{ media: { url } }] }] }];
    expect(findSavedYouTubeMaxres(card(max), id)).toBe(max);
    expect(findSavedYouTubeMaxres(card(initial), id)).toBeUndefined();
    expect(findSavedYouTubeMaxres(card(max.replace(id, 'jNQXAC9IVRw')), id)).toBeUndefined();
    expect(findSavedYouTubeMaxres(card(max.replace('i.ytimg.com', 'example.com')), id)).toBeUndefined();
  });
});
