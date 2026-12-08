// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { LaunchDeskView } from '../src/components/LaunchDeskView';
import { launchReceipt, readLaunchPlans } from '../src/lib/launch-desk';

const guildId = '100000000000000001';
const accountId = '900000000000000001';
const sample = { guildId, accountId, isFixture: true };
const link = 'https://discord.com/channels/' + guildId + '/100000000000000002/100000000000000003';
const open = vi.fn();

beforeAll(() => { Element.prototype.scrollIntoView ??= () => {}; });
afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

function click(name: string) { fireEvent.click(screen.getByRole('button', { name, exact: true })); }
function fill(name: string, value: string) { fireEvent.change(screen.getByLabelText(name), { target: { value } }); }
async function choose(label: string, value: string) {
  fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: value, exact: true }));
}
function start(title: string) {
  click('New launch'); fill('Launch name', title); fill('Target date', '2026-12-31');
  click('Add step');
}

it('builds an ordered launch across workspaces, keeps receipts local, and reopens on reload', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const { unmount } = render(<LaunchDeskView {...sample} onOpenWorkspace={open} />);
  start('Winter release');
  await choose('Workspace for next step', 'Embed Studio');
  click('Add step');
  click('Move step 2 up');
  fill('Step 1 name', 'Publish trailer');
  await choose('Step 1 status', 'Checked by me');
  fill('Discord message link for step 1', link);
  click('Save launch');
  expect(screen.getByRole('status')).toHaveTextContent('Launch saved.');
  expect(readLaunchPlans(sample)[0].steps.map(step => step.workspace)).toEqual(['embeds', 'campaign-briefs']);
  expect(readLaunchPlans(sample)[0].steps[0].receipt).toBe(link);
  click('Launch handoff');
  const modal = screen.getByRole('dialog', { name: 'Launch handoff' });
  const body = (within(modal).getByRole('textbox') as HTMLTextAreaElement).value;
  expect(body).toContain('[Checked by me] Publish trailer (Embed Studio)');
  expect(body).toContain('Not proof of Discord delivery');
  expect(body).not.toContain(link);
  unmount();

  render(<LaunchDeskView {...sample} onOpenWorkspace={open} />);
  fireEvent.click(screen.getByRole('button', { name: /Winter release/ }));
  expect(screen.getByLabelText('Step 1 name')).toHaveValue('Publish trailer');
  expect(screen.getByLabelText('Target date')).toHaveValue('2026-12-31');
  expect(screen.getByLabelText('Discord message link for step 1')).toHaveValue(link);
  click('Open Embed Studio');
  expect(open).toHaveBeenCalledExactlyOnceWith('embeds');
  expect(fetcher).not.toHaveBeenCalled();
});

it('protects pending changes and allows archive, restore and deliberate deletion', () => {
  render(<LaunchDeskView {...sample} onOpenWorkspace={open} />);
  start('Support launch');
  click('Save launch');
  fill('Step 1 name', 'Unsaved name');
  click('Open Campaign Briefs');
  expect(screen.getByRole('alertdialog')).toHaveTextContent('Unsaved changes');
  click('Cancel');
  expect(open).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Step 1 name')).toHaveValue('Unsaved name');
  click('Archive');
  click('Discard changes');
  expect(screen.getByRole('button', { name: 'Archived (1)' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByLabelText('Step 1 name')).toHaveValue('Campaign Briefs');
  click('Restore');
  expect(readLaunchPlans(sample)[0].archived).toBe(false);
  click('Archive');
  click('Delete');
  click('Cancel');
  expect(readLaunchPlans(sample)).toHaveLength(1);
  click('Delete');
  click('Delete launch');
  expect(readLaunchPlans(sample)).toEqual([]);
});

it('rejects another server receipt and isolates account, fixture and server scopes', () => {
  const { rerender } = render(<LaunchDeskView {...sample} onOpenWorkspace={open} />);
  start('Private launch');
  fill('Discord message link for step 1', link.replace(guildId, '200000000000000002'));
  click('Save launch');
  expect(screen.getByRole('alert')).toHaveTextContent('from this server');
  expect(readLaunchPlans(sample)).toEqual([]);
  fill('Discord message link for step 1', '');
  click('Save launch');
  rerender(<LaunchDeskView {...sample} accountId="900000000000000002" onOpenWorkspace={open} />);
  expect(screen.queryByRole('button', { name: /Private launch/ })).toBeNull();
  rerender(<LaunchDeskView {...sample} isFixture={false} onOpenWorkspace={open} />);
  expect(screen.queryByRole('button', { name: /Private launch/ })).toBeNull();
  rerender(<LaunchDeskView {...sample} guildId="200000000000000002" onOpenWorkspace={open} />);
  expect(screen.queryByRole('button', { name: /Private launch/ })).toBeNull();
  expect(launchReceipt(link.replace('discord.com', 'example.com'), guildId)).toBeNull();
});

it('duplicates only a plan layout, not its previous date, receipts or evidence', async () => {
  render(<LaunchDeskView {...sample} onOpenWorkspace={open} />);
  start('Reusable run');
  await choose('Step 1 status', 'Checked by me');
  fill('Discord message link for step 1', link);
  click('Save launch');
  click('Duplicate plan');
  expect(screen.getByLabelText('Launch name')).toHaveValue('Reusable run (copy)');
  expect(screen.getByLabelText('Target date')).toHaveValue('');
  expect(screen.getByLabelText('Discord message link for step 1')).toHaveValue('');
  expect(screen.getByLabelText('Step 1 status')).toHaveTextContent('To do');
  expect(readLaunchPlans(sample)).toHaveLength(1);
  click('Save launch');
  expect(readLaunchPlans(sample)).toHaveLength(2);
  expect(readLaunchPlans(sample)[0].steps[0]).toMatchObject({ receipt: link, state: 'checked' });
});

it('reports dirty state for the shell guard and clears it when saved or unmounted', () => {
  const report = vi.fn();
  const { unmount } = render(<LaunchDeskView {...sample} onOpenWorkspace={open} onDirtyChange={report} />);
  start('Shell guard');
  expect(report).toHaveBeenLastCalledWith(guildId, true);
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false);
  click('Open Campaign Briefs');
  expect(open).toHaveBeenCalledExactlyOnceWith('campaign-briefs');
  expect(screen.queryByRole('alertdialog')).toBeNull();
  click('Save launch');
  expect(report).toHaveBeenLastCalledWith(guildId, false);
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true);
  fill('Launch name', 'New pending edit');
  expect(report).toHaveBeenLastCalledWith(guildId, true);
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false);
  unmount();
  expect(report).toHaveBeenLastCalledWith(guildId, false);
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true);
});
