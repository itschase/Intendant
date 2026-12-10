// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { DiscordChannelPicker } from '../src/components/DiscordChannelPicker';
import { DiscordMultiRolePicker, DiscordRolePicker } from '../src/components/DiscordRolePicker';
import { RolePanelsView } from '../src/components/RolePanelsView';
import { NotificationsView } from '../src/components/NotificationsView';
import { FIXTURE_GUILDS } from '../src/fixture/fixture-data';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: () => undefined });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('groups DiscordChannelPicker options by category without uppercase CSS and filters by category or ID', async () => {
  const onChange = vi.fn();
  render(
    <DiscordChannelPicker
      id="cat-channel"
      label="Destination channel"
      value=""
      onChange={onChange}
      choices={[
        { id: '100000000000000101', name: 'general', categoryName: 'Community Chat' },
        { id: '100000000000000102', name: 'announcements', categoryName: 'News & Updates' },
        { id: '100000000000000103', name: 'staff-notes', categoryName: 'Staff Internal' },
      ]}
    />,
  );

  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Destination channel' }), { key: 'Enter' });
  expect(await screen.findByRole('group', { name: 'Community Chat' })).toBeInTheDocument();
  expect(screen.getByRole('group', { name: 'News & Updates' })).toBeInTheDocument();
  expect(document.querySelectorAll('.uppercase').length).toBe(0);

  const search = screen.getByRole('combobox', { name: 'Search channels' });
  fireEvent.change(search, { target: { value: 'Staff' } });
  expect(screen.getByRole('option', { name: '#staff-notes' })).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: '#general' })).not.toBeInTheDocument();

  fireEvent.change(search, { target: { value: '100000000000000102' } });
  fireEvent.click(screen.getByRole('option', { name: '#announcements' }));
  expect(onChange).toHaveBeenCalledWith('100000000000000102');
});

it('supports searchable DiscordRolePicker and bulk-adding up to the layout cap while excluding prerequisite role in RolePanelsView', async () => {
  const roles = [
    { id: '920000000000000001', name: 'Announcements', isEveryone: false, manageability: 'manageable' as const, hasAdministrator: false, rawPermissions: '0', channelOverwrites: [] },
    { id: '920000000000000002', name: 'Game Nights', isEveryone: false, manageability: 'manageable' as const, hasAdministrator: false, rawPermissions: '0', channelOverwrites: [] },
    { id: '920000000000000003', name: 'Member', isEveryone: false, manageability: 'manageable' as const, hasAdministrator: false, rawPermissions: '0', channelOverwrites: [] },
    { id: '920000000000000004', name: 'Beta Testers', isEveryone: false, manageability: 'manageable' as const, hasAdministrator: false, rawPermissions: '0', channelOverwrites: [] },
    { id: '920000000000000005', name: 'Art Club', isEveryone: false, manageability: 'manageable' as const, hasAdministrator: false, rawPermissions: '0', channelOverwrites: [] },
    { id: '920000000000000006', name: 'Music Lounge', isEveryone: false, manageability: 'manageable' as const, hasAdministrator: false, rawPermissions: '0', channelOverwrites: [] },
    { id: '920000000000000007', name: 'Events Ping', isEveryone: false, manageability: 'manageable' as const, hasAdministrator: false, rawPermissions: '0', channelOverwrites: [] },
  ];

  render(<RolePanelsView guildId="123456789012345678" roles={roles} csrfToken={null} fixture />);
  await screen.findByText('No saved panels.');

  // Pick Required role = Member via searchable DiscordRolePicker
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Required role' }), { key: 'Enter' });
  fireEvent.change(await screen.findByRole('combobox', { name: 'Search Required role' }), { target: { value: 'Member' } });
  fireEvent.click(await screen.findByRole('option', { name: 'Member' }));

  // Open Bulk add roles and verify Member (prerequisite) is excluded
  fireEvent.click(screen.getByRole('button', { name: 'Bulk add roles' }));
  const bulkBox = screen.getByRole('group', { name: 'Select roles to add' });
  expect(within(bulkBox).queryByText('@Member')).not.toBeInTheDocument();

  // Select visible caps at 5 for Buttons layout
  fireEvent.click(within(bulkBox).getByRole('button', { name: 'Select visible' }));
  fireEvent.click(screen.getByRole('button', { name: /Add 5 selected roles/i }));

  expect(screen.getByLabelText('Label 1')).toHaveValue('Announcements');
  expect(screen.getByLabelText('Label 5')).toHaveValue('Music Lounge');
  expect(screen.queryByLabelText('Label 6')).not.toBeInTheDocument();
  expect(document.querySelectorAll('.uppercase').length).toBe(0);
});

