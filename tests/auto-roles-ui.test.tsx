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
  fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));
  expect(await screen.findByText('Fixture settings saved. No roles changed.')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Member ID for safety preview'), { target: { value: '300000000000000001' } });
  fireEvent.click(screen.getByRole('button', { name: 'Preview saved rule' }));
  expect(await screen.findByText('Fixture preview. No roles changed.')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Participation role'), { target: { value: roles[2].id } });
  fireEvent.click(screen.getByLabelText('Enable for future joins'));
  fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));
  expect(await screen.findByText('Regular: Enabled')).toBeInTheDocument();
  expect(screen.getByText('Member: Enabled')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Participation role'), { target: { value: roles[0].id } });
  fireEvent.click(screen.getByLabelText('Enable for future joins'));
  fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));
  expect(await screen.findByText('Member: Disabled')).toBeInTheDocument();
  expect(screen.getByText('Regular: Enabled')).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
});
