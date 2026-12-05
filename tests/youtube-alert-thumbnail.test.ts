import { describe, expect, it } from 'vitest';
import { buildSocialAlertDraft, readSocialAlertMessage, socialMessagePreset, withYouTubeAlertThumbnail } from '../shared/social-alert-message';
import { validateAndRenderEmbedDraft } from '../shared/embed-validation';
import { prepareSocialAlertMessage } from '../worker/lib/social-message-store';

const url = 'https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg';

describe('YouTube alert thumbnails', () => {
  it('includes a cover above the button on existing alert card snapshots', () => {
    const draft = buildSocialAlertDraft(socialMessagePreset('youtube'));
    const withCover = withYouTubeAlertThumbnail(draft, url);
    const validation = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft: withCover, variables: { 'author.name': 'Tester', 'event.title': 'Sample', 'event.url': 'https://www.youtube.com/watch?v=jNQXAC9IVRw' } });
    expect(validation.valid).toBe(true);
    const card = (validation.discordPayload.components as Array<{ components: Array<{ type: number }> }>)[0];
    expect(card.components.map((block) => block.type)).toEqual([10, 12, 1]);
  });

  it('respects text-only rules and ignores missing or unintended artwork', () => {
    const preset = socialMessagePreset('youtube');
    const disabled = buildSocialAlertDraft({ ...preset, showThumbnail: false });
    const enabled = buildSocialAlertDraft(preset);
    expect(withYouTubeAlertThumbnail(disabled, url)).toBe(disabled);
    expect(withYouTubeAlertThumbnail(enabled, '')).toBe(enabled);
    expect(withYouTubeAlertThumbnail(enabled, 'https://example.com/cover.jpg')).toBe(enabled);
    const compact = buildSocialAlertDraft(socialMessagePreset('youtube', 'compact'));
    expect(withYouTubeAlertThumbnail(compact, url)).toBe(compact);
    const compactWithPhoto = buildSocialAlertDraft({ ...preset, layout: 'compact', showThumbnail: true });
    expect(withYouTubeAlertThumbnail(compactWithPhoto, url).componentsV2.map((block) => block.type))
      .toEqual(['text_display', 'media_gallery', 'action_row']);
  });
});

describe('Optional alert headings', () => {
  it.each(['card', 'compact'] as const)('renders the body as written with a blank %s heading', (layout) => {
    const message = readSocialAlertMessage({ ...socialMessagePreset('youtube', layout), title: '  ', body: '## My own heading' });
    expect(message?.title).toBe('');
    if (!message) throw new Error('Expected a valid headingless alert');
    const draft = buildSocialAlertDraft(message);
    const first = draft.componentsV2[0];
    const text = first?.type === 'container' ? first.blocks[0] : first;
    expect(text).toMatchObject({ type: 'text_display', content: '## My own heading' });
  });

  it('keeps opening-only and thumbnail-only alerts valid, but rejects a truly blank draft', () => {
    const blank = { ...socialMessagePreset('youtube'), title: '', body: '', linkLabel: '', showThumbnail: false };
    const openingOnly = prepareSocialAlertMessage({ ...blank, introText: 'New upload' }, 'youtube');
    expect(openingOnly.error).toBeNull();
    expect(openingOnly.draft.componentsV2).toMatchObject([{ id: 'social-intro', type: 'text_display' }]);
    const thumbnailOnly = { ...blank, showThumbnail: true };
    const preview = prepareSocialAlertMessage(thumbnailOnly, 'youtube');
    expect(preview.error).toBeNull();
    expect(withYouTubeAlertThumbnail(preview.draft, url).componentsV2).toMatchObject([
      { type: 'container', blocks: [{ type: 'media_gallery' }] },
    ]);
    expect(prepareSocialAlertMessage(blank, 'youtube').error).toBeTruthy();
  });
});
