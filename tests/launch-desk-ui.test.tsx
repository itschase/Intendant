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

function click(name: string) { fireEvent.click(screen.getByRole('button', { name })); }
function fill(name: string, value: string) { fireEvent.change(screen.getByLabelText(name), { target: { value } }); }
async function choose(label: string, value: string) {
  fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: value }));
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

it('turns a starter playbook into a new draft without sending or overwriting a saved launch', () => {
  render(<LaunchDeskView {...sample} onOpenWorkspace={open} />);
  start('Existing launch'); click('Save launch');
  click('Launch playbooks'); click('Network announcement');
  const preview = screen.getByRole('dialog', { name: 'Launch playbooks' });
  expect(within(preview).getByRole('list', { name: 'Playbook steps' })).toHaveTextContent('Review each network destination');
  click('Use as new draft');
  expect(screen.getByLabelText('Launch name')).toHaveValue('Network announcement');
  expect(screen.getByLabelText('Target date')).toHaveValue('');
  expect(readLaunchPlans(sample).map(item => item.title)).toEqual(['Existing launch']);
  click('Save launch');
  expect(readLaunchPlans(sample)[1].steps.map(step => step.workspace)).toEqual(['campaign-briefs', 'embeds', 'multi-server-publish', 'issues']);
  expect(open).not.toHaveBeenCalled();
});

it('downloads a previewed portable playbook, excluding the local date, state and receipt', async () => {
  render(<LaunchDeskView {...sample} onOpenWorkspace={open} />);
  start('Portable launch');
  fill('Discord message link for step 1', link);
  await choose('Step 1 status', 'Checked by me');
  click('Save launch'); click('Export playbook');
  const dialog = screen.getByRole('dialog', { name: 'Export playbook' });
  const download = within(dialog).getByRole('link', { name: 'Download playbook' });
  const body = decodeURIComponent(download.getAttribute('href')!.split(',')[1]);
  expect(JSON.parse(body)).toMatchObject({ title: 'Portable launch', steps: [{ title: 'Campaign Briefs', workspace: 'campaign-briefs' }] });
  expect(body).not.toMatch(/discord\.com|checked|2026-12-31|guildId/);
});

it('imports a validated playbook without saving it and rejects incompatible files', async () => {
  render(<LaunchDeskView {...sample} onOpenWorkspace={open} />);
  click('Launch playbooks');
  const fake = (content: unknown) => {
    const raw = JSON.stringify(content);
    return { size: raw.length, text: async () => raw };
  };
  fireEvent.change(screen.getByLabelText('Import playbook file'), { target: { files: [fake({ format: 'other' })] } });
  expect(await screen.findByText('This file is not a valid Intendant launch playbook.')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Import playbook file'), { target: { files: [fake({
    format: 'intendant.launch-playbook.v1', title: 'Outside handoff',
    steps: [{ title: 'Review https://example.test/private', workspace: 'issues' }],
  })] } });
  expect(await screen.findByText('Review [link omitted]', { exact: false })).toBeVisible();
  click('Use as new draft');
  expect(screen.getByLabelText('Launch name')).toHaveValue('Outside handoff');
  expect(readLaunchPlans(sample)).toEqual([]);
});

it('keeps a chosen subsection in saved plans and portable playbooks', async () => {
  render(<LaunchDeskView {...sample} onOpenWorkspace={open} />);
  start('Detailed rollout');
  await choose('Workspace for next step', 'Publishing Calendar');
  click('Add step');
  await choose('Section for step 2', 'Schedule conflicts');
  click('Save launch');
  expect(readLaunchPlans(sample)[0].steps[1]).toMatchObject({ workspace: 'publishing-calendar', view: 'conflicts' });
  click('Open Publishing Calendar');
  expect(open).toHaveBeenLastCalledWith('publishing-calendar', { calendar: 'conflicts' });
  click('Export playbook');
  const link = screen.getByRole('link', { name: 'Download playbook' });
  const body = JSON.parse(decodeURIComponent(link.getAttribute('href')!.split(',')[1]));
  expect(body.steps[1]).toEqual({ title: 'Publishing Calendar', workspace: 'publishing-calendar', view: 'conflicts' });
});
