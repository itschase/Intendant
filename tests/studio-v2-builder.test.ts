import { describe, expect, it } from 'vitest';
import { validateAndRenderEmbedDraft } from '../shared/embed-validation';
import type { ComponentsV2Block } from '../shared/types';
import { copyStudioBlock, makeStudioLayout } from '../src/lib/studio-v2-builder';

const validate = (componentsV2: ComponentsV2Block[]) => validateAndRenderEmbedDraft({
  messageMode: 'components_v2', draft: { content: '', embeds: [], attachments: [], linkButtons: [], componentsV2 },
});

describe('Studio V2 builders and shared preflight', () => {
  it('generates independent nested IDs for duplicated cards', () => {
    const original = makeStudioLayout('guide')[0];
    const copy = copyStudioBlock(original);
    expect(original.type).toBe('container');
    expect(copy.type).toBe('container');
    if (original.type !== 'container' || copy.type !== 'container') throw new Error('Expected cards');
    expect(copy.id).not.toBe(original.id);
    expect(copy.blocks.map(block => block.id)).not.toEqual(original.blocks.map(block => block.id));
    expect(copy.blocks[1]).toMatchObject({ type: 'action_row', buttons: [{ label: 'Learn more', url: '' }] });
    expect(copy.blocks[1]).not.toMatchObject(original.blocks[1]);
  });

  it('points to nested failures and does not quietly omit blank media or button items', () => {
    const result = validate([{ type: 'container', id: 'card', blocks: [
      { type: 'media_gallery', id: 'gallery', items: [{ id: 'image1', url: 'https://example.com/cover.webp' }, { id: 'image2', url: '' }] },
      { type: 'section', id: 'section', texts: ['Valid paragraph', ''] },
      { type: 'action_row', id: 'action', buttons: [{ id: 'button', label: 'More', url: '' }] },
    ] }]);
    expect(result.valid).toBe(false);
    expect(result.errors.map(issue => issue.path)).toEqual([
      'componentsV2[0].blocks[0].items',
      'componentsV2[0].blocks[1].texts[1]',
      'componentsV2[0].blocks[1].accessory',
      'componentsV2[0].blocks[2].buttons',
    ]);
  });
});
