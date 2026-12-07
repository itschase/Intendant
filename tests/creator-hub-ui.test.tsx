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
    .mockResolvedValueOnce(Response.json({ publication: { discordMessageId: messageId }, deduplicated: false }));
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
  expect(await screen.findByRole('link', { name: 'Open Discord message' })).toHaveAttribute('href', `https://discord.com/channels/${guildId}/${channelId}/${messageId}`);
  expect(fetcher.mock.calls[1][0]).toBe(`/api/guilds/${guildId}/discord-destinations`);
  const [path, request] = fetcher.mock.calls[2];
  expect(path).toBe(`/api/guilds/${guildId}/embeds/publish`);
  expect(request).toMatchObject({ method: 'POST', headers: { 'X-CSRF-Token': 'fixture-csrf' } });
  expect(JSON.parse(request.body)).toMatchObject({
    messageMode: 'components_v2', channelId, senderMode: 'bot', idempotencyKey: `creator_hub_v1_${channelId}`,
    draft: { componentsV2: [{ type: 'container' }] },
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
