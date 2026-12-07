// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MemberPerksView } from '@/components/MemberPerksView';
import { MemberPerkClaimPage } from '@/components/MemberPerkClaimPage';

const guildId = '190000000000000001';
const reward = 'https://example.org/private-reward?code=private-fixture';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('previews the exact first-time member card without revealing rewards or making requests, and reopens an archived perk intentionally', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  render(<MemberPerksView guildId={guildId} csrfToken={null} fixture />);
  fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'New reward' } });
  fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'First access for members.' } });
  fireEvent.change(screen.getByLabelText('Private reward link'), { target: { value: reward } });
  fireEvent.click(screen.getByRole('button', { name: 'Preview draft' }));
  const preview = await screen.findByRole('dialog', { name: 'Member view' });
  expect(within(preview).getByText('First access for members.')).toBeVisible();
  expect(within(preview).getByRole('button', { name: 'Claim perk' })).toBeDisabled();
  expect(preview).not.toHaveTextContent('private-fixture');
  expect(within(preview).queryByRole('link')).not.toBeInTheDocument();
  fireEvent.keyDown(preview, { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: 'Create perk' }));
  expect(await screen.findByRole('heading', { name: 'New reward' })).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: 'Close New reward' }));
  const confirm = await screen.findByRole('alertdialog', { name: 'Close New reward?' });
  fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('button', { name: 'Close New reward' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Close New reward' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm close' }));
  expect(await screen.findByText('No active perks yet.')).toBeVisible();
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Archive' }), { button: 0 });
  fireEvent.click(await screen.findByRole('button', { name: 'Preview New reward' }));
  const archived = await screen.findByRole('dialog', { name: 'Member view' });
  expect(within(archived).getByText('This perk is no longer accepting claims.')).toBeVisible();
  fireEvent.keyDown(archived, { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: 'Reopen New reward' }));
  expect(await screen.findByText(/original claim link will work again/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm reopen' }));
  expect(await screen.findByText('No archived perks on this page.')).toBeVisible();
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Active' }), { button: 0 });
  expect(await screen.findByRole('heading', { name: 'New reward' })).toBeVisible();
  expect(fetcher).not.toHaveBeenCalled();
});

it('keeps the real public member claim path active and separates full offers from returning claimants', async () => {
  const fetcher = vi.fn(async (_path, options?: RequestInit) => options?.method === 'POST'
    ? Response.json({ rewardUrl: reward })
    : Response.json({ csrfToken: 'fixture', perk: { title: 'New reward', description: 'First access for members.',
      eligible: true, claimed: true, status: 'full' } }));
  vi.stubGlobal('fetch', fetcher);
  render(<MemberPerkClaimPage guildId={guildId} perkId={'a'.repeat(32)} />);
  expect(await screen.findByText('First access for members.')).toBeVisible();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show reward link' }));
  expect(await screen.findByRole('link', { name: 'Open reward on example.org' })).toHaveAttribute('href', reward);
  expect(fetcher.mock.calls[1][1]).toMatchObject({ method: 'POST', headers: { 'X-CSRF-Token': 'fixture' } });
});
