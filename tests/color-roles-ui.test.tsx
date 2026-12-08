// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FanSubscriptionsView, RolePanelsView } from '../src/components/RolePanelsView';
import { buildDashboardPath, parseDashboardUrl } from '../src/lib/routing';

const guild = '123456789012345678';
const storageKey = `intendant:fixture:color-roles:${guild}`;
const createdRolesKey = `intendant:fixture:color-roles:created:${guild}`;
const gatewayKey = `intendant:fixture:color-roles:gateway:${guild}`;

afterEach(() => {
  cleanup();
  localStorage.removeItem(storageKey);
  localStorage.removeItem(createdRolesKey);
  localStorage.removeItem(gatewayKey);
});

it('roundtrips Role Panels Color Roles deep links cleanly', () => {
  expect(parseDashboardUrl(`/app/servers/${guild}/role-panels/color-roles`)).toMatchObject({
    kind: 'server',
    guildId: guild,
    tab: 'role-panels',
    query: { panelTab: 'color-roles' },
  });
  expect(parseDashboardUrl(`/app/servers/${guild}/role-panels`, '?panelTab=color-roles')).toMatchObject({
    kind: 'server',
    guildId: guild,
    tab: 'role-panels',
    query: { panelTab: 'color-roles' },
  });
  expect(
    buildDashboardPath({
      guildId: guild,
      tab: 'role-panels',
      query: { panelTab: 'color-roles' },
    }),
  ).toBe(`/app/servers/${guild}/role-panels?panelTab=color-roles`);
});

it('keeps Role panels and Fan subscriptions working alongside Color roles', () => {
  HTMLElement.prototype.scrollIntoView ??= vi.fn();
  const fan = render(<FanSubscriptionsView guildId={guild} csrfToken={null} fixture />);
  expect(screen.queryByRole('tab', { name: 'Color roles' })).not.toBeInTheDocument();
  fan.unmount();

  render(<RolePanelsView guildId={guild} csrfToken={null} fixture />);
  expect(screen.getByRole('tab', { name: 'Role panels' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('tab', { name: 'Color roles' })).toBeVisible();
});

it('builds, reorders, previews phone width, creates checked preset roles, and warns on Gateway reaction readiness', async () => {
  HTMLElement.prototype.scrollIntoView ??= vi.fn();
  render(<RolePanelsView guildId={guild} csrfToken={null} fixture panelTab="color-roles" />);

  expect(await screen.findByLabelText('Add existing Discord roles')).toBeVisible();

  // Blocked role (Moderator) stays disabled and explains why
  expect(screen.getByText(/Above Intendant’s highest role/)).toBeVisible();
  const modRow = screen.getByText('Moderator').closest('div')!.parentElement!.parentElement!;
  expect(within(modRow).getByRole('button', { name: 'Blocked' })).toBeDisabled();

  // Honest gradient & no-color labels are shown
  expect(screen.getByText(/#A855F7 · Gradient role \(base color previewed\)/i)).toBeVisible();
  expect(screen.getByText(/No color \(Discord default\)/i)).toBeVisible();

  const addFor = (roleName: string) => {
    const row = screen.getByText(roleName).closest('div')!.parentElement!.parentElement!;
    fireEvent.click(within(row).getByRole('button', { name: 'Add' }));
  };
  addFor('Ruby');
  addFor('Amber');

  // Reordering moves Ruby down in panel list without touching Discord roles
  fireEvent.click(screen.getByRole('button', { name: 'Move Ruby down' }));
  const orderInputs = screen.getAllByLabelText(/^Label for /) as HTMLInputElement[];
  expect(orderInputs.map((i) => i.value)).toEqual(['Amber', 'Ruby']);

  fireEvent.click(screen.getByRole('button', { name: 'Reset to Discord order' }));
  await screen.findByText(/Discord roles themselves were not moved/i);

  // Preset role creator dialog: detects conflict, allows unchecking, creates only after explicit confirmation
  fireEvent.click(screen.getByRole('button', { name: 'Create preset color roles' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Create color roles' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Jewel' }));
  expect(dialog.getByText(/Conflicts with existing @Ruby/)).toBeVisible();
  expect(dialog.getByRole('button', { name: /Preview 8 roles/i })).toBeDisabled();

  // Uncheck conflicting Ruby row, preview, then explicitly create 7 roles
  fireEvent.click(dialog.getByRole('checkbox', { name: 'Include Ruby' }));
  fireEvent.click(dialog.getByRole('button', { name: /Preview 7 roles/i }));
  fireEvent.click(dialog.getByRole('button', { name: /Create 7 roles in Discord/i }));

  await screen.findByText(/Created 7 synthetic color roles/i);

  // Phone width toggle and live simulation in preview
  fireEvent.click(screen.getByRole('button', { name: 'Phone width' }));
  fireEvent.click(screen.getByRole('button', { name: /2\. Amber/ }));
  expect(screen.getByText('Preview name: Member')).toBeVisible();

  // Emoji reactions mode shows External Gateway warning and disables publish action
  fireEvent.click(screen.getByRole('radio', { name: /Emoji reactions/i }));
  expect(await screen.findByText(/Buttons and Dropdown work without the Gateway/i)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Review & publish' }));
  const blockedDialog = within(await screen.findByRole('alertdialog', { name: 'Review color picker publication' }));
  expect(blockedDialog.getByRole('button', { name: 'Apply in fixture' })).toBeDisabled();
  fireEvent.click(blockedDialog.getByRole('button', { name: 'Back' }));

  // Switch back to Buttons, choose channel, save & apply fixture publish
  fireEvent.click(screen.getByRole('radio', { name: /Buttons/i }));
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Channel' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: '#color-roles' }));

  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await screen.findByText('Draft saved.');

  fireEvent.click(screen.getByRole('button', { name: 'Review & publish' }));
  const reviewDialog = within(await screen.findByRole('alertdialog', { name: 'Review color picker publication' }));
  fireEvent.click(reviewDialog.getByRole('button', { name: 'Apply in fixture' }));
  await screen.findByText(/Fixture preview published/i);

  const stored = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
  expect(stored[0]).toMatchObject({
    enabled: true,
    channelId: '910000000000000002',
    transportMode: 'buttons',
  });
  expect(stored[0].options.length).toBe(9);
});
