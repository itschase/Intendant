import { creatorEditorialCards, MAX_CREATOR_OVERRIDES, visibleCreatorCards, type CreatorSection } from '../../shared/creator-hub';

export type EditorialChange = 'hide' | 'show' | 'unpin' | 'reset';
export const editorialChanges: ReadonlyArray<{ action: EditorialChange; label: string }> = [
  { action: 'hide', label: 'Hide selected' },
  { action: 'show', label: 'Show selected' },
  { action: 'unpin', label: 'Unpin selected' },
  { action: 'reset', label: 'Reset selected display settings' },
];

export function planCreatorEditorialChange(section: CreatorSection, selection: ReadonlySet<string>, action: EditorialChange) {
  if (section.mode !== 'automatic') return null;
  const selectionFromThisProfile = new Set(creatorEditorialCards(section).map(card => card.url).filter(url => selection.has(url)));
  if (!selectionFromThisProfile.size) return null;
  const prior = section.cardOverrides ?? [];
  const nextOverrides = new Map(prior.map(entry => [entry.url, entry]));
  const priorPins = section.pinnedCards ?? [];
  let pins = priorPins;
  let changed = 0;
  if (action === 'unpin') {
    pins = priorPins.filter(pin => !selectionFromThisProfile.has(pin.url));
    changed = priorPins.length - pins.length;
  } else {
    for (const url of selectionFromThisProfile) {
      const entry = nextOverrides.get(url);
      if (action === 'hide' && !entry?.hidden) {
        nextOverrides.set(url, { ...entry, url, hidden: true });
        changed++;
      } else if (action === 'show' && entry?.hidden) {
        const { title, description, imageUrl } = entry;
        if (title || description || imageUrl) nextOverrides.set(url, { url, title, description, imageUrl });
        else nextOverrides.delete(url);
        changed++;
      } else if (action === 'reset' && entry) {
        nextOverrides.delete(url);
        changed++;
      }
    }
  }
  if (!changed) return null;
  if (nextOverrides.size > MAX_CREATOR_OVERRIDES) return { error: 'Not enough room for these display settings. Clear past settings or select fewer posts.' };
  const next = { ...section, pinnedCards: pins, cardOverrides: [...nextOverrides.values()] };
  return { next, changed, before: visibleCreatorCards(section), after: visibleCreatorCards(next) };
}
