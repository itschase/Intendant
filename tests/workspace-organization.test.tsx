// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '@/App';
import { FixturePreviewAdapter } from '@/fixture/fixture-adapter';
import { workspaceShortcutKey } from '@/lib/workspace-shortcuts';
import { hiddenForPreset, visibleWorkspaceGroups } from '@/lib/workspace-layout';

const guildId = '100000000000000001';
const overview = '/app/servers/' + guildId + '/overview';
beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn(query => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.history.replaceState({}, '', overview);
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });

it('preserves core destinations and active hidden workspaces, without duplicating pins', () => {
  const hidden = hiddenForPreset('creators');
  expect(hidden).toContain('server-operations');
  expect(hidden).not.toContain('issues');
  const visible = visibleWorkspaceGroups({ hidden, pinned: ['launch-desk'] }, 'server-operations').flatMap(group => group.items.map(x => x.id));
  expect(visible).toContain('server-operations');
  expect(visible).not.toContain('launch-desk');
});

it('saves a layout and ordered pins, keeps hidden workspaces discoverable, and restores on reload', async () => {
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const tree = render(<App adapter={adapter} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Customize sidebar' }, { timeout: 5000 }));
  const dialog = within(screen.getByRole('dialog', { name: 'Customize sidebar' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Publishing', exact: true }));
  fireEvent.change(dialog.getByRole('searchbox', { name: 'Find a sidebar item' }), { target: { value: 'Launch Desk' } });
  expect(dialog.queryByRole('button', { name: 'Pin Creator Hub', exact: true })).toBeNull();
  fireEvent.click(dialog.getByRole('button', { name: 'Pin Launch Desk', exact: true }));
  fireEvent.change(dialog.getByRole('searchbox', { name: 'Find a sidebar item' }), { target: { value: 'Creators' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Pin Creator Hub', exact: true }));
  fireEvent.click(dialog.getByRole('button', { name: 'Move Creator Hub up' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Save sidebar' }));
  const sidebar = within(document.querySelector('[data-sidebar="sidebar"]') as HTMLElement);
  expect(within(sidebar.getByRole('list', { name: 'Pinned workspaces' })).getAllByRole('button').map(x => x.textContent)).toEqual(['Creator Hub','Launch Desk']);
  expect(sidebar.queryByRole('button', { name: 'Role Panels', exact: true })).toBeNull();
  expect(sidebar.getByRole('button', { name: 'Diagnostics', exact: true })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Find workspace or server' }));
  const finder = within(screen.getByRole('dialog', { name: 'Find a workspace or server' }));
  fireEvent.change(finder.getByRole('combobox'), { target: { value: 'Role Panels' } });
  fireEvent.keyDown(finder.getByRole('combobox'), { key: 'Enter' });
  expect(await screen.findByRole('heading', { name: 'Role Panels', exact: true }, { timeout: 5000 })).toBeVisible();
  expect(sidebar.getByRole('button', { name: 'Role Panels', exact: true })).toHaveAttribute('aria-current', 'page');
  tree.unmount();
  window.history.replaceState({}, '', overview);
  render(<App adapter={adapter} />);
  const pins = await screen.findByRole('list', { name: 'Pinned workspaces' }, { timeout: 5000 });
  expect(within(pins).getAllByRole('button').map(x => x.textContent)).toEqual(['Creator Hub','Launch Desk']);
});

it('stores preferences separately for account, server, and fixture mode', () => {
  const a = { accountId: '100000000000000123', guildId, fixture: true };
  expect(new Set([workspaceShortcutKey(a), workspaceShortcutKey({ ...a, fixture: false }),
    workspaceShortcutKey({ ...a, guildId: '100000000000000124' }), workspaceShortcutKey({ ...a, accountId: '100000000000000125' })]).size).toBe(4);
});

it('opens source problems from Creator Hub as a canonical route and retains the filter', async () => {
  window.history.replaceState({}, '', '/app/servers/' + guildId + '/creator-hub');
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  render(<App adapter={adapter} />);
  await screen.findByRole('heading', { name: 'Creator Hub', exact: true }, { timeout: 5000 });
  fireEvent.keyDown(screen.getByRole('button', { name: 'Related workspaces' }), { key: 'Enter' });
  const target = await screen.findByRole('menuitem', { name: 'Review source problems' });
  expect(target).toHaveAttribute('href', '/app/servers/' + guildId + '/creator-sources?view=attention');
  fireEvent.click(target);
  const attention = await screen.findByRole('button', { name: /Needs attention/ }, { timeout: 5000 });
  expect(attention).toHaveAttribute('aria-pressed', 'true');
  expect(window.location.search).toBe('?view=attention');
  fireEvent.click(screen.getByRole('button', { name: /All sources/ }));
  expect(window.location.search).toBe('');
});

it('opens conflict review from Launch Desk without loading schedules until requested', async () => {
  window.history.replaceState({}, '', '/app/servers/' + guildId + '/launch-desk');
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const load = vi.spyOn(adapter, 'getEmbedsWorkspace');
  render(<App adapter={adapter} />);
  await screen.findByRole('heading', { name: 'Launch Desk' }, { timeout: 5000 });
  fireEvent.keyDown(screen.getByRole('button', { name: 'Related workspaces' }), { key: 'Enter' });
  const target = await screen.findByRole('menuitem', { name: 'Check schedule conflicts' });
  expect(target).toHaveAttribute('href', '/app/servers/' + guildId + '/publishing-calendar?calendar=conflicts');
  fireEvent.click(target);
  fireEvent.click(await screen.findByRole('button', { name: 'Load schedules' }, { timeout: 5000 }));
  expect(await screen.findByRole('heading', { name: 'Schedule conflicts' })).toBeVisible();
  expect(window.location.search).toBe('?calendar=conflicts');
  expect(load).toHaveBeenCalledExactlyOnceWith(guildId);
});
