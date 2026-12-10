import type { SiteBlock } from './site-pages';

export function cloneSiteBlock(block: SiteBlock): SiteBlock {
  return JSON.parse(JSON.stringify(block, (key, value) => key === 'id' ? `copy_${crypto.randomUUID().replace(/-/g, '')}` : value)) as SiteBlock;
}

function childrenOf(block: SiteBlock): SiteBlock[] | undefined {
  return block.type === 'card' || block.type === 'container' ? block.children : undefined;
}

// Nest beneath the previous container/card using the same structure as drag
// operations. No HTML or renderer-specific state enters the document.
export function indentSiteBlock(blocks: SiteBlock[], id: string): SiteBlock[] {
  const index = blocks.findIndex(block => block.id === id);
  if (index > 0) {
    const parent = blocks[index - 1];
    if (parent.type !== 'card' && parent.type !== 'container') return blocks;
    return blocks.flatMap((block, i) => i === index ? [] : i === index - 1 ? [{ ...parent, children: [...(parent.children ?? []), blocks[index]] }] : [block]);
  }
  return blocks.map(block => {
    const children = childrenOf(block);
    return children ? { ...block, children: indentSiteBlock(children, id) } as SiteBlock : block;
  });
}

export function outdentSiteBlock(blocks: SiteBlock[], id: string): SiteBlock[] {
  return blocks.flatMap(block => {
    const children = childrenOf(block);
    if (!children) return [block];
    const index = children.findIndex(child => child.id === id);
    if (index >= 0) return [{ ...block, children: children.filter(child => child.id !== id) } as SiteBlock, children[index]];
    return [{ ...block, children: outdentSiteBlock(children, id) } as SiteBlock];
  });
}
