// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CampaignBriefsView } from '../src/components/CampaignBriefsView';
import { buildCampaignCalendar } from '../src/lib/campaign-calendar';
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
  expect(take).toBeDisabled();
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Discard changes' }));
  expect(take).toBeEnabled();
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

it('duplicates a saved brief independently after the existing dirty guard allows it', () => {
  expect(writeCampaignBrief(scope, fixture, null).status).toBe('saved');
  const onDirtyChange = vi.fn();
  const network = vi.fn();
  vi.stubGlobal('fetch', network);
  const view = render(<CampaignBriefsView {...scope} onDirtyChange={onDirtyChange} />);
  fireEvent.click(screen.getByRole('button', { name: /Launch Week/ }));
  fireEvent.change(screen.getByLabelText('Campaign title'), { target: { value: 'Unsaved title' } });
  const duplicate = screen.getByRole('button', { name: 'Duplicate brief' });
  fireEvent.click(duplicate);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Keep editing' }));
  expect(screen.getByLabelText('Campaign title')).toHaveValue('Unsaved title');
  expect(readCampaignBriefs(scope)).toEqual([fixture]);

  fireEvent.click(duplicate);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Discard edits' }));
  expect(screen.getByLabelText('Campaign title')).toHaveValue('Launch Week (copy)');
  expect(screen.getByLabelText('Target date (optional)')).toHaveValue('');
  expect(screen.getByLabelText('Private planning notes')).toHaveValue('');
  expect(screen.getByRole('checkbox', { name: 'Review message copy' })).not.toBeChecked();
  expect(screen.getByLabelText('Message copy')).toHaveValue(fixture.bundle.description);
  expect(within(screen.getByRole('group', { name: 'Content 1 (primary)' })).getByLabelText('Content URL')).toHaveValue(fixture.bundle.links[0].url);
  expect(onDirtyChange).toHaveBeenLastCalledWith(scope.guildId, true);
  expect(readCampaignBriefs(scope)).toEqual([fixture]);

  fireEvent.click(screen.getByRole('button', { name: 'Save brief' }));
  const saved = readCampaignBriefs(scope);
  expect(saved).toHaveLength(2);
  const [copy, original] = saved!;
  expect(original).toEqual(fixture);
  expect(copy.id).not.toBe(fixture.id);
  expect(copy.revision).toBe(1);
  expect(copy.format).toBe(fixture.format);
  expect(copy.bundle.links.map(({ id, ...link }, index) => {
    expect(id).not.toBe(fixture.bundle.links[index].id);
    return link;
  })).toEqual(fixture.bundle.links.map(({ platform, label, url }) => ({ platform, label, url })));
  expect(copy.bundle.primaryId).toBe(copy.bundle.links[0].id);
  view.unmount();
  render(<CampaignBriefsView {...scope} />);
  expect(screen.getByRole('button', { name: /Launch Week \(copy\)/ })).toBeInTheDocument();
  expect(network).not.toHaveBeenCalled();
});

it('uses an archived brief as a starting point and disallows duplication at the local brief cap', () => {
  const archived = { ...fixture, archived: true };
  expect(writeCampaignBrief(scope, archived, null).status).toBe('saved');
  const view = render(<CampaignBriefsView {...scope} />);
  fireEvent.click(screen.getByRole('button', { name: 'Archived' }));
  fireEvent.click(screen.getByRole('button', { name: /Launch Week/ }));
  expect(screen.getByLabelText('Campaign title')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Duplicate brief' }));
  expect(screen.getByLabelText('Campaign title')).toBeEnabled();
  expect(readCampaignBriefs(scope)).toEqual([archived]);
  view.unmount();

  for (let index = 0; index < 11; index += 1) {
    expect(writeCampaignBrief(scope, { ...fixture, id: 'campaign-' + index }, null).status).toBe('saved');
  }
  render(<CampaignBriefsView {...scope} />);
  fireEvent.click(screen.getByRole('button', { name: 'Archived' }));
  fireEvent.click(screen.getByRole('button', { name: /Launch Week/ }));
  expect(screen.getByRole('button', { name: 'Duplicate brief' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'New brief' })).toBeDisabled();
});

it('preserves local edits if the selected source changes before discard confirmation', () => {
  expect(writeCampaignBrief(scope, fixture, null).status).toBe('saved');
  render(<CampaignBriefsView {...scope} />);
  fireEvent.click(screen.getByRole('button', { name: /Launch Week/ }));
  fireEvent.change(screen.getByLabelText('Campaign title'), { target: { value: 'Unsaved title' } });
  fireEvent.click(screen.getByRole('button', { name: 'Duplicate brief' }));
  expect(writeCampaignBrief(scope, { ...fixture, notes: 'Changed in another tab' }, 1).status).toBe('saved');
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Discard edits' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Reopen the saved brief');
  expect(screen.getByLabelText('Campaign title')).toHaveValue('Unsaved title');
  expect(readCampaignBriefs(scope)).toHaveLength(1);
});

