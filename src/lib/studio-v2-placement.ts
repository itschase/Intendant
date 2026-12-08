import type { ComponentsV2Block as Block } from '../../shared/types';

export type StudioDrop = { id: string; edge: 'before' | 'after' | 'inside' };

function findBlock(blocks: Block[], id: string): { block: Block; parent?: string; index: number } | undefined {
  const index = blocks.findIndex(block => block.id === id);
  if (index >= 0) return { block: blocks[index], index };
  for (const parent of blocks) if (parent.type === 'container') {
    const index = parent.blocks.findIndex(block => block.id === id);
    if (index >= 0) return { block: parent.blocks[index], parent: parent.id, index };
  }
}

/** All moves use stable draft IDs; wire order is derived from the same arrays. */
export function placeStudioBlock(blocks: Block[], sourceId: string, drop: StudioDrop): Block[] {
  const source = findBlock(blocks, sourceId);
  const target = findBlock(blocks, drop.id);
  if (!source || !target || sourceId === drop.id) return blocks;
  if (drop.edge === 'inside' && (target.block.type !== 'container' || target.parent)) return blocks;
  const parentId = drop.edge === 'inside' ? target.block.id : target.parent;
  if (source.block.type === 'container' && parentId) return blocks;
  const sourceCard = source.parent ? blocks.find(block => block.id === source.parent) : undefined;
  if (sourceCard?.type === 'container' && sourceCard.blocks.length <= 1 && source.parent !== parentId) return blocks;

  const rawIndex = drop.edge === 'inside' && target.block.type === 'container'
    ? target.block.blocks.length : target.index + Number(drop.edge === 'after');
  const index = rawIndex - Number(source.parent === parentId && source.index < rawIndex);
  if (source.parent === parentId && index === source.index) return blocks;

  const editList = (list: Block[], owner?: string) => {
    const remaining = owner === source.parent ? list.filter(block => block.id !== sourceId) : list;
    return owner === parentId ? [...remaining.slice(0, index), source.block, ...remaining.slice(index)] : remaining;
  };

  return editList(blocks).map(block => block.type === 'container' && (block.id === source.parent || block.id === parentId)
    ? { ...block, blocks: editList(block.blocks, block.id) } : block);
}
