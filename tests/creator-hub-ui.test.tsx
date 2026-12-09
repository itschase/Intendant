// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CreatorHubView } from '../src/components/CreatorHubView';

const guildId = '123456789012345678';
const channelId = '223456789012345678';
const messageId = '323456789012345678';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('lets fixture users save and reorder without calling any live endpoint', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const view = render(<CreatorHubView guildId={guildId} csrfToken={null} isFixture />);
  const title = screen.getByRole('textbox', { name: 'Hub title' });
  fireEvent.change(title, { target: { value: 'Fixture creator links' } });
  fireEvent.click(screen.getByRole('button', { name: 'Move account 1, post 2 up' }));
  expect(screen.getAllByRole('textbox', { name: 'Post title' })[0]).toHaveValue('Behind the scenes');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByText('Fixture saved locally.');
  expect(screen.getByRole('button', { name: 'Copy to Embed Studio' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Publish to Discord' })).not.toBeInTheDocument();
  view.unmount();
  render(<CreatorHubView guildId={guildId} csrfToken={null} isFixture />);
  expect(screen.getByRole('textbox', { name: 'Hub title' })).toHaveValue('Fixture creator links');
  expect(fetcher).not.toHaveBeenCalled();
});

it('hides just the Hub title in the Discord preview and retains its name after reopening', async () => {
  const mockFetch = vi.fn();
  vi.stubGlobal('fetch', mockFetch);
  const isolatedGuild = '123456789012345679';
  const view = render(<CreatorHubView guildId={isolatedGuild} csrfToken={null} isFixture />);
  const title = screen.getByRole('textbox', { name: 'Hub title' });
  fireEvent.change(title, { target: { value: 'Private editor name' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Creator name' }), { target: { value: 'Chad' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Introduction' }), { target: { value: 'See the latest clips.' } });
  const preview = within(screen.getByTestId('discord-message-preview'));
  expect(preview.getByText('Private editor name')).toBeVisible();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Show hub title in Discord' }));
  expect(preview.queryByText('Private editor name')).not.toBeInTheDocument();
  expect(preview.getByText('Chad')).toBeVisible();
  expect(preview.getByText('See the latest clips.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByText('Fixture saved locally.');
  view.unmount();

  render(<CreatorHubView guildId={isolatedGuild} csrfToken={null} isFixture />);
  expect(screen.getByRole('textbox', { name: 'Hub title' })).toHaveValue('Private editor name');
  const toggle = screen.getByRole('checkbox', { name: 'Show hub title in Discord' });
  expect(toggle).not.toBeChecked();
  fireEvent.click(toggle);
  expect(within(screen.getByTestId('discord-message-preview')).getByText('Private editor name')).toBeVisible();
  expect(mockFetch).not.toHaveBeenCalled();
});

it('sends only an explicitly published saved Discord preview and shows its receipt', async () => {
  const hub = {
    title: 'Creator links',
    sections: [{
      platform: 'YouTube', handle: '@creator', profileUrl: '', accent: '#5865F2', subtitle: '',
      cards: [{ title: 'New video', description: '', url: 'https://example.com/video', buttonLabel: 'Watch' }],
    }],
  };
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ hub, version: 1 }))
    .mockResolvedValueOnce(Response.json({ destinations: [{ id: channelId, name: "creator-updates", botCanEmbed: true }, { id: "223456789012345689", name: "unusable", botCanEmbed: false }] }))
    .mockResolvedValueOnce(Response.json({ refresh: { publicationId: 'new-post', messageUrl: 'https://discord.com/channels/' + guildId + '/' + channelId + '/' + messageId } }));
  vi.stubGlobal('fetch', fetcher);
  render(<CreatorHubView guildId={guildId} csrfToken="fixture-csrf" />);
  const title = await screen.findByRole('textbox', { name: 'Hub title' });
  fireEvent.click(screen.getByRole('button', { name: 'Publish to Discord' }));
  const send = screen.getByRole('button', { name: 'Send new message' });
  expect(send).toBeDisabled();
  const picker = screen.getByRole('combobox', { name: 'Discord channel' });
  await waitFor(() => expect(picker).not.toBeDisabled());
  fireEvent.click(picker);
  const search = await screen.findByRole('combobox', { name: 'Search channels' });
  expect(screen.queryByRole('option', { name: '#unusable' })).not.toBeInTheDocument();
  fireEvent.change(search, { target: { value: '#creator' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(send).toBeEnabled();
  fireEvent.change(title, { target: { value: 'Unsaved change' } });
  expect(send).toBeDisabled();
  fireEvent.change(title, { target: { value: hub.title } });
  expect(fetcher).toHaveBeenCalledTimes(2);
  fireEvent.click(send);
  expect(await screen.findByRole('link', { name: 'Open linked message' })).toHaveAttribute('href', `https://discord.com/channels/${guildId}/${channelId}/${messageId}`);
  expect(fetcher.mock.calls[1][0]).toBe(`/api/guilds/${guildId}/discord-destinations`);
  const [path, request] = fetcher.mock.calls[2];
  expect(path).toBe(`/api/guilds/${guildId}/creator-hub`);
  expect(request).toMatchObject({ method: 'POST', headers: { 'X-CSRF-Token': 'fixture-csrf' } });
  expect(JSON.parse(request.body)).toMatchObject({
    action: 'publish', version: 1, expectedPublicationId: null, channelId,
  });
});

it('starts with a URL and saves an automatic profile without manual post entry', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const fixtureGuild = '423456789012345678';
  const view = render(<CreatorHubView guildId={fixtureGuild} csrfToken={null} isFixture />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Social profile URL' }), { target: { value: 'https://www.youtube.com/@ExampleChannel' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add profile' }));
  expect(await screen.findByText('Latest posts loaded. Save to keep this profile up to date.')).toBeVisible();
  expect(screen.getByText('3 recent posts. New uploads replace older ones automatically.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('heading', { name: 'Daily updates on' })).toBeVisible();
  view.unmount();
  render(<CreatorHubView guildId={fixtureGuild} csrfToken={null} isFixture />);
  expect(screen.getByRole('heading', { name: 'Daily updates on' })).toBeVisible();
  expect(fetcher).not.toHaveBeenCalled();
});

it('pastes independent cover URLs and pairs a post thumbnail with its destination without visible alt text', async () => {
  const fixtureGuild = '523456789012345678';
  render(<CreatorHubView guildId={fixtureGuild} csrfToken={null} isFixture />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Hub cover image URL' }), { target: { value: 'https://cdn.example.com/hub.png' } });
  const customize = screen.getByText('Customize YouTube');
  fireEvent.click(customize);
  fireEvent.change(screen.getByLabelText('Account cover image URL'), { target: { value: 'https://cdn.example.com/account.png' } });
  fireEvent.change(screen.getByLabelText('Content heading'), { target: { value: 'Featured uploads' } });
  fireEvent.change(screen.getAllByLabelText('Post thumbnail URL')[0], { target: { value: 'https://cdn.example.com/thumbnail.png' } });
  fireEvent.click(screen.getByText('Open content cards'));
  const card = within(screen.getByRole('region', { name: 'YouTube Featured uploads' })).getByRole('link', { name: 'Latest video' });
  expect(card).toHaveAttribute('href', 'https://example.com/post/1');
  expect(card.querySelector('img')).toHaveAttribute('alt', '');
  expect(card.querySelector('img')).toHaveAttribute('src', 'https://cdn.example.com/thumbnail.png');
  expect(document.querySelector('img[src="https://cdn.example.com/hub.png"]')).not.toBeNull();
  expect(document.querySelector('img[src="https://cdn.example.com/account.png"]')).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Fixture saved locally.')).toBeVisible();
});

it('pins real feed rows, orders them, and keeps a rotated-out post editable after refresh', async () => {
  const pinned = { title: 'Launch video', description: '', url: 'https://www.youtube.com/watch?v=launch12345', buttonLabel: 'Watch', imageUrl: 'https://cdn.example.com/launch.webp' };
  const second = { ...pinned, title: 'Teaser', url: 'https://www.youtube.com/watch?v=teaser12345' };
  const third = { ...pinned, title: 'Trailer', url: 'https://www.youtube.com/watch?v=trailer1234' };
  const hub = { title: 'Editorial fixture', sections: [{
    mode: 'automatic', platform: 'YouTube', handle: '@creator', profileUrl: 'https://www.youtube.com/@creator',
    accent: '#5865F2', subtitle: '', cards: [pinned, second, third],
  }] };
  let saved = hub;
  const refresh = { enabled: true, lastCheckedAt: null, lastSuccessAt: null, nextCheckAt: null, status: 'updated', publicationId: null };
  const fetcher = vi.fn(async (_path: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      saved = JSON.parse(String(init.body)).hub;
      return Response.json({ hub: saved, version: 2, refresh });
    }
    if (init?.method === 'POST') return Response.json({
      hub: { ...saved, sections: [{ ...saved.sections[0], cards: [third] }] },
      version: 3, refresh,
    });
    return Response.json({ hub, version: 1, refresh });
  });
  vi.stubGlobal('fetch', fetcher);
  render(<CreatorHubView guildId={guildId} csrfToken="fixture-csrf" />);
  fireEvent.click(await screen.findByText('Curate posts'));
  fireEvent.click(screen.getByRole('button', { name: 'Pin Launch video' }));
  fireEvent.click(screen.getByRole('button', { name: 'Pin Teaser' }));
  expect(screen.getByRole('button', { name: 'Pin Trailer' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Move pinned Teaser up' }));
  fireEvent.change(screen.getByLabelText('Post 2 caption'), { target: { value: 'Watch before the premiere' } });
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
  expect(saved.sections[0]).toMatchObject({
    pinnedCards: [second, pinned], cards: [pinned, second, third],
    cardOverrides: [{ url: pinned.url, description: 'Watch before the premiere' }],
  });
  fireEvent.click(screen.getByRole('button', { name: 'Refresh now' }));
  await screen.findByText('Source check finished.');
  expect(screen.getAllByText('Pinned · no longer in recent feed')).toHaveLength(2);
  expect(screen.getByLabelText('Post 2 caption')).toHaveValue('Watch before the premiere');
  fireEvent.click(screen.getByRole('button', { name: 'Unpin Launch video' }));
  expect(screen.queryByRole('button', { name: 'Unpin Launch video' })).not.toBeInTheDocument();
  expect(screen.getByText('Past post settings (1)')).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('shows factual mixed feed health and checks again only by explicit action', async () => {
  const successfulUrl = 'https://www.youtube.com/@healthy';
  const unavailableUrl = 'https://www.youtube.com/@missing';
  const unknownUrl = 'https://www.youtube.com/@untested';
  const timestamp = '2026-12-07T13:00:00Z';
  const account = { mode: 'automatic', platform: 'YouTube', accent: '#5865F2', subtitle: '', cards: [] };
  const hub = { title: 'Mixed feeds', sections: [
    { ...account, profileUrl: successfulUrl, handle: '@healthy' },
    { ...account, profileUrl: unavailableUrl, handle: '@missing',
      cards: [{ title: 'Saved card', description: '', url: 'https://www.youtube.com/watch?v=missing1234', buttonLabel: 'Watch' }] },
    { ...account, profileUrl: unknownUrl, handle: '@untested' },
  ] };
  const refresh = { enabled: true, lastCheckedAt: timestamp, lastSuccessAt: null, status: 'source_unavailable', sources: [
    { sourceUrl: successfulUrl, status: 'current', lastCheckedAt: timestamp, lastSuccessAt: timestamp },
    { sourceUrl: unavailableUrl, status: 'unavailable', lastCheckedAt: timestamp, lastSuccessAt: '2026-12-06T13:00:00Z' },
  ] };
  const fetcher = vi.fn(async (_path: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      expect(JSON.parse(String(init.body))).toEqual({ action: 'refresh-now' });
    }
    return Response.json({ hub, version: 1, refresh });
  });
  vi.stubGlobal('fetch', fetcher);
  render(<CreatorHubView guildId={guildId} csrfToken="fixture-csrf" />);
  expect(await screen.findByText('Feed checked · no recent posts', { exact: false })).toBeVisible();
  expect(screen.getByText('Feed unavailable')).toBeVisible();
  expect(screen.getByText('No feed check recorded for this profile yet.')).toBeVisible();
  expect(screen.getByText('Saved feed posts kept.', { exact: false })).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(1);
  const title = screen.getByRole('textbox', { name: 'Hub title' });
  fireEvent.change(title, { target: { value: 'Unsaved title' } });
  expect(screen.queryByRole('button', { name: 'Check Hub feeds' })).not.toBeInTheDocument();
  expect(screen.getByText('Save your changes to check again.')).toBeVisible();
  fireEvent.change(title, { target: { value: hub.title } });
  fireEvent.click(screen.getByRole('button', { name: 'Check Hub feeds' }));
  expect(await screen.findByText('Some feeds did not refresh. Their saved posts were kept.')).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('reviews outgoing cards across profiles and jumps to the exact post editor without another request', async () => {
  const duplicated = { title: 'Shared release', description: '', url: 'https://www.youtube.com/watch?v=editorial01', buttonLabel: 'Watch' };
  const unique = { ...duplicated, title: 'Unique release', url: 'https://www.youtube.com/watch?v=editorial02' };
  const account = { mode: 'automatic', platform: 'YouTube', accent: '#5865F2', subtitle: '' };
  const hub = { title: 'Review workspace', sections: [
    { ...account, profileUrl: 'https://www.youtube.com/@reviewFirst', handle: '@reviewFirst', cards: [duplicated, unique] },
    { ...account, profileUrl: 'https://www.youtube.com/@reviewSecond', handle: '@reviewSecond', cards: [duplicated] },
    { ...account, profileUrl: 'https://www.youtube.com/@clean', handle: '@clean', cards: [] },
  ] };
  const fetcher = vi.fn(async () => Response.json({ hub, version: 1, refresh: null }));
  vi.stubGlobal('fetch', fetcher);
  render(<CreatorHubView guildId={guildId} csrfToken="fixture-csrf" />);
  const summary = await screen.findByText('Review outgoing posts · 2 to check');
  const review = within(summary.closest('details')!);
  fireEvent.click(summary);
  expect(review.getAllByText('Repeated post link')).toHaveLength(2);
  expect(review.getByRole('heading', { name: 'YouTube · @clean' })).toBeVisible();
  fireEvent.click(review.getByRole('button', { name: 'Needs review' }));
  expect(review.queryByRole('heading', { name: 'YouTube · @clean' })).not.toBeInTheDocument();
  fireEvent.click(review.getAllByRole('button', { name: 'Edit post Shared release' })[0]);
  const first = within(screen.getByRole('group', { name: 'Account 1 settings' }));
  expect(first.getByText('Curate posts').closest('details')).toHaveAttribute('open');
  const cardEditor = first.getByRole('group', { name: 'Shared release' });
  expect(cardEditor).toHaveFocus();
  fireEvent.change(within(cardEditor).getByLabelText('Post 1 title override'), { target: { value: 'Edited release' } });
  expect(review.getByRole('link', { name: 'Edited release' })).toBeVisible();
  expect(review.getByText('Edited · Repeated post link')).toBeVisible();
  fireEvent.click(within(cardEditor).getByRole('checkbox', { name: 'Hide this post' }));
  expect(review.getByText('No repeated links or fully hidden accounts to review.')).toBeVisible();
  fireEvent.click(review.getByRole('button', { name: 'Needs review' }));
  expect(review.getByText('1 post shown · 1 hidden · 1 no longer shown since save')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Remove account 3' }));
  expect(review.getByRole('heading', { name: 'Removed since save' })).toBeVisible();
  expect(review.getByText('YouTube · @clean')).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('previews, applies, and undoes a checked batch without touching the saved Hub or network', async () => {
  const first = { title: 'Batch fixture one', description: '', url: 'https://www.youtube.com/watch?v=batchtest01', buttonLabel: 'Watch' };
  const second = { ...first, title: 'Batch fixture two', url: 'https://www.youtube.com/watch?v=batchtest02' };
  const hub = { title: 'Batch editorial test', sections: [{
    mode: 'automatic', platform: 'YouTube', handle: '@batchtest', profileUrl: 'https://www.youtube.com/@batchtest',
    accent: '#5865F2', subtitle: '', cards: [first, second],
  }] };
  const fetcher = vi.fn(async () => Response.json({ hub, version: 1 }));
  vi.stubGlobal('fetch', fetcher);
  render(<CreatorHubView guildId={guildId} csrfToken="fixture-csrf" />);
  fireEvent.click(await screen.findByText('Curate posts'));
  const summary = screen.getByText('Edit multiple posts');
  fireEvent.click(summary);
  const workbench = within(summary.closest('details')!);
  fireEvent.click(workbench.getByRole('checkbox', { name: first.title }));
  fireEvent.click(workbench.getByRole('checkbox', { name: second.title }));
  fireEvent.click(workbench.getByRole('button', { name: 'Hide selected' }));
  expect(workbench.getByText('2 posts will change in the draft')).toBeVisible();
  expect(workbench.getByText('No posts shown')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  fireEvent.click(workbench.getByRole('button', { name: 'Apply to draft' }));
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  expect(screen.getAllByRole('checkbox', { name: 'Hide this post' }).every(input => (input as HTMLInputElement).checked)).toBe(true);
  fireEvent.click(workbench.getByRole('button', { name: 'Undo batch' }));
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('previews a replacement in the same slot and only saves on separate confirmation', async () => {
  const card = { title: 'Old pinned upload', description: '', url: 'https://www.youtube.com/watch?v=oldprofile1', buttonLabel: 'Watch' };
  const old = { mode: 'automatic', platform: 'YouTube', profileUrl: 'https://www.youtube.com/@old', handle: '@old',
    accent: '#123456', layout: 'compact', subtitle: 'Old creator', titleOverride: 'Old title',
    coverUrl: 'https://example.com/old-cover', cards: [card], pinnedCards: [card], cardOverrides: [{ url: card.url, title: 'Old custom title' }] };
  const another = { ...old, profileUrl: 'https://www.youtube.com/@other', handle: '@other', cards: [] };
  const incoming = { mode: 'links', platform: 'Instagram', handle: '@new', profileUrl: 'https://www.instagram.com/new/',
    subtitle: '', accent: '#5865F2', cards: [] };
  const original = { title: 'Replacement fixture', sections: [old, another] };
  const fetcher = vi.fn(async (_path: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      expect(JSON.parse(String(init.body))).toEqual({ action: 'resolve', url: incoming.profileUrl });
      return Response.json({ section: incoming });
    }
    if (init?.method === 'PUT') return Response.json({ hub: JSON.parse(String(init.body)).hub, version: 2 });
    return Response.json({ hub: original, version: 1 });
  });
  vi.stubGlobal('fetch', fetcher);
  render(<CreatorHubView guildId={guildId} csrfToken="fixture-csrf" />);
  const first = within(await screen.findByRole('group', { name: 'Account 1 settings' }));
  fireEvent.click(first.getByText('Change source'));
  const url = first.getByRole('textbox', { name: 'Replacement profile URL' });
  fireEvent.change(url, { target: { value: 'https://youtube.com/@other/shorts' } });
  expect(first.getByRole('button', { name: 'Preview replacement' })).toBeDisabled();
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.change(url, { target: { value: 'https://instagram.com/new' } });
  fireEvent.click(first.getByRole('button', { name: 'Preview replacement' }));
  expect(await first.findByText('Profile link only. No automatic posts.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(first.getByRole('link', { name: old.profileUrl })).toBeVisible();
  fireEvent.click(first.getByRole('button', { name: 'Use in draft' }));
  expect(first.getByRole('link', { name: incoming.profileUrl })).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
  const saved = JSON.parse(String(fetcher.mock.calls[2][1]?.body)).hub;
  expect(saved.sections[0]).toEqual({ ...incoming, accent: old.accent, layout: old.layout });
  expect(saved.sections[1].profileUrl).toBe(another.profileUrl);
});

it('rechecks a link-only profile and leaves the draft untouched if automatic posts are still unavailable', async () => {
  const section = { mode: 'links', platform: 'Twitch', handle: '@creator',
    profileUrl: 'https://www.twitch.tv/creator', accent: '#5865F2', subtitle: '', cards: [] };
  const hub = { title: 'Reconnect fixture', sections: [section] };
  let connected = false;
  const fetcher = vi.fn(async (_path: string, init?: RequestInit) => init?.method === 'POST'
    ? Response.json({ section: { ...section, mode: connected ? 'automatic' : 'links',
      cards: connected ? [{ title: 'Recovered stream', description: '', url: 'https://www.twitch.tv/videos/123', buttonLabel: 'Watch' }] : [] } })
    : Response.json({ hub, version: 1 }));
  vi.stubGlobal('fetch', fetcher);
  render(<CreatorHubView guildId={guildId} csrfToken="fixture-csrf" />);
  fireEvent.click(await screen.findByText('Change source'));
  fireEvent.click(screen.getByRole('button', { name: 'Check for automatic posts' }));
  expect(await screen.findByText('This profile is still available as a link only. Nothing changed.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(fetcher).toHaveBeenCalledTimes(2);
  connected = true;
  fireEvent.click(screen.getByRole('button', { name: 'Check for automatic posts' }));
  expect(await screen.findByText('Recovered stream')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Use in draft' }));
  expect(screen.getByText('@creator · Automatic feed')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  expect(fetcher).toHaveBeenCalledTimes(3);
});


it('saves the creator header, extra profile links, and fixed artwork without fetching or posting', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const fixtureGuild = '823456789012345678';
  const view = render(<CreatorHubView guildId={fixtureGuild} csrfToken={null} isFixture />);
  fireEvent.change(screen.getByLabelText('Creator name'), { target: { value: 'Example creator' } });
  fireEvent.change(screen.getByLabelText('Introduction'), { target: { value: 'New uploads and livestreams' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add social link' }));
  fireEvent.change(screen.getByLabelText('Social link label'), { target: { value: 'Bluesky' } });
  fireEvent.change(screen.getByLabelText('Social link URL'), { target: { value: 'https://bsky.app/profile/example.com' } });
  fireEvent.change(screen.getAllByLabelText('Custom post strip image URL')[0], { target: { value: 'https://example.com/strip.webp' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Fixture saved locally.')).toBeVisible();
  view.unmount();
  render(<CreatorHubView guildId={fixtureGuild} csrfToken={null} isFixture />);
  expect(screen.getByLabelText('Creator name')).toHaveValue('Example creator');
  expect(screen.getByLabelText('Social link label')).toHaveValue('Bluesky');
  expect(screen.getAllByLabelText('Custom post strip image URL')[0]).toHaveValue('https://example.com/strip.webp');
  expect(fetcher).not.toHaveBeenCalled();
});

it('adds TikTok as the fifth profile from a pasted URL, prefills identity, and saves its Discord button', async () => {
  const fixtureGuild = '921456789012345678';
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const view = render(<CreatorHubView guildId={fixtureGuild} csrfToken={null} isFixture />);
  const field = screen.getByRole('textbox', { name: 'Social profile URL' });
  for (const url of ['youtube.com/@ExampleChannel', 'kick.com/example', 'instagram.com/example', 'tiktok.com/@Example.Name?lang=en']) {
    fireEvent.change(field, { target: { value: url } });
    expect(screen.getByRole('button', { name: 'Add profile' })).toBeEnabled();
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(field).toHaveValue(''));
  }
  expect(screen.getByText('@example.name on TikTok')).toBeVisible();
  const fifth = screen.getByRole('group', { name: 'Account 5 settings' });
  expect(within(fifth).getByRole('heading', { name: 'TikTok' })).toBeVisible();
  expect(within(fifth).getByRole('link', { name: 'https://www.tiktok.com/@example.name' })).toBeVisible();
  fireEvent.click(within(fifth).getByText('Customize TikTok'));
  fireEvent.change(within(fifth).getByRole('textbox', { name: 'Display name' }), { target: { value: 'Example creator' } });
  expect(screen.getByText('Example creator on TikTok')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Fixture saved locally.')).toBeVisible();
  view.unmount();
  render(<CreatorHubView guildId={fixtureGuild} csrfToken={null} isFixture />);
  expect(screen.getByText('Example creator on TikTok')).toBeVisible();
  expect(fetcher).not.toHaveBeenCalled();
});
it('drags a managed profile in the preview without separating YouTube uploads or publishing', async () => {
  const fixtureGuild = '931456789012345678';
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  render(<CreatorHubView guildId={fixtureGuild} csrfToken={null} isFixture />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Social profile URL' }), { target: { value: 'tiktok.com/@secondcreator' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add profile' }));
  const preview = screen.getByTestId('discord-message-preview');
  const second = await within(preview).findByRole('button', { name: /Edit or drag TikTok/i });
  const first = within(preview).getByRole('button', { name: /Edit or drag YouTube/i });
  expect(within(preview).getAllByRole('button', { name: /Edit or drag/i })).toHaveLength(2);
  fireEvent.click(second);
  expect(screen.getByRole('group', { name: 'Account 2 settings' })).toHaveFocus();

  const target = first.closest<HTMLElement>('[data-studio-canvas-block]')!;
  Object.defineProperty(second, 'setPointerCapture', { value: vi.fn() });
  vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({ top: 10, bottom: 50, height: 40 } as DOMRect);
  const original = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
  Object.defineProperty(document, 'elementFromPoint', { value: () => target, configurable: true });
  try {
    fireEvent.pointerDown(second, { button: 0, isPrimary: true, pointerId: 1, clientX: 15, clientY: 70 });
    fireEvent.pointerMove(second, { isPrimary: true, pointerId: 1, clientX: 15, clientY: 12 });
    expect(target).toHaveAttribute('data-drop-edge', 'before');
    fireEvent.pointerUp(second, { isPrimary: true, pointerId: 1, clientX: 15, clientY: 12 });
    const [moved, nowSecond] = within(preview).getAllByRole('button', { name: /Edit or drag/i });
    expect(moved).toHaveAccessibleName(/TikTok/);
    expect(nowSecond).toHaveAccessibleName(/YouTube/);
    expect(preview.textContent?.indexOf('Recent YouTube uploads')).toBeGreaterThan(preview.textContent?.indexOf('on YouTube') ?? 0);
    expect(within(screen.getByRole('group', { name: 'Account 1 settings' })).getByRole('heading', { name: 'TikTok' })).toBeVisible();
    expect(fetcher).not.toHaveBeenCalled();
  } finally {
    if (original) Object.defineProperty(document, 'elementFromPoint', original);
    else Reflect.deleteProperty(document, 'elementFromPoint');
  }
});

it('shows Instagram authorization honestly and keeps fixture Instagram link-only', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  render(<CreatorHubView guildId="623456789012345671" csrfToken={null} isFixture />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Social profile URL' }), { target: { value: 'https://instagram.com/example/' } });
  expect(screen.getByText(/Recent posts require a connected professional account/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Add profile' }));
  expect(await screen.findByText(/Instagram profile added as a link/)).toBeVisible();
  expect(screen.getByRole('link', { name: '@example on Instagram' })).toHaveAttribute('href', 'https://www.instagram.com/example/');
  expect(fetcher).not.toHaveBeenCalled();
});

it('accepts confirmed Instagram media from the authorized resolver', async () => {
  const section = {
    platform: 'Instagram', handle: '@example', profileUrl: 'https://www.instagram.com/example/',
    accent: '#E1306C', subtitle: '', mode: 'automatic',
    cards: [{ title: 'New photo', description: '', url: 'https://www.instagram.com/p/abc/', buttonLabel: 'Open post' }],
  };
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ hub: { title: 'Creator links', sections: [] }, version: 0 }))
    .mockResolvedValueOnce(Response.json({ section }));
  vi.stubGlobal('fetch', fetcher);
  render(<CreatorHubView guildId={guildId} csrfToken="fixture-csrf" />);
  fireEvent.change(await screen.findByRole('textbox', { name: 'Social profile URL' }), { target: { value: section.profileUrl } });
  fireEvent.click(screen.getByRole('button', { name: 'Add profile' }));
  expect(await screen.findByText('Latest posts loaded. Save to keep this profile up to date.')).toBeVisible();
  expect(within(screen.getByTestId('discord-message-preview')).getByRole('link', { name: 'New photo' })).toHaveAttribute('href', section.cards[0].url);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ action: 'resolve', url: section.profileUrl });
});

it('previews a single lead YouTube thumbnail and opens that exact video from Watch video', async () => {
  const lead = {
    title: 'Latest upload', url: 'https://www.youtube.com/watch?v=abcdefghijk&t=15', description: '', buttonLabel: 'Watch',
    imageUrl: 'https://i.ytimg.com/vi/abcdefghijk/maxresdefault.jpg',
  };
  const older = {
    ...lead, title: 'Earlier upload', url: 'https://www.youtube.com/watch?v=123456789aa',
    imageUrl: 'https://i.ytimg.com/vi/123456789aa/mqdefault.jpg',
  };
  const evergreen = 'https://cdn.example.com/profile.webp';
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({
    version: 1, hub: { title: 'Social profiles', sections: [{
      mode: 'automatic', platform: 'YouTube', handle: '@creator', profileUrl: 'https://www.youtube.com/@creator',
      accent: '#ff0033', subtitle: '', coverUrl: evergreen, cards: [lead, older],
    }] },
  }));
  vi.stubGlobal('fetch', fetcher);
  render(<CreatorHubView guildId={guildId} csrfToken="fixture-csrf" />);
  const preview = within(await screen.findByTestId('discord-message-preview'));
  expect(preview.getByRole('link', { name: 'Watch video' })).toHaveAttribute('href', lead.url);
  expect(preview.getByRole('link', { name: 'Earlier upload' })).toHaveAttribute('href', older.url);
  const displayedArtwork = preview.queryAllByAltText('').map(node => node.getAttribute('src'));
  expect(displayedArtwork).toEqual([evergreen, lead.imageUrl]);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('shows an explicit replace action and lets the operator retry removal without another publish', async () => {
  const hub = { title: 'Creator links', sections: [{ platform: 'X', handle: '@creator',
    profileUrl: 'https://x.com/creator', accent: '#101010', subtitle: '', cards: [] }] };
  const old = { publicationId: 'previous', messageUrl: 'https://discord.com/channels/' + guildId + '/' + channelId + '/' + messageId };
  const replacement = { ...old, publicationId: 'replacement', retirementPending: true };
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ hub, version: 2, refresh: old }))
    .mockResolvedValueOnce(Response.json({ destinations: [{ id: channelId, name: 'creator-updates', botCanEmbed: true }] }))
    .mockResolvedValueOnce(Response.json({ refresh: replacement, retired: false, cleanupPending: true }))
    .mockResolvedValueOnce(Response.json({ refresh: { ...replacement, retirementPending: false }, retired: true, cleanupPending: false }));
  vi.stubGlobal('fetch', fetcher);
  render(<CreatorHubView guildId={guildId} csrfToken="fixture-csrf" />);
  expect(await screen.findByRole('button', { name: 'Update Discord message' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Replace Discord message' }));
  expect(screen.getByText('The previous message is removed after Discord confirms the replacement.')).toBeVisible();
  const picker = screen.getByRole('combobox', { name: 'Discord channel' });
  await waitFor(() => expect(picker).not.toBeDisabled());
  fireEvent.click(picker);
  const search = await screen.findByRole('combobox', { name: 'Search channels' });
  fireEvent.change(search, { target: { value: '#creator' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(fetcher).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'Post replacement' }));
  const retry = await screen.findByRole('button', { name: 'Retry previous message removal' });
  expect(screen.getByRole('button', { name: 'Replace Discord message' })).toBeDisabled();
  expect(JSON.parse(fetcher.mock.calls[2][1].body)).toMatchObject({ action: 'publish', expectedPublicationId: old.publicationId, version: 2, channelId });
  fireEvent.click(retry);
  expect(await screen.findByText('Previous Discord message removed.')).toBeVisible();
  expect(JSON.parse(fetcher.mock.calls[3][1].body)).toEqual({ action: 'retry-retirement' });
  expect(fetcher).toHaveBeenCalledTimes(4);
});

it('retries a failed Discord channel lookup in place without posting or losing the editor', async () => {
  const hub = { title: 'Creator links', sections: [{ platform: 'YouTube', handle: '@creator', profileUrl: '', accent: '#5865F2', subtitle: '',
    cards: [{ title: 'Video', description: '', url: 'https://example.com/video', buttonLabel: 'Watch' }] }] };
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({hub,version:1}))
    .mockResolvedValueOnce(new Response(null,{status:503}))
    .mockResolvedValueOnce(Response.json({destinations:[{id:channelId,name:'updates',categoryName:'Creators',botCanEmbed:true}]}));
  vi.stubGlobal('fetch',fetcher);
  render(<CreatorHubView guildId={guildId} csrfToken="fixture-csrf" />);
  await screen.findByRole('textbox',{name:'Hub title'});
  fireEvent.click(screen.getByRole('button',{name:'Publish to Discord'}));
  const retry=await screen.findByRole('button',{name:'Retry channels'});
  expect(screen.getByRole('button',{name:'Send new message'})).toBeDisabled();
  fireEvent.click(retry);
  const picker=screen.getByRole('combobox',{name:'Discord channel'});
  await waitFor(()=>expect(picker).toBeEnabled());
  fireEvent.click(picker);
  expect(await screen.findByRole('option',{name:'#updates',description:'Creators'})).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(fetcher.mock.calls.every(([,init])=>!init?.method)).toBe(true);
});
