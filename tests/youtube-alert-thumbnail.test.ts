import { describe, expect, it } from 'vitest';
import { buildSocialAlertDraft, socialMessagePreset, withYouTubeAlertThumbnail } from '../shared/social-alert-message';
import { validateAndRenderEmbedDraft } from '../shared/embed-validation';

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
