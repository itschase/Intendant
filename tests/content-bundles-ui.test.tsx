import { queueCreatorBundle } from '../src/lib/creator-bundle-handoff';
// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import type { ReactNode } from 'react';
import { createContext, useContext } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ContentBundlesView } from '../src/components/ContentBundlesView';

// Keep the orchestration test independent of Radix pointer/layout behavior in jsdom.
vi.mock('../src/components/ui/select', () => {
  const Items = createContext<{ value: string; disabled: boolean; onChange: (value: string) => void }>({
    value: '', disabled: false, onChange: () => {},
  });
  return {
    Select: ({ children, value, disabled, onValueChange }: {
      children: ReactNode; value: string; disabled?: boolean; onValueChange: (value: string) => void;
    }) => <Items.Provider value={{ value, disabled: !!disabled, onChange: onValueChange }}>{children}</Items.Provider>,
    SelectTrigger: ({ id }: { id: string }) => {
      const props = useContext(Items);
      return <input id={id} value={props.value} disabled={props.disabled} onChange={(event) => props.onChange(event.target.value)} />;
    },
    SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
    SelectValue: () => null,
    SelectItem: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  };
});

afterEach(() => { sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); });

const server = '450000000000000001';
const channel = '450000000000000901';

it('reviews a saved cross-platform bundle and posts one direct Studio payload under the chosen server', async () => {
  const endpoint = '/api/guilds/' + server + '/content-bundles';
  const publishEndpoint = '/api/guilds/' + server + '/embeds/publish';
  const posts: Record<string, unknown>[] = [];
  const mock = vi.fn(async (path: string, options?: RequestInit) => {
    if (path === endpoint && options?.method === 'POST') {
      return Response.json({ bundle: {
        ...JSON.parse(String(options.body)), id: 'bundle_fixture', version: 1, updatedAt: '2026-12-07T14:00:00.000Z',
      } });
    }
    if (path === endpoint) return Response.json({ bundles: [] });
    if (path === endpoint + '?destinations=1') return Response.json({ destinations: [{ id: channel, name: 'updates' }] });
    if (path === publishEndpoint) {
      posts.push(JSON.parse(String(options?.body)));
      expect(new Headers(options?.headers).get('x-csrf-token')).toBe('fixture-token');
      return Response.json({ ok: true, publication: { status: 'sent', discordMessageUrl: 'https://discord.com/channels/' + server + '/' + channel + '/1' } });
    }
    throw new Error('Unexpected request');
  });
  vi.stubGlobal('fetch', mock);
  const openStudio = vi.fn();
  render(<ContentBundlesView guildId={server} csrfToken="fixture-token" isFixture={false} onOpenInStudio={openStudio} />);

  fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Creator highlights' } });
  const first = within(screen.getByRole('group', { name: 'Link 1' }));
  const second = within(screen.getByRole('group', { name: 'Link 2' }));
  fireEvent.change(first.getByLabelText('Link label'), { target: { value: 'Full video' } });
  fireEvent.change(first.getByLabelText('Content URL'), { target: { value: 'https://youtu.be/full' } });
  fireEvent.change(second.getByLabelText('Platform'), { target: { value: 'tiktok' } });
  fireEvent.change(second.getByLabelText('Link label'), { target: { value: 'Short' } });
  fireEvent.change(second.getByLabelText('Content URL'), { target: { value: 'https://www.tiktok.com/@creator/video/1' } });
  fireEvent.click(second.getByRole('button', { name: 'Make primary' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save bundle' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Customize in Studio' }));
  expect(openStudio).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    title: 'Creator highlights',
    links: [expect.objectContaining({ url: 'https://youtu.be/full' }), expect.objectContaining({ url: 'https://www.tiktok.com/@creator/video/1' })],
  }));
  expect(posts).toEqual([]);
  fireEvent.click(await screen.findByRole('button', { name: 'Review send' }));
  expect(posts).toEqual([]);
  expect(screen.getByRole('link', { name: /TikTok.*Short/ })).toHaveAttribute('href', 'https://www.tiktok.com/@creator/video/1');
  const channelInput = screen.getByLabelText('Discord channel');
  await waitFor(() => expect(channelInput).not.toBeDisabled());
  fireEvent.click(channelInput);
  fireEvent.click(await screen.findByRole('option', { name: '#updates' }));
  fireEvent.click(screen.getByRole('button', { name: 'Send to Discord' }));
  expect(await screen.findByRole('link', { name: 'Open Discord message' })).toBeInTheDocument();
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({
    channelId: channel, senderMode: 'bot', idempotencyKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
    messageMode: 'components_v2', draft: { componentsV2: [{ blocks: [
      expect.anything(), { accessory: { label: 'Open primary', url: 'https://www.tiktok.com/@creator/video/1' } },
      { accessory: { label: 'Open link', url: 'https://youtu.be/full' } },
    ] }] },
  });
});

