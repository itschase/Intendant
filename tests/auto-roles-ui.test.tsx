// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { GuildRoleItem } from '../shared/types';
import { AutoRolesCard } from '../src/components/AutoRolesCard';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('lets owners prepare a safe fixture rule without touching Discord', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const roles = [
    { id: '200000000000000001', name: 'Member', manageability: 'manageable', hasAdministrator: false },
    { id: '200000000000000002', name: 'Admin', manageability: 'manageable', hasAdministrator: true },
  ] as GuildRoleItem[];
  render(<AutoRolesCard guildId="100000000000000001" roles={roles} csrfToken={null} fixture />);
  fireEvent.change(await screen.findByLabelText('Participation role'), { target: { value: roles[0].id } });
  expect(screen.queryByRole('option', { name: 'Admin' })).toBeNull();
  fireEvent.click(screen.getByLabelText('Enable for future joins'));
  fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));
  expect(await screen.findByText('Fixture settings saved. No roles changed.')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Member ID for safety preview'), { target: { value: '300000000000000001' } });
  fireEvent.click(screen.getByRole('button', { name: 'Preview saved rule' }));
  expect(await screen.findByText('Fixture preview. No roles changed.')).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
});
