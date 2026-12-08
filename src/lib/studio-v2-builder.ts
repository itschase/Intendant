import type { ComponentsV2Block } from '../../shared/types';

export const blockLabels = {
  text_display: 'Text',
  section: 'Text with accessory',
  container: 'Card',
  media_gallery: 'Gallery',
  separator: 'Divider',
  action_row: 'Link buttons',
} satisfies Record<ComponentsV2Block['type'], string>;

export function moveStudioItem<T>(items: T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return items;
  const next = [...items];
  [next[target], next[index]] = [next[index], next[target]];
  return next;
}

export function newStudioId() {
  return crypto.randomUUID();
}

export function makeStudioBlock(type: ComponentsV2Block['type']): ComponentsV2Block {
  const id = newStudioId();
  switch (type) {
    case 'text_display': return { id, type, content: '' };
    case 'separator': return { id, type, divider: true, spacing: 1 };
    case 'section': return { id, type, texts: [''], accessory: { type: 'link_button', label: 'Learn more', url: '' } };
    case 'media_gallery': return { id, type, items: [{ id: newStudioId(), url: '' }] };
    case 'action_row': return { id, type, buttons: [{ id: newStudioId(), label: 'Learn more', url: '' }] };
    case 'container': return { id, type, accentColorHex: '#52525b', blocks: [makeStudioBlock('text_display')] };
  }
}

export function copyStudioBlock(block: ComponentsV2Block): ComponentsV2Block {
  const id = newStudioId();
  switch (block.type) {
    case 'container': return { ...block, id, blocks: block.blocks.map(copyStudioBlock) };
    case 'media_gallery': return { ...block, id, items: block.items.map(item => ({ ...item, id: newStudioId() })) };
    case 'action_row': return { ...block, id, buttons: block.buttons.map(button => ({ ...button, id: newStudioId() })) };
    case 'section': return { ...block, id, texts: [...block.texts], accessory: block.accessory && { ...block.accessory } };
    default: return { ...block, id };
  }
}

export const studioLayouts = {
  notice: 'Announcement card',
  showcase: 'Media showcase',
  guide: 'Resource guide',
} as const;

export function makeStudioLayout(layout: keyof typeof studioLayouts): ComponentsV2Block[] {
  const text = (content: string): ComponentsV2Block => ({ id: newStudioId(), type: 'text_display', content });
  const blocks = layout === 'notice' ? [text('## Announcement\nWrite your update here.'), makeStudioBlock('separator'), text('-# Add a date or next step.')]
    : layout === 'showcase' ? [text('## Featured this week'), makeStudioBlock('media_gallery'), text('Tell members what they’re looking at.')]
    : [text('## Start here\nPoint members to useful resources.'), makeStudioBlock('action_row')];
  return [{ id: newStudioId(), type: 'container', accentColorHex: '#52525b', blocks }];
}
