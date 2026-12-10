import { expect, it } from 'vitest';
import { cloneSiteBlock, indentSiteBlock, outdentSiteBlock } from '../shared/site-editor-operations';
import type { SiteBlock } from '../shared/site-pages';

it('duplicates nested branches with fresh identifiers while preserving linked section references', () => {
  const source: SiteBlock = { id: 'group', type: 'container', direction: 'stack', columnsDesktop: 1,
    children: [{ id: 'linked', type: 'shared_section', sharedSectionId: 'shared-footer' }] };
  const clone = cloneSiteBlock(source);
  expect(clone.id).not.toBe(source.id);
  if (clone.type !== 'container') throw new Error('Wrong clone type');
  expect(clone.children[0].id).not.toBe('linked');
  expect(clone.children[0]).toMatchObject({ sharedSectionId: 'shared-footer' });
  expect(source.children[0].id).toBe('linked');
});

it('moves a section into and out of a container without losing order or changing the original tree', () => {
  const original: SiteBlock[] = [{ id: 'group', type: 'container', direction: 'stack', columnsDesktop: 1, children: [] },
    { id: 'heading', type: 'heading', level: 2, text: 'A section' }];
  const nested = indentSiteBlock(original, 'heading');
  expect(nested).toHaveLength(1);
  expect(outdentSiteBlock(nested, 'heading')).toEqual(original);
  expect(original).toHaveLength(2);
});
