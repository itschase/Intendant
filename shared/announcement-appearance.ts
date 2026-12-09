import { parseAnnouncementArtwork, type AnnouncementArtworkSettings } from './announcement-artwork';

export type AnnouncementAppearanceResult =
  | { design: AnnouncementArtworkSettings }
  | { error: string };

/** Use the source's canvas and visual layers, but require a clear one-to-one match for copy. */
export function reuseAnnouncementAppearance(
  source: AnnouncementArtworkSettings,
  target: AnnouncementArtworkSettings,
): AnnouncementAppearanceResult {
  const design = parseAnnouncementArtwork(source);
  if (!design) return { error: 'Fix this banner before applying its appearance.' };

  if (Boolean(design.layers) !== Boolean(target.layers)) {
    return { error: 'Both banners must use the same preset or custom layout mode.' };
  }
  const targetText = target.layers?.filter(layer => layer.kind === 'text') ?? [];
  if ((design.layers?.filter(layer => layer.kind === 'text').length ?? 0) !== targetText.length) {
    return { error: 'Custom banners must have the same number of text layers.' };
  }

  let textIndex = 0;
  const result = parseAnnouncementArtwork({
    ...design,
    title: target.title,
    subtitle: target.subtitle,
    layers: design.layers?.map(layer => ({
      ...layer, text: layer.kind === 'text' ? targetText[textIndex++].text : undefined,
    })),
    placement: target.placement,
    sendWithoutArtworkOnFailure: target.sendWithoutArtworkOnFailure,
  });
  return result ? { design: result } : { error: 'The appearance and existing wording cannot be combined.' };
}
