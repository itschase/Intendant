// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CreatorTeamsView } from '../src/components/CreatorTeamsView';
import { ContentBundlesView } from '../src/components/ContentBundlesView';
import { queueCreatorBundle, readCreatorBundle } from '../src/lib/creator-bundle-handoff';
import { CreatorTeamPortal } from '../src/components/CreatorTeamPortal';

afterEach(() => { cleanup(); sessionStorage.clear(); vi.unstubAllGlobals(); });
const guildId = '500000000000000001';
const teamId = 'a'.repeat(32);

it('reviews a fixture draft without requiring or sending anything to Discord', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  render(<CreatorTeamsView guildId={guildId} csrfToken={null} fixture />);
  fireEvent.click(await screen.findByRole('button', { name: 'Studio desk' }));
  expect(screen.getByRole('heading', { name: 'New studio tour' })).toBeVisible();
  const returnButton = screen.getByRole('button', { name: 'Return with feedback' });
  expect(returnButton).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Review note'), { target: { value: 'Use a shorter title.' } });
  fireEvent.click(returnButton);
  expect(await screen.findByText('Draft returned with feedback.')).toBeVisible();
  expect(screen.getByText('Use a shorter title.')).toBeVisible();
  expect(fetcher).not.toHaveBeenCalled();
});

it('posts only a scoped draft and displays the recorded receipt', async () => {
  const fetcher = vi.fn(async (_: string, args?: RequestInit) => {
    if (args?.method === 'POST') {
      const draft = JSON.parse(String(args.body));
      return Response.json({ id: draft.id }, { status: 201 });
    }
    return Response.json({ name: 'Clip review', drafts: [], csrfToken: 'fixture-token' });
  });
  vi.stubGlobal('fetch', fetcher);
  render(<CreatorTeamPortal guildId={guildId} teamId={teamId} />);
  expect(await screen.findByRole('heading', { name: 'Clip review' })).toBeVisible();
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'New short' } });
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'A new short is ready.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }));
  expect(await screen.findByText('Draft submitted for review.')).toBeVisible();
  const post = fetcher.mock.calls.filter(([, args]) => args?.method === 'POST');
  expect(post).toHaveLength(1);
  expect(post[0][0]).toBe('/api/guilds/' + guildId + '/creator-teams/' + teamId);
  expect(post[0][1]?.headers).toMatchObject({ 'X-CSRF-Token': 'fixture-token' });
});

it('hands off only an approved post, then requires explicit bundle review without any external write', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const team = render(<CreatorTeamsView guildId={guildId} csrfToken={null} fixture />);
  fireEvent.click(await screen.findByRole('button', { name: 'Studio desk' }));
  expect(screen.queryByRole('link', { name: 'Prepare Content Bundle' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
  expect(await screen.findByText('Draft approved. Nothing was published.')).toBeVisible();
  const prepare = screen.getByRole('link', { name: 'Prepare Content Bundle' });
  expect(prepare).toHaveAttribute('href', '/app/servers/' + guildId + '/content-bundles');
  document.addEventListener('click', event => event.preventDefault(), { once: true });
  fireEvent.click(prepare);
  expect(readCreatorBundle(guildId, false)).toBeNull();
  expect(readCreatorBundle('500000000000000002', true)).toBeNull();
  team.unmount();
  render(<ContentBundlesView guildId={guildId} csrfToken={null} isFixture />);
  expect(screen.getByRole('heading', { name: 'Start a bundle from this post' })).toBeVisible();
  expect(screen.getByLabelText('Title')).toHaveValue('');
  fireEvent.click(screen.getByRole('button', { name: 'Use as primary link' }));
  expect(screen.getByLabelText('Title')).toHaveValue('New studio tour');
  expect(within(screen.getByRole('group', { name: 'Link 1' })).getByLabelText('Content URL')).toHaveValue('https://www.youtube.com/watch?v=NewTour2026');
  expect(readCreatorBundle(guildId, true)).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
});

it('does not replace a different creator post waiting for bundle review', async () => {
  expect(queueCreatorBundle(guildId, true, { title: 'Previously staged', platform: 'tiktok', url: 'https://www.tiktok.com/@studio/video/123' })).toBe(true);
  render(<CreatorTeamsView guildId={guildId} csrfToken={null} fixture />);
  fireEvent.click(await screen.findByRole('button', { name: 'Studio desk' }));
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
  fireEvent.click(await screen.findByRole('link', { name: 'Prepare Content Bundle' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Another post is waiting in Content Bundles.');
  expect(readCreatorBundle(guildId, true)?.title).toBe('Previously staged');
});
