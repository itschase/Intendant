import {
  activeAnnouncementDraft, announcementComposerIssue, announcementImageToken,
  validateAnnouncementMessage, type AnnouncementMessage,
} from './announcement-message';
import type { ComponentsV2Block } from './types';

export const sentWithoutAnnouncementArtworkCode = 'ANNOUNCEMENT_SENT_WITHOUT_ARTWORK';

const generatedImage = (url?: string) => url?.trim() === announcementImageToken;

function withoutGeneratedGalleries(blocks: ComponentsV2Block[]): ComponentsV2Block[] {
  const retained = blocks.flatMap((block): ComponentsV2Block[] => {
    if (block.type === 'media_gallery') {
      const items = block.items.filter(item => !generatedImage(item.url));
      return items.length ? [{ ...block, items }] : [];
    }
    if (block.type === 'container') {
      const children = withoutGeneratedGalleries(block.blocks);
      return children.length ? [{ ...block, blocks: children }] : [];
    }
    return [block];
  });
  // An image-only layout must not turn into an empty divider or container.
  return retained.some(block => block.type !== 'separator') ? retained : [];
}

/** Use the normal announcement validator on a copy that drops only generated images. */
export function validateAnnouncementWithoutArtwork(message: AnnouncementMessage, variables: Record<string, string>) {
  const active = activeAnnouncementDraft(message);
  const embeds = active.embeds.flatMap(embed => {
    if (!generatedImage(embed.imageUrl)) return [embed];
    const remaining = { ...embed, imageUrl: undefined };
    return [remaining.title, remaining.description, remaining.authorName, remaining.footerText, remaining.thumbnailUrl]
      .some(value => Boolean(value?.trim())) || remaining.fields.length ? [remaining] : [];
  });
  const fallback = validateAnnouncementMessage({
    ...message, draft: { ...active, embeds, componentsV2: withoutGeneratedGalleries(active.componentsV2) },
  }, variables, false);
  if (announcementComposerIssue(fallback, false)) return null;
  const payload = JSON.stringify(fallback.discordPayload);
  if (payload.includes(announcementImageToken) || payload.includes('attachment://')) return null;
  // Re-check the resolved payload: a placeholder-only embed or component can become blank after hydration.
  const classicEmbeds = Array.isArray(fallback.discordPayload.embeds) ? fallback.discordPayload.embeds : [];
  const meaningfulClassicEmbed = classicEmbeds.some((embed: Record<string, unknown>) =>
    ['title', 'description', 'fields', 'author', 'footer', 'thumbnail', 'image'].some(key => Boolean(embed[key])));
  const content = fallback.rendered.content;
  return content.trim() || meaningfulClassicEmbed || fallback.rendered.linkButtons.length ||
    fallback.rendered.componentsV2.length ? fallback : null;
}
