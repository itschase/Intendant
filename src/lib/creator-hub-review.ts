import { creatorEditorialCards, visibleCreatorCards, type CreatorCard, type CreatorHub } from '../../shared/creator-hub';
import { parseCreatorFeedSource } from '../../shared/creator-feed-sources';

interface ReviewedPost {
  card: CreatorCard;
  status: 'new' | 'changed' | 'unchanged';
  moved: boolean;
  pinned: boolean;
  duplicated: boolean;
}

const identity = (section: CreatorHub['sections'][number]) =>
  parseCreatorFeedSource(section.profileUrl)?.url ?? JSON.stringify([section.profileUrl, section.platform, section.handle]);

/** Compare the exact preview projection, not every cached or hidden provider card. */
export function reviewCreatorHub(hub: CreatorHub, saved: CreatorHub | null) {
  const current = hub.sections.map(section => visibleCreatorCards(section));
  const urlCounts = new Map<string, number>();
  for (const cards of current) for (const card of cards) urlCounts.set(card.url, (urlCounts.get(card.url) ?? 0) + 1);

  const prior = new Map<string, Array<{ name: string; cards: CreatorCard[] }>>();
  for (const section of saved?.sections ?? []) {
    const key = identity(section);
    const cards = prior.get(key) ?? [];
    cards.push({ name: section.platform + ' · ' + section.handle, cards: visibleCreatorCards(section) });
    prior.set(key, cards);
  }

  const accounts = hub.sections.map((section, index) => {
    const before = prior.get(identity(section))?.shift()?.cards ?? [];
    const shown = current[index];
    const edits = new Map(section.cardOverrides?.map(edit => [edit.url, edit]));
    const candidates = creatorEditorialCards(section);
    const hidden = section.mode === 'automatic' ? candidates.filter(card => edits.get(card.url)?.hidden).length : 0;
    const posts = shown.map((card, position): ReviewedPost => {
      let priorOccurrence = shown.slice(0, position).filter(earlier => earlier.url === card.url).length;
      const oldPosition = before.findIndex(old => old.url === card.url && priorOccurrence-- === 0);
      const old = before[oldPosition];
      return {
        card,
        status: !old ? 'new' : old.title !== card.title || old.description !== card.description ||
          old.imageUrl !== card.imageUrl || old.buttonLabel !== card.buttonLabel ? 'changed' : 'unchanged',
        moved: !!old && oldPosition !== position,
        pinned: section.pinnedCards?.some(pin => pin.url === card.url) ?? false,
        duplicated: (urlCounts.get(card.url) ?? 0) > 1,
      };
    });
    return {
      index, name: section.platform + ' · ' + section.handle, posts, hidden,
      notShown: candidates.length - shown.length - hidden,
      removed: before.filter((old, i) => before.slice(0, i + 1).filter(other => other.url === old.url).length >
        shown.filter(card => card.url === old.url).length).length,
      linkOnly: section.mode === 'links',
      needsReview: posts.some(post => post.duplicated) || (hidden > 0 && !posts.length),
    };
  });
  return { accounts, removedProfiles: [...prior.values()].flat().map(entry => entry.name) };
}