it('does not call any live endpoints when the fixture opens', () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  render(<ContentBundlesView guildId={server} csrfToken={null} isFixture />);
  expect(screen.getByText('No saved bundles.')).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
});
it('uses a Creator Hub post only with explicit approval and does not overwrite a draft or post to Discord', () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  expect(queueCreatorBundle(server, true, { title: 'Creator upload', platform: 'YouTube', url: 'https://www.youtube.com/watch?v=gd123456789' })).toBe(true);
  const other = render(<ContentBundlesView guildId="450000000000000002" csrfToken={null} isFixture />);
  expect(screen.queryByText('Start a bundle from this post')).not.toBeInTheDocument();
  other.unmount();
  render(<ContentBundlesView guildId={server} csrfToken={null} isFixture />);
  const take = screen.getByRole('button', { name: 'Use as primary link' });
  expect(screen.getByLabelText('Title')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Existing draft' } });
  expect(take).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: '' } });
  fireEvent.click(take);
  expect(screen.getByLabelText('Title')).toHaveValue('Creator upload');
  expect(within(screen.getByRole('group', { name: 'Link 1' })).getByLabelText('Content URL')).toHaveValue('https://www.youtube.com/watch?v=gd123456789');
  expect(screen.queryByText('Start a bundle from this post')).not.toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
});

it('locates field failures without writing and updates the blockers when input is corrected', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ bundles: [] }));
  vi.stubGlobal('fetch', fetcher);
  render(<ContentBundlesView guildId={server} csrfToken="fixture-token" isFixture={false} />);
  const title = await screen.findByLabelText('Title');
  const first = within(screen.getByRole('group', { name: 'Link 1' }));
  const second = within(screen.getByRole('group', { name: 'Link 2' }));
  fireEvent.change(first.getByLabelText('Content URL'), { target: { value: 'not a url' } });
  fireEvent.change(second.getByLabelText('Link label'), { target: { value: 'Second' } });
  fireEvent.change(second.getByLabelText('Content URL'), { target: { value: 'https://youtu.be/same' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save bundle' }));
  expect(title).toHaveFocus();
  expect(title).toHaveAccessibleDescription('Enter a title of up to 100 characters.');
  expect(first.getByLabelText('Link label')).toHaveAttribute('aria-invalid', 'true');
  expect(first.getByLabelText('Content URL')).toHaveAccessibleDescription('Enter a valid HTTPS URL for YouTube, or change the platform.');
  fireEvent.change(title, { target: { value: 'Campaign links' } });
  fireEvent.change(first.getByLabelText('Link label'), { target: { value: 'First' } });
  fireEvent.change(first.getByLabelText('Content URL'), { target: { value: 'https://youtu.be/same' } });
  expect(second.getByLabelText('Content URL')).toHaveAccessibleDescription('This URL is already used in Link 1.');
  fireEvent.click(screen.getByRole('button', { name: 'Preview draft' }));
  expect(second.getByLabelText('Content URL')).toHaveFocus();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(fetcher.mock.calls).toHaveLength(1);
  expect(fetcher.mock.calls[0][0]).toBe('/api/guilds/' + server + '/content-bundles');
});

it('reorders alternates without moving the primary and previews unsaved links with no channel calls', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ bundles: [] }));
  vi.stubGlobal('fetch', fetcher);
  render(<ContentBundlesView guildId={server} csrfToken="fixture-token" isFixture={false} />);
  fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Campaign links' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add alternate' }));
  for (const [index, label] of ['Full video', 'Behind the scenes', 'Highlight'].entries()) {
    const row = within(screen.getByRole('group', { name: 'Link ' + (index + 1) }));
    fireEvent.change(row.getByLabelText('Link label'), { target: { value: label } });
    fireEvent.change(row.getByLabelText('Content URL'), { target: { value: 'https://youtu.be/post' + (index + 1) } });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Move Link 3 earlier' }));
  fireEvent.click(screen.getByRole('button', { name: 'Preview draft' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Content bundle preview' }));
  expect(dialog.getByText('Discord preview')).toBeVisible();
  expect(dialog.getByRole('list', { name: 'Bundle link order' })).toHaveTextContent('Full video');
  expect(dialog.getAllByRole('link').map(link => link.textContent)).toEqual([
    'YouTube · Full video', 'YouTube · Highlight', 'YouTube · Behind the scenes',
  ]);
  expect(dialog.getByText('https://youtu.be/post3')).toBeInTheDocument();
  expect(dialog.queryByLabelText('Discord channel')).toBeNull();
  expect(dialog.queryByRole('button', { name: 'Send to Discord' })).toBeNull();
  expect(fetcher.mock.calls).toHaveLength(1);
  fireEvent.click(dialog.getByRole('button', { name: 'Back to editing' }));
  expect(screen.getByRole('button', { name: 'Save bundle' })).toBeEnabled();
});

it('does not replace a complex unsaved draft unless the operator confirms', async () => {
  render(<ContentBundlesView guildId="draft-protection" csrfToken={null} isFixture />);
  const title = screen.getByLabelText('Title');
  fireEvent.change(title, { target: { value: 'Unsaved title' } });
  fireEvent.change(within(screen.getByRole('group', { name: 'Link 1' })).getByLabelText('Content URL'),
    { target: { value: 'https://youtu.be/unsaved' } });
  fireEvent.click(screen.getByRole('button', { name: 'New bundle' }));
  const confirm = within(await screen.findByRole('alertdialog', { name: 'Discard unsaved bundle changes?' }));
  fireEvent.click(confirm.getByRole('button', { name: 'Keep editing' }));
  expect(title).toHaveValue('Unsaved title');
  expect(within(screen.getByRole('group', { name: 'Link 1' })).getByLabelText('Content URL')).toHaveValue('https://youtu.be/unsaved');
  fireEvent.click(screen.getByRole('button', { name: 'New bundle' }));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Discard changes' }));
  expect(title).toHaveValue('');
});