// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CampaignBriefsView } from '../src/components/CampaignBriefsView';
import { ContentBundlesView } from '../src/components/ContentBundlesView';
import {
  campaignBriefsKey, deleteArchivedCampaignBrief, parseCampaignBrief, queueCampaignBundle, readCampaignBriefs, readCampaignBundle, writeCampaignBrief,
  type CampaignBrief,
} from '../src/lib/campaign-briefs';

const scope = { guildId: '450000000000000001', accountId: '450000000000009901', isFixture: true };
const fixture: CampaignBrief = {
  id: 'campaign', revision: 1, format: 'series', launchDate: '2028-02-29', notes: 'Do not publish this note',
  checks: ['copy'], archived: false,
  bundle: { title: 'Launch Week', description: 'Watch the premiere', primaryId: 'yt', links: [
    { id: 'yt', platform: 'youtube', label: 'Premiere', url: 'https://youtu.be/first' },
    { id: 'ig', platform: 'instagram', label: 'Teaser', url: 'https://www.instagram.com/reel/second/' },
  ] },
};

afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); vi.unstubAllGlobals(); });

it('scopes saved work to the account, guild and mode and does not overwrite stale revisions or silently erase corrupt data', () => {
  expect(writeCampaignBrief(scope, fixture, null).status).toBe('saved');
  expect(readCampaignBriefs(scope)).toEqual([fixture]);
  expect(readCampaignBriefs({ ...scope, accountId: '450000000000009902' })).toEqual([]);
  expect(readCampaignBriefs({ ...scope, guildId: '450000000000000002' })).toEqual([]);
  expect(readCampaignBriefs({ ...scope, isFixture: false })).toEqual([]);
  expect(writeCampaignBrief(scope, { ...fixture, notes: 'Newer' }, 1).status).toBe('saved');
  expect(writeCampaignBrief(scope, { ...fixture, notes: 'Older' }, 1).status).toBe('conflict');
  expect(deleteArchivedCampaignBrief(scope, fixture.id, 2)).toBeNull();
  const key = campaignBriefsKey(scope)!;
  localStorage.setItem(key, '{old bytes');
  expect(readCampaignBriefs(scope)).toBeNull();
  expect(writeCampaignBrief(scope, fixture, null).status).toBe('unavailable');
  expect(localStorage.getItem(key)).toBe('{old bytes');
});

it('rejects invalid dates and unsafe URLs and keeps only one scoped, expiring campaign handoff', () => {
  expect(parseCampaignBrief({ ...fixture, launchDate: '2027-02-29' })).toBeNull();
  expect(parseCampaignBrief({ ...fixture, bundle: { ...fixture.bundle, links: [
    { id: 'bad', platform: 'other', label: 'First', url: 'https://discord.com/api/webhooks/123/example' }, fixture.bundle.links[0],
  ] } })).toBeNull();
  expect(queueCampaignBundle(scope, fixture.bundle)).toBe(true);
  expect(queueCampaignBundle(scope, { ...fixture.bundle, title: 'Other brief' })).toBe(false);
  expect(readCampaignBundle({ ...scope, accountId: '450000000000009902' })).toBeNull();
  expect(readCampaignBundle(scope)).toEqual(fixture.bundle);
  const time = Date.now();
  vi.spyOn(Date, 'now').mockReturnValue(time + 31 * 60_000);
  try { expect(readCampaignBundle(scope)).toBeNull(); } finally { vi.restoreAllMocks(); }
});