it('moves content with explicit controls, keeps the primary identity, and preserves editor order through save and handoff', () => {
  expect(writeCampaignBrief(scope, fixture, null).status).toBe('saved');
  const onDirtyChange = vi.fn();
  const first = render(<CampaignBriefsView {...scope} onDirtyChange={onDirtyChange} />);
  const open = () => fireEvent.click(screen.getByRole('button', { name: /Launch Week/ }));
  open();
  const firstUp = screen.getByRole('button', { name: 'Move up: content 1' });
  const down = screen.getByRole('button', { name: 'Move down: content 1' });
  expect(firstUp).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Move down: content 2' })).toBeDisabled();
  down.focus();
  fireEvent.click(down);
  const movedControl = screen.getByRole('button', { name: 'Move up: content 2' });
  expect(movedControl).toHaveFocus();
  expect(screen.getByText('Premiere moved to position 2 of 2.')).toBeInTheDocument();
  expect(within(screen.getByRole('group', { name: 'Content 2 (primary)' })).getByLabelText('Link label')).toHaveValue('Premiere');
  expect(onDirtyChange).toHaveBeenLastCalledWith(scope.guildId, true);
  expect(readCampaignBriefs(scope)).toEqual([fixture]);

  fireEvent.click(screen.getByRole('button', { name: 'Review draft' }));
  let preview = within(screen.getByRole('dialog'));
  expect(preview.getAllByRole('listitem').map(row => row.textContent)).toEqual([
    expect.stringContaining('Teaser'), expect.stringMatching(/Premiere.*primary/),
  ]);
  expect(preview.queryByRole('link', { name: 'Prepare Content Bundle' })).not.toBeInTheDocument();
  fireEvent.click(preview.getByRole('button', { name: 'Back to brief' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save brief' }));
  const expected = { ...fixture.bundle, links: [fixture.bundle.links[1], fixture.bundle.links[0]] };
  expect(readCampaignBriefs(scope)).toEqual([{ ...fixture, revision: 2, bundle: expected }]);
  expect(onDirtyChange).toHaveBeenLastCalledWith(scope.guildId, false);
  first.unmount();

  const mounted = render(<CampaignBriefsView {...scope} />);
  open();
  expect(within(screen.getByRole('group', { name: 'Content 2 (primary)' })).getByLabelText('Link label')).toHaveValue('Premiere');
  fireEvent.click(screen.getByRole('button', { name: 'Review draft' }));
  preview = within(screen.getByRole('dialog'));
  const link = preview.getByRole('link', { name: 'Prepare Content Bundle' });
  const preventNavigation = (event: MouseEvent) => { if (event.target === link) event.preventDefault(); };
  document.addEventListener('click', preventNavigation);
  fireEvent.click(link);
  document.removeEventListener('click', preventNavigation);
  expect(readCampaignBundle(scope)).toEqual(expected);
  mounted.unmount();

  render(<ContentBundlesView {...scope} csrfToken={null} />);
  fireEvent.click(screen.getByRole('button', { name: 'Use campaign draft' }));
  expect(within(screen.getByRole('group', { name: 'Link 1' })).getByLabelText('Content URL')).toHaveValue(fixture.bundle.links[1].url);
  expect(within(screen.getByRole('group', { name: 'Link 2' })).getByLabelText('Content URL')).toHaveValue(fixture.bundle.links[0].url);
});

it('groups the saved agenda by browser-local date, updates on focus, and preserves a dirty edit', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2028, 1, 29, 23, 55));
  try {
    const create = (id: string, title: string, launchDate: string, archived = false) =>
      writeCampaignBrief(scope, { ...fixture, id, launchDate, archived, bundle: { ...fixture.bundle, title } }, null);
    create('later', 'Second upcoming', '2028-03-06');
    create('tomorrow', 'First upcoming', '2028-03-01');
    create('past', 'Recent deadline', '2028-02-28');
    create('today', 'Leap Day launch', '2028-02-29');
    create('undated', 'Unscheduled launch', '');
    create('archive', 'Old archive', '2028-02-27', true);
    const before = localStorage.getItem(campaignBriefsKey(scope)!);
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    render(<CampaignBriefsView {...scope} />);
    expect(within(screen.getByRole('region', { name: /Overdue/ })).getByText('Recent deadline')).toBeInTheDocument();
    const upcoming = within(screen.getByRole('region', { name: /Upcoming/ }));
    expect(upcoming.getAllByRole('button').map(button => button.textContent)).toEqual([
      expect.stringContaining('First upcoming'), expect.stringContaining('Second upcoming'),
    ]);
    expect(screen.getByRole('button', { name: /Leap Day launch/ }).querySelector('time')).toHaveAttribute('datetime', '2028-02-29');
    expect(screen.queryByRole('button', { name: /Old archive/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.queryByRole('button', { name: /First upcoming/ })).not.toBeInTheDocument();
    vi.setSystemTime(new Date(2028, 2, 1, 0, 5));
    fireEvent(window, new Event('focus'));
    expect(screen.getByRole('button', { name: /First upcoming/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Leap Day launch/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Campaign title'), { target: { value: 'Unsaved idea' } });
    fireEvent.click(screen.getByRole('button', { name: /First upcoming/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText('Campaign title')).toHaveValue('Unsaved idea');
    fireEvent.click(screen.getByRole('button', { name: 'No target date' }));
    expect(screen.getByRole('button', { name: /Unscheduled launch/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Archived' }));
    expect(screen.getByRole('button', { name: /Old archive/ })).toBeInTheDocument();
    expect(localStorage.getItem(campaignBriefsKey(scope)!)).toBe(before);
    expect(network).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

it('browses months independently from the agenda and downloads only saved dated briefs in that month', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2028, 1, 29, 13));
  try {
    const add = (id: string, launchDate: string, title: string, archived = false) =>
      writeCampaignBrief(scope, { ...fixture, id, launchDate, archived, bundle: { ...fixture.bundle, title } }, null);
    add('leap', '2028-02-29', 'Leap, release; edition');
    add('spring', '2028-03-01', 'Spring release');
    add('undated', '', 'Undated release');
    add('archived', '2028-02-22', 'Archived release', true);
    const before = localStorage.getItem(campaignBriefsKey(scope)!);
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    render(<CampaignBriefsView {...scope} />);
    fireEvent.click(screen.getByRole('button', { name: 'Month' }));
    expect(screen.getByRole('heading', { name: 'February 2028' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Spring release/ })).not.toBeInTheDocument();
    const download = screen.getByRole('link', { name: 'Download month (.ics)' });
    expect(download).toHaveAttribute('download', 'intendant-campaigns-2028-02.ics');
    const payload = decodeURIComponent(download.getAttribute('href')!.split(',')[1]);
    expect(payload).toContain('DTSTART;VALUE=DATE:20280229\r\n');
    expect(payload).toContain('SUMMARY:Leap\\, release\\; edition\r\n');
    for (const omitted of ['Spring release', 'Undated release', 'Archived release', fixture.notes, fixture.bundle.description, 'youtu.be', scope.guildId, scope.accountId]) {
      expect(payload).not.toContain(omitted);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('heading', { name: 'March 2028' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Campaign title'), { target: { value: 'Unsaved title' } });
    fireEvent.click(screen.getByRole('button', { name: /Spring release/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText('Campaign title')).toHaveValue('Unsaved title');
    fireEvent.click(screen.getByRole('button', { name: 'This month' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByText('No active briefs have a target date this month.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Download month (.ics)' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Agenda' }));
    expect(screen.getByRole('button', { name: /Undated release/ })).toBeInTheDocument();
    expect(localStorage.getItem(campaignBriefsKey(scope)!)).toBe(before);
    expect(network).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

it('folds calendar lines on UTF-8 byte boundaries and escapes event-text injection', () => {
  const title = String.fromCodePoint(0x1f980).repeat(35) + '\r\nEND:VEVENT\uD800';
  const calendar = buildCampaignCalendar([{ ...fixture, bundle: { ...fixture.bundle, title } }], new Date('2028-03-01T04:05:06.700Z'));
  expect(calendar).toContain('DTSTAMP:20280301T040506Z');
  expect(calendar.match(/^END:VEVENT\r$/gm)).toHaveLength(1);
  expect(calendar.replace(/\r\n /g, '')).toContain('SUMMARY:' + title.slice(0, 70) + '\\nEND:VEVENT' + String.fromCharCode(0xfffd));
  expect(calendar.split('\r\n').every(line => new TextEncoder().encode(line).length <= 75)).toBe(true);
});
