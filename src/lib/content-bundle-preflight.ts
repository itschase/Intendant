import {
  CONTENT_BUNDLE_PLATFORM_LABELS, parseContentBundleDraft, parseContentBundleLink,
  type ContentBundleDraft, type ContentBundleLink,
} from '../../shared/content-bundles';

export type BundleField = 'title' | 'description' | 'label' | 'url' | 'links';
export type BundleBlocker = { field: BundleField; linkId?: string; message: string };

export function getBundlePreflight(input: ContentBundleDraft) {
  const blockers: BundleBlocker[] = [];
  if (!input.title.trim() || input.title.trim().length > 100) {
    blockers.push({ field: 'title', message: 'Enter a title of up to 100 characters.' });
  }
  if (input.description.trim().length > 700) {
    blockers.push({ field: 'description', message: 'Keep the description to 700 characters or fewer.' });
  }

  const seen = new Map<string, number>();
  for (const [index, link] of input.links.entries()) {
    const label = link.label.trim();
    if (!label || label.length > 42) {
      blockers.push({ field: 'label', linkId: link.id, message: 'Enter a link label of up to 42 characters.' });
    }
    const normalized = parseContentBundleLink({ ...link, label: 'Content link' });
    let message = '';
    if (!link.url.trim()) message = 'Enter a content URL.';
    else if (!normalized) {
      message = link.platform === 'other' ? 'Enter a valid HTTPS URL.'
        : 'Enter a valid HTTPS URL for ' + CONTENT_BUNDLE_PLATFORM_LABELS[link.platform] + ', or change the platform.';
    } else {
      const previous = seen.get(normalized.url);
      if (previous !== undefined) message = 'This URL is already used in Link ' + (previous + 1) + '.';
      else seen.set(normalized.url, index);
    }
    if (message) blockers.push({ field: 'url', linkId: link.id, message });
  }

  const draft = parseContentBundleDraft(input);
  if (!draft && !blockers.length) {
    blockers.push({ field: 'links', message: 'Keep two to six distinct links and choose one primary link.' });
  }
  return { draft, blockers };
}

/** An alternate moves among alternates; the primary link always publishes first. */
export function moveBundleAlternate(links: ContentBundleLink[], primaryId: string, id: string, direction: -1 | 1) {
  const indexes = links.map((link, index) => link.id === primaryId ? -1 : index).filter(index => index >= 0);
  const index = indexes.findIndex(position => links[position].id === id);
  const neighbor = index + direction;
  if (index < 0 || neighbor < 0 || neighbor >= indexes.length) return links;
  const copy = [...links];
  [copy[indexes[index]], copy[indexes[neighbor]]] = [copy[indexes[neighbor]], copy[indexes[index]]];
  return copy;
}