it('saves an incomplete brief, reopens after reload, and archives, restores or removes only after explicit action', () => {
  const first = render(<CampaignBriefsView {...scope} />);
  fireEvent.change(screen.getByLabelText('Campaign title'), { target: { value: 'Start planning' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save brief' }));
  expect(screen.getByRole('status')).toHaveTextContent('Brief saved');
  fireEvent.click(screen.getByRole('button', { name: 'Review draft' }));
  expect(within(screen.getByRole('dialog')).getByText(/needs two to six distinct links/)).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Prepare Content Bundle' })).not.toBeInTheDocument();
  first.unmount();
  render(<CampaignBriefsView {...scope} />);
  fireEvent.click(screen.getByRole('button', { name: /Start planning/ }));
  expect(screen.getByLabelText('Campaign title')).toHaveValue('Start planning');
  fireEvent.change(screen.getByLabelText('Private planning notes'), { target: { value: 'Pending edit' } });
  fireEvent.click(screen.getByRole('button', { name: 'New brief' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Keep editing' }));
  expect(screen.getByLabelText('Private planning notes')).toHaveValue('Pending edit');
  fireEvent.click(screen.getByRole('button', { name: 'Save brief' }));
  fireEvent.click(screen.getByRole('button', { name: 'Archive brief' }));
  expect(screen.getByLabelText('Private planning notes')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Restore brief' }));
  expect(screen.getByLabelText('Private planning notes')).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Archive brief' }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete archived brief' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete brief' }));
  expect(readCampaignBriefs(scope)).toEqual([]);
});

it('stages exactly the reviewed bundle and preserves receiving edits until the operator accepts it', () => {
  const network = vi.fn();
  vi.stubGlobal('fetch', network);
  expect(writeCampaignBrief(scope, fixture, null).status).toBe('saved');
  const first = render(<CampaignBriefsView {...scope} />);
  fireEvent.click(screen.getByRole('button', { name: /Launch Week/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Review draft' }));
  const review = screen.getByRole('dialog');
  expect(within(review).getByRole('link', { name: 'Premiere' }).closest('li')).toHaveTextContent(/YouTube .*primary/);
  expect(within(review).queryByText(fixture.notes)).not.toBeInTheDocument();
  const link = within(review).getByRole('link', { name: 'Prepare Content Bundle' });
  expect(link).toHaveAttribute('href', expect.stringContaining(scope.guildId));
  const preventNavigation = (event: MouseEvent) => { if (event.target === link) event.preventDefault(); };
  document.addEventListener('click', preventNavigation);
  fireEvent.click(link);
  document.removeEventListener('click', preventNavigation);
  expect(readCampaignBundle(scope)).toEqual(fixture.bundle);
  first.unmount();

  render(<ContentBundlesView {...scope} csrfToken={null} />);
  const take = screen.getByRole('button', { name: 'Use campaign draft' });
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Do not replace' } });
  expect(take).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'New bundle' }));
  fireEvent.click(take);
  expect(screen.getByLabelText('Title')).toHaveValue(fixture.bundle.title);
  expect(screen.getByLabelText('Description')).toHaveValue(fixture.bundle.description);
  expect(within(screen.getByRole('group', { name: 'Link 2' })).getByLabelText('Content URL')).toHaveValue(fixture.bundle.links[1].url);
  expect(readCampaignBundle(scope)).toBeNull();
  expect(readCampaignBriefs(scope)).toEqual([fixture]);
  expect(network).not.toHaveBeenCalled();
});

it('reports dirty edits and warns before leaving until the brief is saved or unmounted', () => {
  const onDirtyChange = vi.fn();
  const view = render(<CampaignBriefsView {...scope} onDirtyChange={onDirtyChange} />);
  expect(onDirtyChange).toHaveBeenLastCalledWith(scope.guildId, false);
  fireEvent.change(screen.getByLabelText('Campaign title'), { target: { value: 'Pending' } });
  expect(onDirtyChange).toHaveBeenLastCalledWith(scope.guildId, true);
  const leaving = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  expect(leaving()).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Save brief' }));
  expect(onDirtyChange).toHaveBeenLastCalledWith(scope.guildId, false);
  expect(leaving()).toBe(true);
  fireEvent.change(screen.getByLabelText('Campaign title'), { target: { value: 'Still pending' } });
  expect(onDirtyChange).toHaveBeenLastCalledWith(scope.guildId, true);
  view.unmount();
  expect(onDirtyChange).toHaveBeenLastCalledWith(scope.guildId, false);
  expect(leaving()).toBe(true);
});
