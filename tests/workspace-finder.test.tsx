// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkspaceFinder } from '../src/components/WorkspaceFinder';
import App from '../src/App';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { FIXTURE_GUILDS } from '../src/fixture/fixture-data';
import type { NavTab } from '../shared/types';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState({}, '', '/'); });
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
  const editor = await screen.findByRole('textbox', { name: 'Message content above embeds' });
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