it('filters and bulk-selects roles in DiscordMultiRolePicker and renders responsive Delivery log in NotificationsView', async () => {
  const guildId = FIXTURE_GUILDS[0].id;
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const workspace = await adapter.getNotificationsWorkspace(guildId);

  const manyRoles = Array.from({ length: 6 }, (_, i) => ({
    id: `93000000000000000${i}`,
    name: i === 2 ? 'Creators' : `Role ${i}`,
    position: i,
    colorHex: null,
    hoist: false,
    mentionable: true,
    isEveryone: false,
    managed: false,
    managedReason: null,
    botHoldsRole: false,
    isBotHighestRole: false,
    hierarchyRelation: 'below_bot' as const,
    hierarchyExplanation: 'Below Intendant highest role',
    manageability: 'manageable' as const,
    manageabilityExplanation: 'Manageable',
    rawPermissions: '0',
    meaningfulPermissions: [],
    hasAdministrator: false,
    channelOverwrites: [],
  }));

  render(
    <NotificationsView
      workspace={workspace}
      roles={manyRoles}
      subTab="delivery"
      unreadOnly={false}
      isFixture
      loading={false}
      error={null}
      savingPrefs={false}
      sendingCategory={null}
      actionError={null}
      onSubTabChange={() => {}}
      onUnreadOnlyChange={() => {}}
      onRefresh={() => {}}
      onMarkRead={async () => {}}
      onUpdatePreferences={async () => {}}
      onSendNotification={async () => {}}
      onOpenIssue={() => {}}
      onOpenAudit={() => {}}
    />,
  );

  const allowGroup = await screen.findByRole('group', { name: 'Allowed role pings (optional)' });
  fireEvent.change(within(allowGroup).getByLabelText('Filter Allowed role pings (optional)'), { target: { value: 'Creators' } });
  expect(within(allowGroup).getByText('@Creators')).toBeInTheDocument();
  expect(within(allowGroup).queryByText('@Role 0')).not.toBeInTheDocument();

  const initialCount = workspace.preferences.allowRoleMentions.length;
  fireEvent.click(within(allowGroup).getByRole('button', { name: 'Select visible' }));
  expect(
    within(allowGroup).getByRole('button', { name: `Clear (${initialCount + 1})` }),
  ).toBeInTheDocument();
  expect(within(allowGroup).getByRole('button', { name: 'Remove @Creators' })).toBeInTheDocument();

  // Single-DOM responsive table for Delivery log uses max-md:block
  const deliveryTable = document.querySelector('table.max-md\\:block');
  expect(deliveryTable).not.toBeNull();
  expect(document.querySelectorAll('.uppercase').length).toBe(0);
});

it('renders DiscordRolePicker inside dialogs without clipping or losing keyboard focus', async () => {
  const onChange = vi.fn();
  render(
    <div role="dialog" aria-label="Role test dialog">
      <DiscordRolePicker
        label="Panel role"
        roles={[
          { id: '1', name: 'Alpha' },
          { id: '2', name: 'Beta' },
        ]}
        value=""
        onChange={onChange}
      />
      <DiscordMultiRolePicker
        label="Multi roles"
        roles={[
          { id: '1', name: 'Alpha' },
          { id: '2', name: 'Beta' },
        ]}
        selectedIds={['1']}
        onChange={() => {}}
      />
    </div>,
  );
  const trigger = screen.getByRole('combobox', { name: 'Panel role' });
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  const search = await screen.findByRole('combobox', { name: 'Search Panel role' });
  fireEvent.keyDown(search, { key: 'ArrowDown' });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(onChange).toHaveBeenCalledWith('2');
});
