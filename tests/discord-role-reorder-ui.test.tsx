// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '@/App';
import { DiscordRoleOrder } from '@/components/DiscordRoleOrder';
import { FixturePreviewAdapter } from '@/fixture/fixture-adapter';
import { FIXTURE_GUILD_ROLES } from '@/fixture/fixture-data';
import { currentReorderSnapshot, readReorderResult, ReorderRequestError } from '@/lib/discord-role-reorder';

const ownerInventory = FIXTURE_GUILD_ROLES['100000000000000001'];
const managerInventory = { ...ownerInventory, userAuthority: { ...ownerInventory.userAuthority, reason: 'manage_guild' as const } };
const path = '/app/servers/' + ownerInventory.guild.id;
const check = () => screen.getByRole('button', { name: 'Check my role access' });
const moveModerator = () => screen.getByRole('button', { name: 'Move down: Moderator' });
const preview = () => screen.getByRole('button', { name: 'Preview Discord changes' });

beforeEach(() => vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
  matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
}))));
afterEach(() => { cleanup(); window.history.replaceState({}, '', '/'); vi.unstubAllGlobals(); });

it('verifies manager locks, previews the exact order, and applies only after a second explicit confirmation', async () => {
  const snapshot = currentReorderSnapshot(managerInventory)!;
  const protectedIds = managerInventory.roles.filter(role => role.isEveryone || role.isBotHighestRole || role.hierarchyRelation === 'above_bot').map(role => role.id);
  const submit = vi.fn()
    .mockResolvedValueOnce({ status: 'unchanged', detail: 'Checked', lockedRoleIds: protectedIds })
    .mockResolvedValueOnce({ status: 'ready', detail: 'Ready for review' })
    .mockResolvedValueOnce({ status: 'applied', detail: 'Discord confirmed the order.' });
  const onRecheck = vi.fn();
  render(<DiscordRoleOrder inventory={managerInventory} fixture={false} csrfToken="test-token" submit={submit}
    onBusyChange={() => {}} onRecheck={onRecheck} />);
  expect(screen.queryByRole('list', { name: 'Proposed role hierarchy' })).toBeNull();
  fireEvent.click(check());
  expect(await screen.findByText('Your current role limits were checked.')).toBeVisible();
  expect(submit).toHaveBeenCalledExactlyOnceWith(managerInventory.guild.id, 'test-token', 'preview', snapshot);

  fireEvent.click(moveModerator());
  fireEvent.click(preview());
  const apply = await screen.findByRole('button', { name: 'Apply order to Discord' });
  expect(submit).toHaveBeenCalledTimes(2);
  const planned = submit.mock.calls[1][3];
  expect(planned.expected).toEqual(snapshot.expected);
  expect(planned.orderedIds).not.toEqual(snapshot.orderedIds);
  fireEvent.click(apply);
  const dialog = await screen.findByRole('alertdialog');
  expect(submit).toHaveBeenCalledTimes(2);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Apply reviewed order' }));
  expect(await screen.findByText(/Order verified/)).toBeVisible();
  expect(submit.mock.calls[2].slice(2)).toEqual(['apply', planned]);
  expect(screen.queryByRole('button', { name: 'Apply order to Discord' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Reload Discord roles' }));
  expect(onRecheck).toHaveBeenCalledOnce();
});

it('does not expose a manager editor when only dashboard access is verified', async () => {
  const submit = vi.fn().mockRejectedValue(new ReorderRequestError('Discord could not verify your permission to manage roles on this server.'));
  render(<DiscordRoleOrder inventory={managerInventory} fixture={false} csrfToken="test-token" submit={submit}
    onBusyChange={() => {}} onRecheck={() => {}} />);
  fireEvent.click(check());
  expect(await screen.findByText(/could not verify your permission/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Apply order to Discord' })).toBeNull();
  expect(screen.queryByRole('list', { name: 'Proposed role hierarchy' })).toBeNull();
});

it('rejects locks from a different inventory and keeps demo previews local', async () => {
  const submit = vi.fn();
  expect(() => readReorderResult({ status: 'unchanged', detail: 'Checked', lockedRoleIds: ['other-role'] }, currentReorderSnapshot(ownerInventory)!)).toThrow('verified role limits');
  render(<DiscordRoleOrder inventory={ownerInventory} fixture csrfToken={null} submit={submit}
    onBusyChange={() => {}} onRecheck={() => {}} />);
  fireEvent.click(moveModerator());
  fireEvent.click(preview());
  expect(await screen.findByText(/roles are not changed in demo mode/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Apply order to Discord' })).toBeNull();
  expect(submit).not.toHaveBeenCalled();
});

it('links the role inspector directly to the order tab and reuses the current role read', async () => {
  window.history.replaceState({}, '', path + '/roles');
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const reads = vi.spyOn(adapter, 'getGuildRoles');
  render(<App adapter={adapter} />);
  const link = await screen.findByRole('link', { name: 'Reorder Discord roles' }, { timeout: 5000 });
  expect(link).toHaveAttribute('href', path + '/server-operations?ops=order');
  fireEvent.click(link);
  expect(await screen.findByRole('tab', { name: 'Role order', selected: true }, { timeout: 5000 })).toBeVisible();
  expect(reads).toHaveBeenCalledExactlyOnceWith(ownerInventory.guild.id);
});
