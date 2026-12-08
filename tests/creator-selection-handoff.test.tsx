// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CreatorHubView } from '../src/components/CreatorHubView';
import { ContentBundlesView } from '../src/components/ContentBundlesView';
import { sampleHub } from '../src/lib/creator-hub-fixture';
import { buildCreatorSelection, creatorSelectionPosts, queueCreatorSelection, readCreatorSelection } from '../src/lib/creator-selection-handoff';

const scope = { guildId: '450000000000000001', accountId: '450000000000000022', isFixture: true };
afterEach(() => { cleanup(); sessionStorage.clear(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it('uses unique visible links, validates known hosts, and does not carry media or invalid URLs', () => {
  const section = sampleHub.hub.sections[0];
  const [base] = section.cards;
  const hub = { ...sampleHub.hub, sections: [
    { ...section, cards: [
      { ...base, title: 'Video', url: 'https://www.youtube.com/watch?v=sample', imageUrl: 'https://example.test/private.jpg' },
      { ...base, url: 'https://www.youtube.com/watch?v=sample' },
      { ...base, url: 'https://discord.com/api/webhooks/123/secret' },
    ] },
    { ...section, cards: [{ ...base, title: 'Companion post', url: 'https://example.com/companion' }] },
  ] };
  const posts = creatorSelectionPosts(hub);
  expect(posts.map(post => [post.title, post.link.platform])).toEqual([['Video', 'youtube'], ['Companion post', 'other']]);
  const [first, second] = posts.map(post => post.link.url);
  expect(buildCreatorSelection(posts, [first, first], first, 'A title')).toBeNull();
  expect(buildCreatorSelection(posts, [first], second, 'A title')).toBeNull();
  expect(buildCreatorSelection(posts, [first, second], second, '  A title  ')).toEqual({
    title: 'A title', primaryId: posts[1].link.id, links: posts.map(post => post.link),
  });
});

it('keeps the pending selection scoped, refuses replacement, and expires it', () => {
  vi.useFakeTimers();
  const posts = creatorSelectionPosts(sampleHub.hub);
  const urls = posts.map(post => post.link.url);
  const [first, second] = urls;
  const draft = buildCreatorSelection(posts, urls, second, 'Existing selection')!;
  expect(queueCreatorSelection(scope, draft)).toBe('queued');
  expect(queueCreatorSelection(scope, { ...draft, title: 'Do not replace' })).toBe('pending');
  expect(queueCreatorSelection({ ...scope, accountId: undefined }, draft)).toBe('unavailable');
  expect(readCreatorSelection({ ...scope, accountId: 'another-user' })).toBeNull();
  expect(readCreatorSelection({ ...scope, guildId: '550000000000000001' })).toBeNull();
  expect(readCreatorSelection({ ...scope, isFixture: false })).toBeNull();
  expect(readCreatorSelection(scope)?.draft).toEqual(draft);
  vi.advanceTimersByTime(30 * 60_000 + 1);
  expect(readCreatorSelection(scope)).toBeNull();
  expect(queueCreatorSelection(scope, buildCreatorSelection(posts, [first], first, 'New selection')!)).toBe('queued');
});

it('lets the Hub choose posts even without thumbnails, protects unsaved changes, and reopens cleanly', () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const openBundles = vi.fn();
  render(<CreatorHubView {...scope} csrfToken={null} onOpenBundles={openBundles} />);
  const build = screen.getByRole('button', { name: 'Build a content bundle' });
  const title = screen.getByRole('textbox', { name: 'Hub title' });
  const savedTitle = (title as HTMLInputElement).value;
  fireEvent.change(title, { target: { value: 'Unsaved draft edits' } });
  expect(build).toBeDisabled();
  fireEvent.change(title, { target: { value: savedTitle } });
  fireEvent.click(build);
  const dialog = screen.getByRole('dialog', { name: 'Build a content bundle' });
  expect(within(dialog).getByRole('button', { name: 'Open Content Bundles' })).toBeDisabled();
  fireEvent.click(within(dialog).getByRole('checkbox', { name: /Include Latest video/ }));
  fireEvent.click(within(dialog).getByRole('checkbox', { name: /Include Community Q&A/ }));
  fireEvent.click(within(dialog).getByRole('radio', { name: 'Make Community Q&A the primary link' }));
  expect(within(dialog).getAllByRole('listitem').at(-2)).toHaveTextContent(/Primary\s*Community Q&A/);
  expect(within(dialog).getByRole('button', { name: 'Open Content Bundles' })).toBeEnabled();
  fireEvent.keyDown(dialog, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(build);
  expect(screen.getByText('0 of 6 selected')).toBeVisible();
  expect(readCreatorSelection(scope)).toBeNull();
  fireEvent.click(screen.getByRole('checkbox', { name: /Include Behind the scenes/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Open Content Bundles' }));
  expect(openBundles).toHaveBeenCalledOnce();
  expect(readCreatorSelection(scope)?.draft.links[0].label).toBe('Behind the scenes');
  expect(fetcher).not.toHaveBeenCalled();
});

it('opens reviewed Hub posts into a blank draft without saving, overwriting, or calling Discord', () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const posts = creatorSelectionPosts(sampleHub.hub);
  const [first, second] = posts.map(post => post.link.url);
  const draft = buildCreatorSelection(posts, [second, first], second, 'Creator recap')!;
  expect(queueCreatorSelection(scope, draft)).toBe('queued');
  render(<ContentBundlesView {...scope} csrfToken={null} />);
  const incoming = screen.getByRole('complementary', { name: 'Posts from Creator Hub' });
  const accept = within(incoming).getByRole('button', { name: 'Create bundle draft' });
  expect(within(incoming).getAllByRole('link').map(link => link.getAttribute('href'))).toEqual([second, first]);
  const title = screen.getByRole('textbox', { name: 'Title' });
  expect(title).toHaveValue('');
  fireEvent.change(title, { target: { value: 'Keep this draft' } });
  expect(accept).toBeDisabled();
  fireEvent.change(title, { target: { value: '' } });
  fireEvent.click(accept);
  expect(title).toHaveValue('Creator recap');
  expect(within(screen.getByRole('group', { name: 'Link 1' })).getByLabelText('Content URL')).toHaveValue(second);
  expect(within(screen.getByRole('group', { name: 'Link 2' })).getByLabelText('Content URL')).toHaveValue(first);
  expect(screen.getByText('No saved bundles.')).toBeVisible();
  expect(readCreatorSelection(scope)).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
});
