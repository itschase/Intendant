// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CreatorTeamsView } from '../src/components/CreatorTeamsView';
import { CreatorTeamPortal } from '../src/components/CreatorTeamPortal';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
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
