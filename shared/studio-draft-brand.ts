import type { BrandKitStyle } from './brand-kits';
import type { ClassicEmbedSpec, ComponentsV2Block, EmbedMessageDraft, EmbedMessageMode } from './types';

const imageAsset = (style: BrandKitStyle) => style.assets.avatar ?? style.assets.logo;

export function applyBrandToStudioDraft(draft: EmbedMessageDraft, mode: EmbedMessageMode, style: BrandKitStyle): EmbedMessageDraft {
  let label = style.cta;
  const takeLabel = (value: string) => {
    const next = label || value;
    label = '';
    return next;
  };
  if (mode === 'classic') {
    const embeds = draft.embeds.map((embed, index): ClassicEmbedSpec => {
      const accent = { ...embed, colorHex: style.colors.accent };
      if (index !== 0) return accent;
      return { ...accent,
        thumbnailUrl: imageAsset(style) ?? embed.thumbnailUrl,
        authorIconUrl: embed.authorName ? style.assets.logo ?? embed.authorIconUrl : embed.authorIconUrl,
        imageUrl: style.assets.cover ?? embed.imageUrl,
      };
    });
    return { ...draft, embeds, linkButtons: draft.linkButtons.map(button => ({ ...button, label: takeLabel(button.label) })) };
  }
  let coverUsed = false, avatarUsed = false;
  const applyBlock = (block: ComponentsV2Block): ComponentsV2Block => {
    if (block.type === 'container') return { ...block, accentColorHex: style.colors.accent, blocks: block.blocks.map(applyBlock) };
    if (block.type === 'action_row') return { ...block, buttons: block.buttons.map(button => ({ ...button, label: takeLabel(button.label) })) };
    if (block.type === 'section' && block.accessory?.type === 'link_button')
      return { ...block, accessory: { ...block.accessory, label: takeLabel(block.accessory.label) } };
    const avatar = imageAsset(style);
    if (block.type === 'section' && block.accessory?.type === 'thumbnail' && avatar && !avatarUsed) {
      avatarUsed = true;
      return { ...block, accessory: { ...block.accessory, url: avatar } };
    }
    const cover = style.assets.cover;
    if (block.type === 'media_gallery' && block.items.length && cover && !coverUsed) {
      coverUsed = true;
      return { ...block, items: block.items.map((item, index) => index === 0 ? { ...item, url: cover } : item) };
    }
    return block;
  };
  return { ...draft, componentsV2: draft.componentsV2.map(applyBlock) };
}

export function hasBrandableStudioDraft(draft: EmbedMessageDraft, mode: EmbedMessageMode): boolean {
  return mode === 'classic' ? draft.embeds.length > 0 || draft.linkButtons.length > 0 :
    draft.componentsV2.some(block => block.type === 'container' || block.type === 'media_gallery' || block.type === 'action_row'
      || (block.type === 'section' && !!block.accessory));
}
