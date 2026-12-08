import { describe, expect, it } from 'vitest';
import type { ComponentsV2Block as Block } from '../shared/types';
import { placeStudioBlock } from '../src/lib/studio-v2-placement';

const text = (id: string): Block => ({ id, type: 'text_display', content: id });
const card = (id: string, ...ids: string[]): Block => ({ id, type: 'container', blocks: ids.map(text) });
const surface = () => [text('top'), card('a', 'a1', 'a2'), card('b', 'b1'), text('end')];

describe('Components V2 canvas placement', () => {
  it('moves a root or nested block before and after siblings without replacing its identity', () => {
    const blocks = surface();
    const roots = placeStudioBlock(blocks, 'end', { id: 'a', edge: 'before' });
    expect(roots.map(block => block.id)).toEqual(['top', 'end', 'a', 'b']);
    expect(roots[1]).toBe(blocks[3]);
    expect(placeStudioBlock(blocks, 'a2', { id: 'a1', edge: 'before' })[1])
      .toMatchObject({ blocks: [{ id: 'a2' }, { id: 'a1' }] });
  });

  it('can move a block into a card, out to the main message, or between cards', () => {
    const blocks = surface();
    expect(placeStudioBlock(blocks, 'top', { id: 'a', edge: 'inside' })[0])
      .toMatchObject({ id: 'a', blocks: [{ id: 'a1' }, { id: 'a2' }, { id: 'top' }] });
    expect(placeStudioBlock(blocks, 'a2', { id: 'a', edge: 'after' }).map(block => block.id))
      .toEqual(['top', 'a', 'a2', 'b', 'end']);
    const across = placeStudioBlock(blocks, 'a2', { id: 'b1', edge: 'before' });
    expect(across[1]).toMatchObject({ blocks: [{ id: 'a1' }] });
    expect(across[2]).toMatchObject({ blocks: [{ id: 'a2' }, { id: 'b1' }] });
    expect(blocks).toEqual(surface());
  });

  it('rejects stale IDs, no-ops, nested cards and moves that leave a card empty', () => {
    const blocks = surface();
    expect(placeStudioBlock(blocks, 'stale', { id: 'a', edge: 'before' })).toBe(blocks);
    expect(placeStudioBlock(blocks, 'top', { id: 'a', edge: 'before' })).toBe(blocks);
    expect(placeStudioBlock(blocks, 'a', { id: 'b', edge: 'inside' })).toBe(blocks);
    expect(placeStudioBlock(blocks, 'a', { id: 'b1', edge: 'after' })).toBe(blocks);
    expect(placeStudioBlock(blocks, 'b1', { id: 'end', edge: 'after' })).toBe(blocks);
  });
});
