// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkspaceFinder } from '../src/components/WorkspaceFinder';
import App from '../src/App';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { FIXTURE_GUILDS } from '../src/fixture/fixture-data';
import { changeWorkspaceShortcut, readWorkspaceShortcuts } from '../src/lib/workspace-shortcuts';
import type { NavTab } from '../shared/types';

afterEach(() => { cleanup(); window.localStorage.clear(); vi.unstubAllGlobals(); window.history.replaceState({}, '', '/'); });
const labels = { overview: 'Overview', announcements: 'Announcements', embeds: 'Embed Studio', issues: 'Diagnostics' } as Record<NavTab, string>;
function open(guildId: string | null = FIXTURE_GUILDS[0].id) {
  const tab = vi.fn();
  const guild = vi.fn();
  render(<WorkspaceFinder labels={labels} guilds={FIXTURE_GUILDS} guildId={guildId} activeTab="overview" onSelectTab={tab} onSelectGuild={guild} />);
  const trigger = screen.getByRole('button', { name: 'Find workspace or server' });
  return { tab, guild, trigger };
}

it('finds task aliases, selects through the existing navigation guard and exposes no results for an unrelated query', async () => {
  const { tab, guild, trigger } = open();
  fireEvent.click(trigger);
  const input = screen.getByRole('combobox');
  expect(input).toHaveFocus();
  fireEvent.change(input, { target: { value: 'zzz miss' } });
  expect(screen.getByRole('status')).toHaveTextContent('No matching');
  fireEvent.change(input, { target: { value: 'welcome' } });
  expect(screen.getByRole('option', { name: /announcements/i })).toHaveAttribute('aria-selected', 'true');
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(tab).toHaveBeenCalledOnce();
  expect(tab).toHaveBeenCalledWith('announcements', trigger);
  expect(guild).not.toHaveBeenCalled();
});
it('does not install a global shortcut and switches a known server from its search button', async () => {
  const { tab, guild, trigger } = open(null);
  const outside = document.createElement('textarea');
  document.body.appendChild(outside);
  fireEvent.keyDown(outside, { key: 'k', ctrlKey: true });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  outside.remove();
  await act(async () => { fireEvent.keyDown(window, { key: 'k', ctrlKey: true }); });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(trigger);
  const input = screen.getByRole('combobox');
  expect(screen.queryByRole('option', { name: /overview/i })).not.toBeInTheDocument();
  const target = FIXTURE_GUILDS[1];
  fireEvent.change(input, { target: { value: target.name } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(guild).toHaveBeenCalledWith(target.id, trigger);
  expect(tab).not.toHaveBeenCalled();
});

it('keeps an unsaved Studio draft when the operator cancels a jump in the dashboard', async () => {
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media, addEventListener: () => {}, removeEventListener: () => {} }));
  window.history.replaceState({}, '', '/app/servers/' + FIXTURE_GUILDS[0].id + '/embeds');
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  render(<App adapter={adapter} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add text' }, { timeout: 8000 }));
  const editor = await screen.findByRole('textbox', { name: 'Message text' }, { timeout: 3000 });
  fireEvent.change(editor, { target: { value: 'Do not lose this draft' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find workspace or server' }));
  const finder = screen.getByRole('combobox', { name: 'Search workspaces and servers' });
  fireEvent.change(finder, { target: { value: 'creator sources' } });
  fireEvent.keyDown(finder, { key: 'Enter' });
  const guard = await screen.findByRole('alertdialog', { name: 'Leave Embed Studio?' });
  expect(within(guard).getByText(/Creator Sources discards one unsaved draft/)).toBeVisible();
  fireEvent.click(within(guard).getByRole('button', { name: 'Keep editing' }));
  expect(editor).toHaveValue('Do not lose this draft');
  expect(window.location.pathname).toContain('/embeds');
});

it('pins the current workspace for this account and server, without changing navigation', () => {
  const tab = vi.fn();
  const guild = vi.fn();
  const accountId = '100000000000000101';
  const base = { labels, guilds: FIXTURE_GUILDS, accountId, onSelectTab: tab, onSelectGuild: guild, activeTab: 'embeds' as const };
  const view = render(<WorkspaceFinder {...base} guildId={FIXTURE_GUILDS[0].id} />);
  const reveal = () => fireEvent.click(screen.getByRole('button', { name: 'Find workspace or server' }));
  reveal();
  fireEvent.click(screen.getByRole('button', { name: 'Pin this workspace' }));
  expect(screen.getAllByRole('option')[0]).toHaveTextContent('Embed Studio');
  expect(screen.getAllByRole('option')[0]).toHaveTextContent('Pinned');
  expect(tab).not.toHaveBeenCalled();
  expect(guild).not.toHaveBeenCalled();
  view.rerender(<WorkspaceFinder {...base} guildId={FIXTURE_GUILDS[1].id} />);
  reveal();
  expect(screen.getByRole('button', { name: 'Pin this workspace' })).toBeInTheDocument();
  expect(screen.getAllByRole('option')[0]).toHaveTextContent('Overview');
  view.rerender(<WorkspaceFinder {...base} guildId={FIXTURE_GUILDS[0].id} />);
  reveal();
  expect(screen.getByRole('button', { name: 'Unpin this workspace' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Unpin this workspace' }));
  expect(screen.getAllByRole('option')[0]).toHaveTextContent('Overview');
});

it('does not leak shortcuts between logins or fixture and live mode', () => {
  const base = { labels, guilds: FIXTURE_GUILDS, guildId: FIXTURE_GUILDS[0].id, onSelectTab: vi.fn(), onSelectGuild: vi.fn(), activeTab: 'issues' as const };
  const accountId = '100000000000000101';
  const view = render(<WorkspaceFinder {...base} accountId={accountId} fixture />);
  const reveal = () => fireEvent.click(screen.getByRole('button', { name: 'Find workspace or server' }));
  reveal();
  fireEvent.click(screen.getByRole('button', { name: 'Pin this workspace' }));
  view.rerender(<WorkspaceFinder {...base} accountId={accountId} />);
  reveal();
  expect(screen.getByRole('button', { name: 'Pin this workspace' })).toBeInTheDocument();
  view.rerender(<WorkspaceFinder {...base} accountId="100000000000000102" fixture />);
  reveal();
  expect(screen.getByRole('button', { name: 'Pin this workspace' })).toBeInTheDocument();
});

it('keeps the five pinned workspaces and does not overwrite unreadable preferences', () => {
  const keys = { ...labels, social: 'Social Alerts', members: 'Members' } as Record<NavTab, string>;
  const key = 'workspace-shortcut-test';
  for (const id of ['overview', 'announcements', 'embeds', 'issues', 'social'] as const) {
    expect(changeWorkspaceShortcut(key, keys, id)).toContain(id);
  }
  expect(changeWorkspaceShortcut(key, keys, 'members')).toBe('full');
  expect(readWorkspaceShortcuts(key, keys)).toEqual(['social', 'issues', 'embeds', 'announcements', 'overview']);
  window.localStorage.setItem(key, '{unknown-preferences');
  expect(changeWorkspaceShortcut(key, keys, 'members')).toBeNull();
  expect(window.localStorage.getItem(key)).toBe('{unknown-preferences');
});

it('opens the exact Studio section by task without losing a composing draft', async () => {
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media, addEventListener: () => {}, removeEventListener: () => {} }));
  window.history.replaceState({}, '', '/app/servers/' + FIXTURE_GUILDS[0].id + '/embeds');
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  render(<App adapter={adapter} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add text' }, { timeout: 8000 }));
  const editor = await screen.findByRole('textbox', { name: 'Message text' }, { timeout: 3500 });
  fireEvent.change(editor, { target: { value: 'Keep this draft across Studio sections' } });
  const openFinder = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Find workspace or server' }));
    return screen.getByRole('combobox', { name: 'Search workspaces and servers' });
  };
  let finder = openFinder();
  fireEvent.change(finder, { target: { value: 'sent receipts' } });
  expect(screen.getByRole('option', { name: /sent receipts/i })).toHaveAttribute('aria-selected', 'true');
  fireEvent.keyDown(finder, { key: 'Enter' });
  expect(new URLSearchParams(window.location.search).get('studio')).toBe('sent');
  expect(screen.queryByRole('alertdialog', { name: 'Leave Embed Studio?' })).not.toBeInTheDocument();
  finder = openFinder();
  fireEvent.change(finder, { target: { value: 'compose a message' } });
  fireEvent.keyDown(finder, { key: 'Enter' });
  expect(await screen.findByRole('textbox', { name: 'Message text' })).toHaveValue('Keep this draft across Studio sections');
});

it('offers recently visited workspaces after pins and never records a canceled navigation', () => {
  const tab = vi.fn();
  const base = { labels, guilds: FIXTURE_GUILDS, guildId: FIXTURE_GUILDS[0].id, accountId: '100000000000000101', onSelectTab: tab, onSelectGuild: vi.fn() };
  const view = render(<WorkspaceFinder {...base} activeTab="embeds" />);
  const reveal = () => fireEvent.click(screen.getByRole('button', { name: 'Find workspace or server' }));
  reveal();
  fireEvent.click(screen.getByRole('button', { name: 'Pin this workspace' }));
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
  view.rerender(<WorkspaceFinder {...base} activeTab="announcements" />);
  view.rerender(<WorkspaceFinder {...base} activeTab="overview" />);
  reveal();
  const options = () => screen.getAllByRole('option');
  expect(options()[0]).toHaveTextContent('Embed StudioPinned');
  expect(options()[1]).toHaveTextContent('AnnouncementsRecent');

  fireEvent.click(screen.getByRole('option', { name: /Diagnostics/ }));
  expect(tab).toHaveBeenCalledWith('issues', expect.any(HTMLElement));
  // The app did not commit this navigation (e.g. Keep editing in a draft guard).
  reveal();
  expect(screen.getByRole('option', { name: /Diagnostics/ })).not.toHaveTextContent('Recent');
  fireEvent.click(screen.getByRole('button', { name: 'Clear recent' }));
  expect(screen.getByRole('option', { name: /Announcements/ })).not.toHaveTextContent('Recent');
  expect(options()[0]).toHaveTextContent('Pinned');
});

it('keeps workspace history scoped to server, account, and preview mode', () => {
  const base = { labels, guilds: FIXTURE_GUILDS, guildId: FIXTURE_GUILDS[0].id, accountId: '100000000000000101', fixture: true, onSelectTab: vi.fn(), onSelectGuild: vi.fn() };
  const view = render(<WorkspaceFinder {...base} activeTab="issues" />);
  view.rerender(<WorkspaceFinder {...base} activeTab="overview" />);
  const reveal = () => fireEvent.click(screen.getByRole('button', { name: 'Find workspace or server' }));
  reveal();
  expect(screen.getByRole('option', { name: /Diagnostics/ })).toHaveTextContent('Recent');
  for (const change of [{ guildId: FIXTURE_GUILDS[1].id }, { accountId: '100000000000000102' }, { fixture: false }]) {
    view.rerender(<WorkspaceFinder {...base} {...change} activeTab="overview" />);
    reveal();
    expect(screen.getByRole('option', { name: /Diagnostics/ })).not.toHaveTextContent('Recent');
    expect(screen.queryByRole('button', { name: 'Clear recent' })).not.toBeInTheDocument();
  }
});

it('filters by the sidebar categories and keeps keyboard selection on the visible result', () => {
  const { tab, trigger } = open();
  fireEvent.click(trigger);
  const input = screen.getByRole('combobox', { name: 'Search workspaces and servers' });
  const categories = screen.getByRole('group', { name: 'Browse by category' });
  const messages = within(categories).getByRole('button', { name: 'Messages' });
  fireEvent.click(messages);
  expect(messages).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getAllByRole('option')).toHaveLength(2);
  expect(screen.queryByRole('option', { name: /Diagnostics/ })).not.toBeInTheDocument();
  fireEvent.change(input, { target: { value: 'welcome' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(tab).toHaveBeenCalledWith('announcements', trigger);
  fireEvent.click(trigger);
  expect(within(screen.getByRole('group', { name: 'Browse by category' })).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
});

it('can reach a collapsed sidebar destination from Find and reveals its current section', async () => {
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media, addEventListener: () => {}, removeEventListener: () => {} }));
  window.history.replaceState({}, '', '/app/servers/' + FIXTURE_GUILDS[0].id + '/overview');
  render(<App adapter={new FixturePreviewAdapter('dual_operator', 'normal')} />);
  const messages = await screen.findByRole('button', { name: 'Messages' }, { timeout: 3000 });
  expect(messages).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(messages);
  expect(messages).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('button', { name: 'Announcements' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Find workspace or server' }));
  const categories = screen.getByRole('group', { name: 'Browse by category' });
  fireEvent.click(within(categories).getByRole('button', { name: 'Messages' }));
  fireEvent.click(screen.getByRole('option', { name: /Announcements/ }));
  expect(window.location.pathname).toContain('/announcements');
  expect(messages).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('button', { name: 'Announcements' })).toHaveAttribute('aria-current', 'page');
});


it('opens the owner of a managed message and preserves the dirty Studio guard', async () => {
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media, addEventListener: () => {}, removeEventListener: () => {} }));
  history.replaceState({}, '', '/app/servers/100000000000000001/embeds?studio=managed');
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const publish = vi.spyOn(adapter, 'publishEmbedToDiscord');
  render(<App adapter={adapter} />);
  expect(await screen.findByRole('heading', { name: 'Managed messages' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Compose' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Add text' }, { timeout: 8000 }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Message text' }), { target: { value: 'Keep this draft' } });
  fireEvent.click(screen.getByRole('button', { name: 'Managed' }));
  const open = screen.getByRole('button', { name: 'Open Creator Hub' });
  fireEvent.click(open);
  const dialog = await screen.findByRole('alertdialog', { name: 'Leave Embed Studio?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
  expect(location.search).toContain('studio=managed');
  fireEvent.click(open);
  fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Leave Embed Studio?' })).getByRole('button', { name: 'Leave and discard edits' }));
  await waitFor(() => expect(location.pathname).toBe('/app/servers/100000000000000001/creator-hub'));
  const related = screen.getByRole('button', { name: 'Related workspaces' });
  fireEvent.keyDown(related, { key: 'Enter' });
  const back = await screen.findByRole('menuitem', { name: 'Open managed messages' });
  expect(back).toHaveAttribute('href', '/app/servers/100000000000000001/embeds?studio=managed');
  expect(publish).not.toHaveBeenCalled();
});

it('can browse exact tasks and selects the channel check without reading Discord automatically', async () => {
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media, addEventListener: () => {}, removeEventListener: () => {} }));
  const guild = FIXTURE_GUILDS[0];
  history.replaceState({}, '', '/app/servers/' + guild.id + '/overview');
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const check = vi.spyOn(adapter, 'getGuildRoles');
  render(<App adapter={adapter} />);
  await screen.findByRole('heading', { name: guild.name }, { timeout: 8000 });
  fireEvent.click(screen.getByRole('button', { name: 'Find workspace or server' }));
  fireEvent.click(screen.getByRole('button', { name: 'Tasks' }));
  expect(screen.getByRole('option', { name: /Managed messages/ })).toBeVisible();
  expect(screen.queryByRole('option', { name: /DiagnosticsCurrent/ })).toBeNull();
  fireEvent.change(screen.getByRole('combobox', { name: 'Search workspaces and servers' }), { target: { value: 'allow embeds' } });
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search workspaces and servers' }), { key: 'Enter' });
  expect(await screen.findByRole('heading', { name: 'Channel Directory' }, { timeout: 8000 })).toBeVisible();
  expect(location.search).toBe('?check=canEmbed');
  expect(check).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Check channels' }));
  expect(await screen.findByRole('combobox', { name: 'Permission' })).toHaveTextContent('Use embeds');
  expect(check).toHaveBeenCalledExactlyOnceWith(guild.id);
});
