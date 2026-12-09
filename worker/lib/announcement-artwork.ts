import './announcement-design-render';
import { renderAnnouncementArtworkWithEncoder, type AnnouncementArtworkInput } from './announcement-artwork-core';
import { encodeAnnouncementWebp } from './announcement-webp';

export function renderAnnouncementArtwork(settings: unknown, input: AnnouncementArtworkInput, encodeWebp = encodeAnnouncementWebp) {
  return renderAnnouncementArtworkWithEncoder(settings, input, encodeWebp);
}
