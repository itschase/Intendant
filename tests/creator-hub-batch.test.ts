import { describe, expect, it } from 'vitest';
import { MAX_CREATOR_OVERRIDES, type CreatorSection } from '../shared/creator-hub';
import { planCreatorEditorialChange } from '../src/lib/creator-hub-batch';

const card = { title: 'Card', description: '', url: 'https://example.com/card', buttonLabel: 'Open' };
const oldPin = { ...card, title: 'Earlier', url: 'https://example.com/earlier' };
const section: CreatorSection = {
  platform: 'YouTube', mode: 'automatic', handle: '@example', profileUrl: 'https://www.youtube.com/@example',
  accent: '#000000', subtitle: '', cards: [card], pinnedCards: [oldPin],
  cardOverrides: [{ url: card.url, hidden: true, title: 'Custom title' }, { url: oldPin.url, description: 'Custom caption' }],
};

describe('Creator Hub batch preview', () => {
  it('shows selected cards without resetting customization or touching other posts', () => {
    const plan = planCreatorEditorialChange(section, new Set([card.url, 'https://example.com/stale']), 'show');
    expect(plan?.after?.map(entry => entry.title)).toEqual(['Earlier', 'Custom title']);
    expect(plan?.changed).toBe(1);
    expect(plan?.next?.pinnedCards).toEqual([oldPin]);
    expect(section.cardOverrides?.[0].hidden).toBe(true);
  });

  it('unpins an older card without clearing its past settings', () => {
    const plan = planCreatorEditorialChange(section, new Set([oldPin.url]), 'unpin');
    expect(plan?.after).toEqual([]);
    expect(plan?.next?.cardOverrides).toEqual(section.cardOverrides);
    expect(plan?.next?.pinnedCards).toEqual([]);
  });

  it('never silently evicts past settings or acts on a different profile', () => {
    const full = { ...section, cardOverrides: Array.from({ length: MAX_CREATOR_OVERRIDES }, (_, i) => ({ url: 'https://example.com/past/' + i, hidden: true })) };
    expect(planCreatorEditorialChange(full, new Set([card.url]), 'hide')).toMatchObject({ error: expect.stringContaining('Not enough room') });
    expect(planCreatorEditorialChange(section, new Set(['https://example.com/other']), 'reset')).toBeNull();
  });
});
