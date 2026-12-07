import { expect, it } from 'vitest';
import type { BrandKitStyle } from '../shared/brand-kits';
import { applyBrandToStudioDraft, hasBrandableStudioDraft } from '../shared/studio-draft-brand';
import type { EmbedMessageDraft } from '../shared/types';

const brand: BrandKitStyle = { colors: { accent: '#123456', foreground: '#f7f7f7', background: '#181818' },
  assets: { logo: 'https://example.org/logo.webp', avatar: 'https://example.org/avatar.webp', cover: 'https://example.org/cover.webp' },
  cta: 'Watch', layout: 'stacked' };
const blank: EmbedMessageDraft = { content: '', embeds: [], componentsV2: [], linkButtons: [], attachments: [] };

it('copies supported styling into Classic without altering a previously sent payload', () => {
  const sent: EmbedMessageDraft = { ...blank, content: 'Intro', embeds: [
    { id: 'one', authorName: 'Creator', title: 'Title', fields: [], colorHex: '#000000' },
    { id: 'two', title: 'Other', fields: [] },
  ], linkButtons: [{ id: 'a', url: 'https://example.org', label: 'First' }, { id: 'b', url: 'https://example.org/2', label: 'Second' }] };
  expect(hasBrandableStudioDraft(sent, 'classic')).toBe(true);
  const styled = applyBrandToStudioDraft(sent, 'classic', brand);
  expect(styled).toMatchObject({ content: 'Intro',
    embeds: [{ title: 'Title', thumbnailUrl: brand.assets.avatar, imageUrl: brand.assets.cover, authorIconUrl: brand.assets.logo, colorHex: '#123456' },
      { title: 'Other', colorHex: '#123456' }],
    linkButtons: [{ url: 'https://example.org', label: 'Watch' }, { url: 'https://example.org/2', label: 'Second' }],
  });
  expect(sent.embeds[0]).toMatchObject({ colorHex: '#000000' });
  expect(sent.linkButtons[0].label).toBe('First');
  expect(hasBrandableStudioDraft(blank, 'classic')).toBe(false);
});

it('applies V2 styling only to supported existing blocks and does not create fake content', () => {
  const source: EmbedMessageDraft = { ...blank, componentsV2: [
    { type: 'container', id: 'shell', accentColorHex: '#000000', blocks: [
      { type: 'section', id: 'head', texts: ['Profile'], accessory: { type: 'thumbnail', url: 'https://example.org/old.webp' } },
      { type: 'media_gallery', id: 'gallery', items: [{ id: 'one', url: 'https://example.org/old.webp' }, { id: 'two', url: 'https://example.org/other.webp' }] },
      { type: 'action_row', id: 'row', buttons: [{ id: 'visit', url: 'https://example.org', label: 'Open' }] },
    ] },
  ] };
  const styled = applyBrandToStudioDraft(source, 'components_v2', brand);
  expect(styled.componentsV2).toMatchObject([{ accentColorHex: '#123456', blocks: [
    { texts: ['Profile'], accessory: { url: brand.assets.avatar } },
    { items: [{ url: brand.assets.cover }, { url: 'https://example.org/other.webp' }] },
    { buttons: [{ url: 'https://example.org', label: 'Watch' }] },
  ] }]);
  expect(source.componentsV2[0]).toMatchObject({ accentColorHex: '#000000' });
  expect(applyBrandToStudioDraft(blank, 'components_v2', brand)).toEqual(blank);
});
