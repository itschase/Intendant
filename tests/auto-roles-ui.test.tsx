// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AutoRolesCard, type AutoRoleOption } from '../src/components/AutoRolesCard';

afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });

it('lets owners prepare a safe fixture rule without touching Discord', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const roles: AutoRoleOption[] = [
    { id: '200000000000000001', name: 'Member', manageability: 'manageable', isEveryone: false, hasAdministrator: false, rawPermissions: '0', channelOverwrites: [] },
    { id: '200000000000000002', name: 'Admin', manageability: 'manageable', isEveryone: false, hasAdministrator: true, rawPermissions: '8', channelOverwrites: [] },
    { id: '200000000000000003', name: 'Regular', manageability: 'manageable', isEveryone: false, hasAdministrator: false, rawPermissions: '0', channelOverwrites: [] },
    { id: '200000000000000004', name: 'Moderator', manageability: 'manageable', isEveryone: false, hasAdministrator: false, rawPermissions: '8192', channelOverwrites: [] },
  ];
  render(<AutoRolesCard guildId="100000000000000001" roles={roles} csrfToken={null} fixture />);
  fireEvent.change(await screen.findByLabelText('Participation role'), { target: { value: roles[0].id } });
  expect(screen.queryByRole('option', { name: 'Admin' })).toBeNull();
  expect(screen.queryByRole('option', { name: 'Moderator' })).toBeNull();
  fireEvent.click(screen.getByLabelText('Enable for future joins'));
  fireEvent.click(screen.getByRole('button', { name: 'Save setting' }));
  expect(await screen.findByText('Fixture settings saved. No roles changed.')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Member ID for safety preview'), { target: { value: '300000000000000001' } });
  fireEvent.click(screen.getByRole('button', { name: 'Preview saved setting' }));
  expect(await screen.findByText('Fixture preview. No roles changed.')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Participation role'), { target: { value: roles[2].id } });
  fireEvent.click(screen.getByLabelText('Enable for future joins'));
  fireEvent.click(screen.getByRole('button', { name: 'Save setting' }));
  expect(await screen.findByText('Regular: Enabled')).toBeInTheDocument();
  expect(screen.getByText('Member: Enabled')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Participation role'), { target: { value: roles[0].id } });
  fireEvent.click(screen.getByLabelText('Enable for future joins'));
  fireEvent.click(screen.getByRole('button', { name: 'Save setting' }));
  expect(await screen.findByText('Member: Disabled')).toBeInTheDocument();
  expect(screen.getByText('Regular: Enabled')).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
});


it('remembers and forgets a role for one member separately from Auto Roles', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const member = '320000000000000001';
  const role = '230000000000000001';
  const props = {
    guildId: '130000000000000001', csrfToken: null, fixture: true,
    roles: [{ id: role, name: 'Participant', manageability: 'manageable', isEveryone: false,
      hasAdministrator: false, rawPermissions: '0', channelOverwrites: [] }] as AutoRoleOption[],
  };
  const view = render(<AutoRolesCard {...props} />);
  fireEvent.change(await screen.findByLabelText('Discord member ID'), { target: { value: member } });
  fireEvent.change(screen.getByLabelText('Role to remember'), { target: { value: role } });
  fireEvent.change(screen.getByLabelText('Remember for (days)'), { target: { value: '91' } });
  expect(screen.getByRole('button', { name: 'Remember role' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Remember for (days)'), { target: { value: '45' } });
  fireEvent.click(screen.getByRole('button', { name: 'Remember role' }));
  expect(await screen.findByText(member)).toBeInTheDocument();
  view.unmount();
  render(<AutoRolesCard {...props} />);
  expect(await screen.findByText(member)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Forget role ' + role + ' for ' + member }));
  expect(await screen.findByText('Enrollment removed. No Discord roles were changed.')).toBeInTheDocument();
  expect(await screen.findByText('No remembered roles on this page.')).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
});

it('configures a reaction binding from a same-server message link and remembers it after reload', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const guildId = '140000000000000001', channel = '140000000000000002', message = '140000000000000003';
  const role = '240000000000000001';
  const props = { guildId, csrfToken: null, fixture: true,
    roles: [{ id: role, name: 'Participation', manageability: 'manageable', isEveryone: false,
      hasAdministrator: false, rawPermissions: '0', channelOverwrites: [] }] as AutoRoleOption[] };
  const view = render(<AutoRolesCard {...props} />);
  fireEvent.change(await screen.findByLabelText('Intendant message link'), {
    target: { value: 'https://discord.com/channels/140000000000000049/' + channel + '/' + message },
  });
  fireEvent.change(screen.getByLabelText('Emoji or custom emoji ID'), { target: { value: '🎨' } });
  fireEvent.change(screen.getByLabelText('Role to grant'), { target: { value: role } });
  expect(screen.getByRole('button', { name: 'Save reaction setting' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Intendant message link'), {
    target: { value: 'https://discord.com/channels/' + guildId + '/' + channel + '/' + message },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save reaction setting' }));
  expect(await screen.findByRole('link', { name: 'Open message ' + message })).toBeInTheDocument();
  view.unmount();
  render(<AutoRolesCard {...props} />);
  const remove = await screen.findByRole('button', { name: 'Remove reaction setting 🎨 from ' + message });
  fireEvent.click(remove);
  expect(await screen.findByText('Setting removed. Existing roles were not changed.')).toBeInTheDocument();
  expect(await screen.findByText('No reaction settings on this page.')).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
});
