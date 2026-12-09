import createEncoder, { type WebPModule } from '@jsquash/webp/codec/enc/webp_enc.js';
import wasmUrl from '@jsquash/webp/codec/enc/webp_enc.wasm?url';
import { renderAnnouncementArtworkWithEncoder } from '../../worker/lib/announcement-artwork-core';
import { encodeAnnouncementWebpWithModule } from '../../worker/lib/announcement-webp-core';
import { bannerUploadMax, decodeBannerPng, limitedBytes, type BannerRaster } from '../../worker/lib/announcement-png-input';
import { resolveAnnouncementArtworkText } from '../../shared/announcement-artwork';
import { bannerInitials } from '../../shared/announcement-profile';
import { configureAnnouncementFontSource } from '../../worker/lib/announcement-design-render-core';
import { loadBrowserBannerFont } from './banner-font-atlases';
import type { ExactBannerRequest, ExactBannerResult } from './banner-exact-render';

configureAnnouncementFontSource(loadBrowserBannerFont);

let encoder: Promise<WebPModule> | undefined;
async function encode(rows: Uint8Array, width: number, height: number, rgba?: boolean) {
  const module = await (encoder ??= createEncoder({
    noInitialRun: true,
    locateFile: () => wasmUrl,
  }).catch((error: unknown) => {
    encoder = undefined;
    throw error;
  }));
  return encodeAnnouncementWebpWithModule(module, rows, width, height, rgba);
}
async function decode(url: string, cdn = false) {
  try {
    const reply = await fetch(url, {
      credentials: cdn ? 'omit' : 'same-origin',
      redirect: 'error',
      signal: AbortSignal.timeout(4000),
    });
    if (!reply.ok) { await reply.body?.cancel(); return null; }
    const bytes = await limitedBytes(reply.body, bannerUploadMax);
    return bytes ? await decodeBannerPng(bytes, cdn ? 512 : undefined) : null;
  } catch { return null; }
}

async function render(request: ExactBannerRequest): Promise<ExactBannerResult> {
  const { guildId, kind, design, avatarUrl, localAssets, variables } = request;
  const assetIds = [...new Set([design.backgroundImage?.assetId, ...(design.layers ?? []).filter(layer => layer.kind === 'image').map(layer => layer.assetId)]
    .filter((id): id is string => Boolean(id)))];
  const images: Record<string, BannerRaster> = Object.create(null);
  const usesAvatar = design.layers ? design.layers.some(layer => layer.kind === 'avatar') :
    Boolean(design.avatar && design.layout !== 'text-only' && design.badge !== 'hidden');
  const safeAvatar = usesAvatar && avatarUrl && /^https:\/\/cdn\.discordapp\.com\/(?:avatars\/\d{17,20}\/(?:a_)?[a-f0-9]{32}\.png\?size=(?:128|256|512)|embed\/avatars\/[0-5]\.png)$/i.test(avatarUrl) ? avatarUrl : undefined;
  const [avatar] = await Promise.all([
    safeAvatar ? decode(safeAvatar, true) : null,
    Promise.all(assetIds.map(async id => {
      const local = localAssets[id];
      const src = typeof local === 'string' && local.startsWith('blob:' + self.location.origin + '/')
        ? local : '/api/guilds/' + encodeURIComponent(guildId) + '/media/' + encodeURIComponent(id) + '/content';
      const data = await decode(src);
      if (data) images[id] = data;
    })),
  ]);
  if (assetIds.some(id => !Object.hasOwn(images, id))) return { error: 'background' };
  const artwork = await renderAnnouncementArtworkWithEncoder(design, {
    ...resolveAnnouncementArtworkText(design, variables),
    variables,
    kind,
    avatar,
    background: design.backgroundImage ? images[design.backgroundImage.assetId] : null,
    imageLayers: images,
    initials: bannerInitials(variables.member ?? ''),
  }, encode);
  return {
    blob: new Blob([Uint8Array.from(artwork.bytes)], { type: artwork.contentType }),
    avatar: avatar ? safeAvatar?.includes('/embed/avatars/') ? 'default' : 'profile' : usesAvatar ? 'initials' : 'none',
  };
}

self.addEventListener('message', (event: MessageEvent<ExactBannerRequest>) => {
  void render(event.data).catch((): ExactBannerResult => ({ error: 'renderer' })).then(result => self.postMessage(result));
});
