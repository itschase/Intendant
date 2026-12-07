// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { EmbedPreview } from '../src/components/EmbedPreview';
import { validateAndRenderEmbedDraft } from '../shared/embed-validation';
import type { ComponentsV2Block } from '../shared/types';

afterEach(cleanup);

const target = 'https://example.com/watch?v=recent';
const image = 'https://example.com/new-content.webp';

function preview(componentsV2: ComponentsV2Block[]) {
  const validation = validateAndRenderEmbedDraft({
    messageMode: 'components_v2', draft: { content: '', embeds: [], attachments: [], linkButtons: [], componentsV2 },
    variables: {}, mediaAssets: [],
  });
  expect(validation.valid).toBe(true);
  return <EmbedPreview messageMode="components_v2" validation={validation} senderName="Intendant"
    senderAvatarUrl="https://example.com/avatar.webp" previewWidth="desktop" onPreviewWidthChange={() => {}} />;
}

it('pairs a named thumbnail with its title without generated alt text', () => {
  const blocks: ComponentsV2Block[] = [
    { id: 'hub-1-post-1', type: 'section', texts: ['## Recent uploads', '[A new video](<' + target + '>)'],
      accessory: { type: 'thumbnail', url: image } },
    { id: 'hub-cover', type: 'media_gallery', items: [{ id: 'cover', url: image }] },
  ];
  const view = render(preview(blocks));
  const titleLinks = screen.getAllByRole('link', { name: 'A new video' });
  expect(titleLinks).toHaveLength(2);
  for (const link of titleLinks) expect(link).toHaveAttribute('href', target);
  expect(titleLinks[1].querySelector('img')).toHaveAttribute('alt', '');
  expect(screen.getByRole('heading', { name: 'Recent uploads' })).toBeInTheDocument();
  expect(Array.from(view.container.querySelectorAll('img'), img => img.alt)).toEqual(['', '', '']);
});

it('does not turn authored accessibility text into a caption or show it on image failures', () => {
  const gallery = (url: string): ComponentsV2Block => ({
    id: 'owned-gallery', type: 'media_gallery', items: [{ id: 'media', url, description: 'Group portrait at the event' }],
  });
  const view = render(preview([gallery(image)]));
  const authored = screen.getByRole('img', { name: 'Group portrait at the event' });
  expect(screen.queryByText('Group portrait at the event')).not.toBeInTheDocument();
  fireEvent.error(authored);
  expect(screen.queryByRole('img', { name: 'Group portrait at the event' })).not.toBeInTheDocument();
  view.rerender(preview([gallery('https://example.com/replacement.webp')]));
  expect(screen.getByRole('img', { name: 'Group portrait at the event' })).toHaveAttribute('src', 'https://example.com/replacement.webp');
});

