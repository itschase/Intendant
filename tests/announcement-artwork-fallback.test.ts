import { describe, expect, it } from 'vitest';
import { defaultAnnouncementArtwork, parseAnnouncementArtwork } from '../shared/announcement-artwork';
import { validateAnnouncementWithoutArtwork } from '../shared/announcement-artwork-fallback';
import { announcementImageToken, defaultAnnouncementMessage } from '../shared/announcement-message';

describe('announcement banner fallback content', () => {
  it('defaults off and preserves explicit opt-in through artwork normalization', () => {
    expect(parseAnnouncementArtwork(defaultAnnouncementArtwork)?.sendWithoutArtworkOnFailure).toBeUndefined();
    expect(parseAnnouncementArtwork({ ...defaultAnnouncementArtwork, sendWithoutArtworkOnFailure: true }))
      .toMatchObject({ sendWithoutArtworkOnFailure: true });
    expect(parseAnnouncementArtwork({ ...defaultAnnouncementArtwork, sendWithoutArtworkOnFailure: 'false' })).toBeNull();
  });

  it('removes generated-only embeds and leaves authored text and other media', () => {
    const message = { ...defaultAnnouncementMessage('join'), mode: 'classic' as const };
    message.draft.content = '';
    message.draft.embeds = [
      { id: 'generated', fields: [], imageUrl: announcementImageToken },
      { id: 'title', fields: [], title: 'Read first', imageUrl: announcementImageToken },
      { id: 'manual', fields: [], imageUrl: 'https://example.com/guidance.webp' },
    ];
    const result = validateAnnouncementWithoutArtwork(message, {});
    expect(result?.discordPayload.embeds).toEqual([{ title: 'Read first' }, { image: { url: 'https://example.com/guidance.webp' } }]);
    expect(JSON.stringify(result)).not.toContain(announcementImageToken);
    expect(JSON.stringify(result)).not.toContain('attachment://');
  });

  it('strips generated-only galleries even within nested containers and keeps real text', () => {
    const message = { ...defaultAnnouncementMessage('join'), mode: 'components_v2' as const };
    message.draft.componentsV2 = [{ id: 'container', type: 'container', blocks: [
      { id: 'gallery', type: 'media_gallery', items: [{ id: 'banner', url: announcementImageToken }] },
      { id: 'text', type: 'text_display', content: 'Welcome, {member.name}' },
    ] }];
    expect(validateAnnouncementWithoutArtwork(message, { 'member.name': 'Test User' })?.discordPayload.components)
      .toMatchObject([{ type: 17, components: [{ type: 10, content: 'Welcome, Test User' }] }]);
    message.draft.componentsV2 = [...message.draft.componentsV2, { id: 'line', type: 'separator', divider: true, spacing: 1 }];
    const container = message.draft.componentsV2[0];
    if (container.type === 'container') container.blocks.pop();
    expect(validateAnnouncementWithoutArtwork(message, {})).toBeNull();
  });
});
