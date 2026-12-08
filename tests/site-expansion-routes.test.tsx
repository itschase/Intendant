// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '@/App';
import { FixturePreviewAdapter } from '@/fixture/fixture-adapter';
import { WORKSPACES } from '@/lib/workspace-categories';
import { VALID_NAV_TABS, buildDashboardPath, parseDashboardUrl } from '@/lib/routing';
import { calendarRows, filterCalendar } from '@/lib/publishing-calendar';

const guildId = '100000000000000001';
const peerId = '200000000000000002';
const pathFor = (tab: 'launch-desk' | 'channel-directory' | 'publishing-calendar', id = guildId) => '/app/servers/' + id + '/' + tab;
beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
  vi.stubGlobal('matchMedia', vi.fn(query => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => { cleanup(); window.history.replaceState({}, '', '/'); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each(['launch-desk', 'channel-directory', 'publishing-calendar'] as const)('round trips the %s URL', tab => {
  const path = buildDashboardPath({ guildId, tab });
  expect(path).toBe(pathFor(tab));
  expect(parseDashboardUrl(path, '')).toMatchObject({ kind: 'server', tab, guildId });
});

it('separates due, missed and ended jobs without inventing recurring dates', async () => {
  const fixture = await new FixturePreviewAdapter('dual_operator', 'normal').getEmbedsWorkspace(guildId);
  const sample = fixture.scheduledJobs[0];
  const now = Date.parse('2026-12-08T01:00:00Z');
  fixture.scheduledJobs = [
    { ...sample, id: 'soon', status: 'scheduled', recurrence: 'weekly', nextRunAt: '2026-12-08T02:00:00Z' },
    { ...sample, id: 'outside', status: 'scheduled', nextRunAt: '2027-01-20T09:00:00Z' },
    { ...sample, id: 'late', status: 'scheduled', nextRunAt: '2026-12-08T00:00:00Z' },
    { ...sample, id: 'paused', status: 'paused' },
    { ...sample, id: 'bad', status: 'scheduled', nextRunAt: 'not a date' },
    { ...sample, id: 'ended', status: 'completed', lastRunAt: '2026-12-05T01:00:00Z' },
    { ...sample, id: 'other-server', guildId: peerId },
  ];
  const rows = calendarRows(fixture, now);
  expect(filterCalendar(rows, 'upcoming', 'week', '', now).map(row => row.id)).toEqual(['soon']);
  expect(filterCalendar(rows, 'upcoming', 'all', '', now).map(row => row.id)).toEqual(['soon', 'outside']);
  expect(filterCalendar(rows, 'attention', 'week', '', now).map(row => row.id)).toEqual(expect.arrayContaining(['late', 'paused', 'bad']));
  expect(filterCalendar(rows, 'history', 'all', '', now).map(row => row.id)).toEqual(['ended']);
  expect(rows).toHaveLength(6);
});

it('opens calendar by URL, waits for a user action, and shares the loaded schedules with Studio', async () => {
  window.history.replaceState({}, '', pathFor('publishing-calendar'));
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const fixture = await adapter.getEmbedsWorkspace(guildId);
  const nextRunAt = new Date(Date.now() + 86_400_000).toISOString();
  const original = fixture.scheduledJobs[0];
  const load = vi.spyOn(adapter, 'getEmbedsWorkspace').mockResolvedValue({
    ...fixture, scheduleDelivery: 'inactive',
    scheduledJobs: [{ ...original, channelName: 'release-test', status: 'scheduled', nextRunAt }],
  });
  render(<App adapter={adapter} />);
  expect(await screen.findByRole('heading', { name: 'Publishing Calendar' }, { timeout: 5000 })).toBeVisible();
  expect(load).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Load schedules' }));
  expect(await screen.findByText(/#release-test/)).toBeVisible();
  expect(screen.getByText(/Saved jobs will not run/)).toBeVisible();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search schedules' }), { target: { value: 'not-present' } });
  expect(screen.getByText('No matching schedules.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Open Studio schedules' }));
  await waitFor(() => expect(window.location.pathname + window.location.search).toBe('/app/servers/' + guildId + '/embeds?studio=scheduled'));
  expect(load).toHaveBeenCalledExactlyOnceWith(guildId);
});

it('does not reveal directory controls when the account cannot manage the target server', async () => {
  window.history.replaceState({}, '', pathFor('channel-directory', peerId));
  const adapter = new FixturePreviewAdapter('alder_owner', 'normal');
  const load = vi.spyOn(adapter, 'getGuildRoles');
  render(<App adapter={adapter} />);
  expect(await screen.findByText(/access revoked or missing|server access denied/i, {}, { timeout: 5000 })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Channel Directory' })).toBeNull();
  expect(load).not.toHaveBeenCalled();
});

it('keeps every routable workspace in one sidebar and Finder category', () => {
  const sidebarTabs = WORKSPACES.flatMap(group => group.items.map(item => item.id));
  expect([...sidebarTabs].sort()).toEqual([...VALID_NAV_TABS].sort());
});

it('opens a related workspace from a canonical link without leaving the dashboard shell', async () => {
  window.history.replaceState({}, '', pathFor('publishing-calendar'));
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  render(<App adapter={adapter} />);
  await screen.findByRole('heading', { name: 'Publishing Calendar' }, { timeout: 5000 });
  fireEvent.keyDown(screen.getByRole('button', { name: 'Related workspaces' }), { key: 'Enter' });
  const target = await screen.findByRole('menuitem', { name: 'Launch Desk' });
  expect(target).toHaveAttribute('href', pathFor('launch-desk'));
  fireEvent.click(target);
  expect(await screen.findByRole('heading', { name: 'Launch Desk' }, { timeout: 5000 })).toBeVisible();
  expect(window.location.pathname).toBe(pathFor('launch-desk'));
});

it('guards unsaved Launch Desk edits when following a related workspace link', async () => {
  window.history.replaceState({}, '', pathFor('launch-desk'));
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  render(<App adapter={adapter} />);
  fireEvent.click(await screen.findByRole('button', { name: 'New launch' }, { timeout: 5000 }));
  fireEvent.change(screen.getByLabelText('Launch name'), { target: { value: 'Unsaved launch' } });
  fireEvent.keyDown(screen.getByRole('button', { name: 'Related workspaces' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Publishing Calendar' }));
  expect(await screen.findByRole('alertdialog', { name: 'Leave Launch Desk?' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
  expect(screen.getByLabelText('Launch name')).toHaveValue('Unsaved launch');
  expect(window.location.pathname).toBe(pathFor('launch-desk'));
});

it('opens the exact saved schedule from the calendar and clears focus without another read', async () => {
  window.history.replaceState({}, '', pathFor('publishing-calendar'));
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const fixture = await adapter.getEmbedsWorkspace(guildId);
  const original = fixture.scheduledJobs[0];
  const load = vi.spyOn(adapter, 'getEmbedsWorkspace').mockResolvedValue({
    ...fixture, scheduleDelivery: 'active', scheduledJobs: [
      { ...original, id: 'chosen', channelName: 'release-target', status: 'scheduled', nextRunAt: new Date(Date.now() + 420000).toISOString() },
      { ...original, id: 'other', channelName: 'other-target', status: 'scheduled', nextRunAt: new Date(Date.now() + 480000).toISOString() },
    ],
  });
  render(<App adapter={adapter} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Load schedules' }, { timeout: 5000 }));
  await screen.findByText(/#release-target/);
  fireEvent.click(screen.getByRole('button', { name: 'Review conflicts' }));
  expect(await screen.findByText(/1 conflict group/)).toBeVisible();
  fireEvent.click(screen.getAllByRole('button', { name: /Review schedule:/ })[0]);
  await screen.findByRole('button', { name: 'Show all schedules' }, { timeout: 5000 });
  expect(window.location.search).toBe('?studio=scheduled&schedule=chosen');
  expect(screen.getByRole('article', { name: /release-target/ })).toBeVisible();
  expect(screen.queryByRole('article', { name: /other-target/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show all schedules' }));
  expect(await screen.findByRole('article', { name: /other-target/ })).toBeVisible();
  expect(load).toHaveBeenCalledExactlyOnceWith(guildId);
});

it('accepts schedule IDs only for the Scheduled section of Studio', () => {
  const path = '/app/servers/' + guildId + '/embeds';
  expect(parseDashboardUrl(path, '?studio=scheduled&schedule=job-123').query).toEqual({ studio: 'scheduled', schedule: 'job-123' });
  expect(parseDashboardUrl(path, '?studio=compose&schedule=job-123').query).toEqual({ studio: 'compose' });
  expect(parseDashboardUrl(path, '?studio=scheduled&schedule=foo%2Fbar').query).toEqual({ studio: 'scheduled' });
});

it('navigates a saved launch step to the exact Studio subsection without publishing', async () => {
  window.history.replaceState({}, '', pathFor('launch-desk'));
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const send = vi.spyOn(adapter, 'publishEmbedToDiscord');
  render(<App adapter={adapter} />);
  fireEvent.click(await screen.findByRole('button', { name: 'New launch' }, { timeout: 5000 }));
  fireEvent.change(screen.getByLabelText('Launch name'), { target: { value: 'Receipt review' } });
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Workspace for next step' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'Embed Studio' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add step' }));
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Section for step 1' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'Sent receipts' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save launch' }));
  fireEvent.click(screen.getByRole('button', { name: 'Open Embed Studio' }));
  expect(await screen.findByRole('region', { name: 'Publication history' }, { timeout: 5000 })).toBeVisible();
  expect(window.location.search).toBe('?studio=sent');
  expect(send).not.toHaveBeenCalled();
});
