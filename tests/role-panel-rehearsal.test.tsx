/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { RolePanelsView, FanSubscriptionsView } from '../src/components/RolePanelsView';
import { rehearseRolePanel } from '../src/lib/role-panel-rehearsal';
import type { RolePanelSettings } from '../shared/role-panels';

const guild = '190000000000000001';
const first = '920000000000000001', second = '920000000000000002', required = '920000000000000003';
const common: RolePanelSettings = {
  channelId: '910000000000000001', title: 'Choose your events', description: 'Join the events that fit.',
  layout: 'buttons', mode: 'one', prerequisiteRoleId: required,
  options: [{ roleId: first, label: 'Premieres' }, { roleId: second, label: 'Game nights' }],
};
const storage = 'intendant:fixture:role-panels:' + guild;
const seed = (settings: RolePanelSettings) => {
  const saved = JSON.stringify([{ ...settings, id: 'a'.repeat(32), revision: 'b'.repeat(32), enabled: false, messageId: null }]);
  localStorage.setItem(storage, saved);
  return saved;
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });
Element.prototype.scrollIntoView ??= () => {};

it('uses the saved draft’s one-choice controls and protects roles with unverified grants', async () => {
  const saved = seed(common);
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  render(<RolePanelsView guildId={guild} fixture csrfToken={null} />);
  fireEvent.click(await screen.findByRole('button', { name: /Choose your events/ }));
  const preview = within(screen.getByRole('region', { name: 'Member rehearsal' }));
  expect(preview.getByText('Join the events that fit.')).toBeVisible();
  fireEvent.click(preview.getByRole('button', { name: 'Game nights' }));
  expect(preview.getByRole('status')).toHaveTextContent('You do not have the required role.');
  fireEvent.click(preview.getByRole('button', { name: 'Set example member' }));
  fireEvent.click(preview.getByRole('checkbox', { name: 'Has required role: Member' }));
  const holding = preview.getByRole('combobox', { name: 'Premieres holding' });
  fireEvent.keyDown(holding, { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name: 'Held, grant not verified for this panel' }), { key: 'Enter' });
  expect(preview.getByRole('status')).toHaveTextContent('Ask a server moderator to switch it.');
  fireEvent.keyDown(holding, { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name: 'Held, grant verified for this panel' }), { key: 'Enter' });
  expect(preview.getByRole('status')).toHaveTextContent(/Would addGame nightsWould removePremieres/);
  expect(localStorage.getItem(storage)).toBe(saved);
  expect(fetcher).not.toHaveBeenCalled();
});

it('allows multiple fan topics and an empty selection while keeping roles not verified by the panel', async () => {
  const saved = seed({ ...common, purpose: 'fan-subscriptions', layout: 'select', mode: 'many', prerequisiteRoleId: null });
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  render(<FanSubscriptionsView guildId={guild} fixture csrfToken={null} />);
  fireEvent.click(await screen.findByRole('button', { name: /Choose your events/ }));
  const preview = within(screen.getByRole('region', { name: 'Member rehearsal' }));
  fireEvent.click(preview.getByRole('button', { name: 'Choose alerts to follow' }));
  const dropdown = within(await screen.findByRole('dialog', { name: 'Role options' }));
  fireEvent.click(dropdown.getByRole('checkbox', { name: 'Premieres' }));
  fireEvent.click(dropdown.getByRole('checkbox', { name: 'Game nights' }));
  fireEvent.click(dropdown.getByRole('button', { name: 'Try selection' }));
  expect(preview.getByRole('status')).toHaveTextContent('Premieres, Game nights');
  fireEvent.click(preview.getByRole('button', { name: 'Set example member' }));
  fireEvent.keyDown(preview.getByRole('combobox', { name: 'Premieres holding' }), { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name: 'Held, grant not verified for this panel' }), { key: 'Enter' });
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
  fireEvent.click(preview.getByRole('button', { name: 'Choose alerts to follow' }));
  const reopened = within(await waitFor(() => {
    const dialog = screen.getByRole('dialog', { name: 'Role options' });
    expect(dialog).toHaveAttribute('data-state', 'open');
    return dialog;
  }));
  fireEvent.click(reopened.getByRole('checkbox', { name: 'Premieres' }));
  fireEvent.click(reopened.getByRole('checkbox', { name: 'Game nights' }));
  fireEvent.click(reopened.getByRole('button', { name: 'Try selection' }));
  expect(preview.getByRole('status')).toHaveTextContent(/Would keep \(grant not verified\)Premieres/);
  expect(preview.queryByText('Would add')).not.toBeInTheDocument();
  expect(localStorage.getItem(storage)).toBe(saved);
  expect(fetcher).not.toHaveBeenCalled();
});

it('rehearses an option-level gate separately from the panel requirement', async () => {
  const saved = seed({ ...common, prerequisiteRoleId: null, options: [
    { ...common.options[0], prerequisiteRoleId: required }, common.options[1],
  ] });
  render(<RolePanelsView guildId={guild} fixture csrfToken={null} />);
  fireEvent.click(await screen.findByRole('button', { name: /Choose your events/ }));
  const preview = within(screen.getByRole('region', { name: 'Member rehearsal' }));
  fireEvent.click(preview.getByRole('button', { name: 'Premieres' }));
  expect(preview.getByRole('status')).toHaveTextContent('required role for one of your choices');
  fireEvent.click(preview.getByRole('button', { name: 'Game nights' }));
  expect(preview.getByRole('status')).toHaveTextContent(/Would addGame nights/);
  fireEvent.click(preview.getByRole('button', { name: 'Set example member' }));
  fireEvent.click(preview.getByRole('checkbox', { name: 'Has choice requirement: Member' }));
  fireEvent.click(preview.getByRole('button', { name: 'Premieres' }));
  expect(preview.getByRole('status')).toHaveTextContent(/Would addPremieres/);
  expect(localStorage.getItem(storage)).toBe(saved);
});

it('does not predict a write when a selected role or verified previous grant is not assignable', () => {
  const base = { settings: common, choice: '1', holding: { [first]: 'panel' as const }, eligible: true };
  expect(rehearseRolePanel({ ...base, assignable: null })).toEqual({ status: 'blocked', reason: 'unverified' });
  expect(rehearseRolePanel({ ...base, assignable: new Set([first]) })).toEqual({ status: 'blocked', reason: 'unavailable' });
  expect(rehearseRolePanel({ ...base, assignable: new Set([second]) })).toEqual({ status: 'blocked', reason: 'unavailable' });
  expect(rehearseRolePanel({ ...base, assignable: new Set([first, second]) })).toEqual({
    status: 'planned', add: [second], remove: [first], keep: [],
  });
});
