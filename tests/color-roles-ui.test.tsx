// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
import { DEFAULT_COLOR_PALETTE_STYLE, type ColorRoleGroupSettings } from '../shared/color-roles';
import { ColorRolesPreview } from '../src/components/ColorRolesPreview';
import { ColorRolesView } from '../src/components/ColorRolesView';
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
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('opens a mobile preview dialog without replacing the draft', async () => {
  render(<ColorRolesView guildId={guild} csrfToken={null} fixture />);
  const title = await screen.findByLabelText('Message title');
  fireEvent.change(title, { target: {value: 'Keep this draft'} });
  fireEvent.click(screen.getByRole('button', { name: /^Preview$/ }));
  const dialog = await screen.findByRole('dialog', {name: 'Color Roles preview'});
  expect(within(dialog).getByText('Keep this draft')).toBeVisible();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(title).toHaveValue('Keep this draft');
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
  expect(screen.getByRole('tabpanel', { name: 'Role panels' })).toBeVisible();
});

const savedSettings: ColorRoleGroupSettings = {
  title: 'Existing color picker', description: '', channelId: '910000000000000001', transportMode: 'buttons',
  singleChoice: true, allowDeselect: true, paletteStyle: DEFAULT_COLOR_PALETTE_STYLE,
  options: [{ roleId: '920000000000000099', label: 'Deleted blue role', colorHexSnapshot: '#2244ff' }],
};

it('fails closed on invalid inventory and offers retry without posting', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ groups: [], inventory: { roles: null } }))
    .mockResolvedValueOnce(Response.json({ groups: [], inventory: null }));
  vi.stubGlobal('fetch', fetchMock);
  render(<ColorRolesView guildId={guild} csrfToken="fixture-token" fixture={false} />);
  await screen.findByText('Discord channels and roles could not be verified.');
  expect(toast.error).toHaveBeenCalledWith('Discord channels and roles could not be verified.', { position: 'top-center' });
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Review & publish' }));
  expect(screen.getByRole('button', { name: 'Post to Discord' })).toBeDisabled();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls.every(([, options]) => !options.method)).toBe(true);
});

it('blocks a saved palette whose role has disappeared from the verified inventory', async () => {
  localStorage.setItem(storageKey, JSON.stringify([{
    ...savedSettings, id: 'a'.repeat(32), revision: 'b'.repeat(32), styleHash: 'fixture-style', enabled: false, pages: [],
  }]));
  render(<RolePanelsView guildId={guild} csrfToken={null} fixture panelTab="color-roles" />);
  expect(screen.getByRole('tabpanel', { name: 'Color roles' })).toBeVisible();
  fireEvent.click(await screen.findByRole('button', { name: /Existing color picker/ }));
  expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Review & publish' }));
  const review = within(await screen.findByRole('alertdialog', { name: 'Review color picker publication' }));
  expect(review.getByText(/missing or cannot be assigned: Deleted blue role/)).toBeVisible();
  expect(review.getByRole('button', { name: 'Apply in fixture' })).toBeDisabled();
});

it('discards an exact image request after editing the draft and never displays stale artwork', async () => {
  let finish!: (value: { url: string; width: number; height: number }) => void;
  const request = vi.fn<(page: number, signal: AbortSignal) => Promise<{ url: string; width: number; height: number }>>(
    () => new Promise((resolve) => { finish = resolve; }),
  );
  const preview = (settings: ColorRoleGroupSettings) => <ColorRolesPreview guildId={guild} settings={settings} inventoryRoles={[]} fixture={false} onRenderWebp={request} />;
  const view = render(preview(savedSettings));
  fireEvent.click(screen.getByRole('button', { name: 'Preview exact WebP' }));
  const signal = request.mock.calls[0][1];
  view.rerender(preview({ ...savedSettings, title: 'New title' }));
  expect(signal.aborted).toBe(true);
  await act(async () => finish({ url: 'data:image/webp;base64,b2xk', width: 300, height: 200 }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Preview exact WebP' })).toBeEnabled());
  expect(screen.queryByRole('img', { name: /Rendered lossless WebP/ })).not.toBeInTheDocument();
});

it('builds, reorders, previews phone width, creates checked preset roles, and warns on Gateway reaction readiness', async () => {
  HTMLElement.prototype.scrollIntoView ??= vi.fn();
  render(<RolePanelsView guildId={guild} csrfToken={null} fixture panelTab="color-roles" />);

  expect(await screen.findByLabelText('Add existing Discord roles')).toBeVisible();

  // Blocked role (Moderator) stays disabled and explains why
  expect(screen.getByText(/Above Intendant’s highest role/)).toBeVisible();
  const modRow = screen.getByText('Moderator').closest('div')!.parentElement!.parentElement!;
  expect(within(modRow).getByRole('button', { name: 'Moderator blocked' })).toBeDisabled();

  // Honest gradient & no-color labels are shown
  expect(screen.getByText(/#A855F7 · Gradient role \(base color previewed\)/i)).toBeVisible();
  expect(screen.getByText(/No color \(Discord default\)/i)).toBeVisible();

  const addFor = (roleName: string) => {
    const row = screen.getByText(roleName).closest('div')!.parentElement!.parentElement!;
    fireEvent.click(within(row).getByRole('button', { name: 'Add ' + roleName }));
  };
  addFor('Ruby');
  addFor('Amber');

  // Reordering moves Ruby down in panel list without touching Discord roles
  fireEvent.click(screen.getByRole('button', { name: 'Move Ruby down' }));
  const orderInputs = screen.getAllByLabelText(/^Label for /) as HTMLInputElement[];
  expect(orderInputs.map((i) => i.value)).toEqual(['Amber', 'Ruby']);

  fireEvent.click(screen.getByRole('button', { name: 'Reset to Discord order' }));
  await screen.findByText(/Discord roles themselves were not moved/i);
  expect(screen.getAllByLabelText(/^Label for /).map(input => (input as HTMLInputElement).value)).toEqual(['Ruby', 'Amber']);
  fireEvent.change(screen.getAllByLabelText(/^Label for /)[0], { target: { value: 'Custom Ruby' } });
  fireEvent.click(screen.getByRole('button', { name: 'Undo order reset' }));
  expect(screen.getAllByLabelText(/^Label for /).map(input => (input as HTMLInputElement).value)).toEqual(['Amber', 'Custom Ruby']);

  fireEvent.click(screen.getByRole('button', { name: 'Reset to Discord order' }));
  fireEvent.change(screen.getAllByLabelText(/^Label for /)[0], { target: { value: 'Ruby' } });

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
  expect(toast.success).toHaveBeenCalledWith('Draft saved.', { position: 'top-center' });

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

it('keeps every color when switching to the one-dropdown layout and blocks an oversized draft', async () => {
  const inventory = Array.from({ length: 26 }, (_, i) => ({ id: String(920000000000000100n + BigInt(i)), name: `Role ${i + 1}`, position: i + 1,
    colorHex: '#2244ff', roleColorStyle: 'solid', assignable: true, blockedReason: null }));
  const group = { ...savedSettings, options: inventory.map(r => ({ roleId: r.id, label: r.name, colorHexSnapshot: r.colorHex })),
    id: 'd'.repeat(32), revision: 'e'.repeat(32), styleHash: 'fixture-style', enabled: false, pages: [] };
  const fetchMock = vi.fn().mockResolvedValue(Response.json({ groups: [group], inventory: {
    channels: [{ id: savedSettings.channelId, name: 'palette', type: 0 }], roles: inventory,
    canReadAuditLog: true, reactionGatewayReady: false, reactionGatewayNote: 'Unavailable.',
  } }));
  vi.stubGlobal('fetch', fetchMock);
  render(<ColorRolesView guildId={guild} csrfToken="fixture-token" fixture={false} />);
  fireEvent.click(await screen.findByRole('button', { name: /Existing color picker/ }));
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Discord post layout' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: 'One image and dropdown' }));
  expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Remove Role 26' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Remove Role 26' }));
  expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('downloads the exact displayed WebP bytes and invalidates the old download on edit', async () => {
  const exactWebp = {
    url: 'data:image/webp;base64,UklGRgAAAABXRUJQVlA4TA==',
    width: 760,
    height: 220,
  };
  const onRenderWebp = vi.fn(async () => exactWebp);
  const preview = (settings: ColorRoleGroupSettings) => <ColorRolesPreview
    guildId={guild} settings={settings} inventoryRoles={[]} fixture={false} onRenderWebp={onRenderWebp} />;
  const view = render(preview(savedSettings));
  expect(onRenderWebp).not.toHaveBeenCalled();
  expect(screen.queryByRole('link', { name: 'Download WebP' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Preview exact WebP' }));
  const download = await screen.findByRole('link', { name: 'Download WebP' });
  expect(download).toHaveAttribute('download', 'color-palette-p1.webp');
  expect(download).toHaveAttribute('href', exactWebp.url);
  expect(screen.getByRole('img', { name: /Rendered lossless WebP/ })).toHaveAttribute('src', exactWebp.url);
  expect(screen.queryByRole('button', { name: 'Preview exact WebP' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Enlarge image' }));
  const zoom = await screen.findByRole('dialog', { name: 'Exact palette image' });
  expect(within(zoom).getByRole('img', { name: 'Enlarged exact palette image' })).toHaveAttribute('src', exactWebp.url);
  expect(onRenderWebp).toHaveBeenCalledTimes(1);
  fireEvent.click(within(zoom).getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Exact palette image' })).not.toBeInTheDocument());
  // The native download is not a renderer call; prevent jsdom's navigation.
  download.addEventListener('click', event => event.preventDefault(), { once: true });
  fireEvent.click(download);
  expect(onRenderWebp).toHaveBeenCalledTimes(1);
  view.rerender(preview({ ...savedSettings, title: 'Palette renamed' }));
  expect(screen.queryByRole('link', { name: 'Download WebP' })).not.toBeInTheDocument();
  expect(onRenderWebp).toHaveBeenCalledTimes(1);
});

it('copies publication preflight without publishing or requesting another check', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ groups: [], inventory: {
    channels: [{ id: savedSettings.channelId, name: 'palette', type: 0 }],
    roles: [], canReadAuditLog: true, reactionGatewayReady: false, reactionGatewayNote: 'Unavailable.',
  } }));
  vi.stubGlobal('fetch', fetchMock);
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  try {
    render(<ColorRolesView guildId={guild} csrfToken="fixture-token" fixture={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Review & publish' }));
    const dialog = within(await screen.findByRole('alertdialog', { name: 'Review color picker publication' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Copy review' }));
    expect(await dialog.findByText('Review copied.')).toBeVisible();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Channel: Not verified'));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Blocked:'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(dialog.getByRole('button', { name: 'Post to Discord' })).toBeDisabled();
  } finally {
    if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
    else Reflect.deleteProperty(navigator, 'clipboard');
  }
});

it('shows an explicit recovery review for a saved unconfirmed Discord page', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({
    groups: [{
      ...savedSettings, id: 'a'.repeat(32), revision: 'b'.repeat(32), styleHash: 'fixture-style', enabled: false,
      pages: [{ pageIndex: 0, messageId: null, attachmentName: 'color-palette-p1.webp', contentHash: 'pending:' + 'c'.repeat(32) + ':' + 'd'.repeat(64) }],
    }],
    inventory: {
      channels: [{ id: savedSettings.channelId, name: 'palette', type: 0 }],
      roles: [{ id: savedSettings.options[0].roleId, name: 'Blue', colorHex: '#2244ff', position: 1, roleColorStyle: 'solid', assignable: true, blockedReason: null }],
      canReadAuditLog: true, reactionGatewayReady: false, reactionGatewayNote: 'Unavailable.',
    },
  }));
  vi.stubGlobal('fetch', fetchMock);
  render(<ColorRolesView guildId={guild} csrfToken="fixture-token" fixture={false} />);
  fireEvent.click(await screen.findByRole('button', { name: /Existing color picker/ }));
  expect(screen.queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Review & recover' }));
  const dialog = within(await screen.findByRole('alertdialog', { name: 'Review color picker publication' }));
  expect(dialog.getByText(/Discord did not confirm an earlier post/)).toBeVisible();
  expect(dialog.getByRole('button', { name: 'Check & recover' })).toBeEnabled();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('duplicates a published palette as a new local draft without its destination or Discord IDs', async () => {
  HTMLElement.prototype.scrollIntoView ??= vi.fn();
  const original = {
    ...savedSettings, id: 'a'.repeat(32), revision: 'b'.repeat(32), styleHash: 'fixture-style', enabled: true,
    options: [{ roleId: '920000000000000011', label: 'Original ruby', colorHexSnapshot: '#e11d48', roleColorStyle: 'solid' }],
    pages: [{ pageIndex: 0, messageId: '930000000000000101', attachmentName: 'color-palette-p1.webp', contentHash: 'original' }],
  };
  localStorage.setItem(storageKey, JSON.stringify([original]));
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  render(<ColorRolesView guildId={guild} csrfToken={null} fixture />);
  fireEvent.click(await screen.findByRole('button', { name: /Existing color picker/ }));
  fireEvent.change(screen.getByLabelText('Message title'), { target: { value: 'My palette' } });
  fireEvent.click(screen.getByRole('button', { name: 'Duplicate palette' }));
  expect(screen.getByRole('textbox', { name: 'Message title' })).toHaveValue('My palette (copy)');
  expect(screen.getByRole('textbox', { name: 'Message title' })).toHaveFocus();
  expect(screen.getByLabelText(/^Label for /)).toHaveValue('Original ruby');
  expect(screen.queryByRole('button', { name: 'Disable picker' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
  expect(JSON.parse(localStorage.getItem(storageKey)!)).toEqual([original]);
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await screen.findByText('Draft saved.');
  const stored = JSON.parse(localStorage.getItem(storageKey)!);
  expect(stored).toHaveLength(2);
  expect(stored[0]).toEqual(original);
  expect(stored[1]).toMatchObject({ title: 'My palette (copy)', channelId: '', enabled: false, pages: [{ messageId: null }] });
  expect(stored[1].id).not.toBe(original.id);
  expect(fetcher).not.toHaveBeenCalled();
});

it('saves a draft before a channel exists and refreshes choices without losing edits', async () => {
  const activeRole = { id: savedSettings.options[0].roleId, name: 'Ocean Blue', colorHex: '#2244ff', position: 1, roleColorStyle: 'solid', assignable: true, blockedReason: null };
  const inventory = {
    channels: [], roles: [activeRole], canReadAuditLog: true, reactionGatewayReady: false, reactionGatewayNote: 'Unavailable.',
  };
  const draftGroup = {
    ...savedSettings, title: 'New palette', channelId: '', options: [{ roleId: activeRole.id, label: activeRole.name, colorHexSnapshot: activeRole.colorHex, roleColorStyle: 'solid' }],
    id: 'a'.repeat(32), revision: 'b'.repeat(32), styleHash: 'test', enabled: false, pages: [],
  };
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ groups: [], inventory }))
    .mockResolvedValueOnce(Response.json({ group: draftGroup }))
    .mockResolvedValueOnce(Response.json({
      groups: [draftGroup],
      inventory: { ...inventory, channels: [{ id: savedSettings.channelId, name: 'new-color-channel', type: 0 }] },
    }));
  vi.stubGlobal('fetch', fetchMock);
  render(<ColorRolesView guildId={guild} csrfToken="fixture-token" fixture={false} />);
  fireEvent.change(await screen.findByLabelText('Message title'), { target: { value: 'New palette' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add Ocean Blue' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await screen.findByText('Draft saved.');
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({ action: 'save', settings: { channelId: '' } });

  fireEvent.click(screen.getByRole('button', { name: 'Review & publish' }));
  const dialog = within(await screen.findByRole('alertdialog', { name: 'Review color picker publication' }));
  expect(dialog.getByText('Choose a channel before publishing.')).toBeVisible();
  expect(dialog.getByRole('button', { name: 'Post to Discord' })).toBeDisabled();
  fireEvent.click(dialog.getByRole('button', { name: 'Back' }));
  fireEvent.change(screen.getByLabelText('Label for Ocean Blue'), { target: { value: 'Ocean' } });
  fireEvent.click(screen.getByRole('button', { name: 'Refresh Discord lists' }));
  expect(await screen.findByText('Channel and role lists refreshed.')).toBeVisible();
  expect(screen.getByLabelText('Label for Ocean Blue')).toHaveValue('Ocean');
  fireEvent.click(screen.getByRole('combobox', { name: 'Channel' }));
  fireEvent.click(await screen.findByRole('option', { name: '#new-color-channel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Review & publish' }));
  expect(screen.getByRole('button', { name: 'Post to Discord' })).toBeEnabled();
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it('sorts only the available role list and searches across name and hex', async () => {
  render(<ColorRolesView guildId={guild} csrfToken={null} fixture />);
  const list = within(await screen.findByRole('group', { name: 'Matching Discord roles' }));
  const labels = () => list.getAllByRole('button').map(button => button.getAttribute('aria-label'));
  expect(labels()[0]).toBe('Moderator blocked');
  fireEvent.change(screen.getByLabelText('Sort roles'), { target: { value: 'name' } });
  expect(labels().slice(0, 3)).toEqual(['Add Amber', 'Add Aurora', 'Add Default Grey']);
  fireEvent.change(screen.getByLabelText('Show roles'), { target: { value: 'available' } });
  expect(list.queryByRole('button', { name: 'Moderator blocked' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Add existing Discord roles'), { target: { value: 'ruby E11D48' } });
  expect(labels()).toEqual(['Add Ruby']);
  fireEvent.click(list.getByRole('button', { name: 'Add Ruby' }));
  expect(list.getByText('No matching roles found.')).toBeVisible();
  expect(screen.getByLabelText('Label for Ruby')).toHaveValue('Ruby');
});


it('defaults new palettes to filled swatches and ten colors per page without altering saved layouts', async () => {
  localStorage.setItem(storageKey, JSON.stringify([{
    ...savedSettings, id: 'a'.repeat(32), revision: 'b'.repeat(32), styleHash: 'fixture-style', enabled: false, pages: [],
  }, {
    ...savedSettings, title: 'Number-only picker', id: 'c'.repeat(32), revision: 'd'.repeat(32),
    styleHash: 'fixture-style', enabled: false, pages: [],
    paletteStyle: { ...DEFAULT_COLOR_PALETTE_STYLE, showNumbers: false, buttonLabelMode: 'number' },
  }]));
  render(<ColorRolesView guildId={guild} csrfToken={null} fixture />);
  expect(await screen.findByLabelText('Colors per page')).toHaveTextContent('10 colors');
  expect(screen.getByLabelText('Swatches')).toHaveTextContent('Filled tile');
  fireEvent.click(screen.getByRole('button', { name: /Existing color picker/ }));
  expect(screen.getByLabelText('Colors per page')).toHaveTextContent('Automatic');
  expect(screen.getByLabelText('Swatches')).toHaveTextContent('Color chip');
  fireEvent.click(screen.getByRole('button', { name: /Number-only picker/ }));
  expect(screen.getByLabelText('Button labels')).toHaveTextContent('Numbers only');
  const numbers = screen.getByRole('checkbox', { name: 'Swatch numbers required for numbered buttons' });
  expect(numbers).toBeChecked();
  expect(numbers).toBeDisabled();
});

it('previews verified role placement before creating and surfaces partial placement without retrying', async () => {
  const ownerRole = '910000000000000001';
  const otherRole = '910000000000000002';
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ groups: [], inventory: {
      channels: [], roles: [], canReadAuditLog: true, reactionGatewayReady: false, reactionGatewayNote: 'Unavailable.',
      placementAnchors: [{ id: ownerRole, name: 'Community Manager', position: 9 }, { id: otherRole, name: 'Supporter', position: 4 }],
    } }))
    .mockResolvedValueOnce(Response.json({
      created: [{ id: '920000000000000100', name: 'Crimson', position: 1, colorHex: '#ef4444' }],
      warnings: ['Created new roles, but their positions could not be verified.'],
    }));
  vi.stubGlobal('fetch', fetchMock);
  render(<ColorRolesView guildId={guild} csrfToken="test" fixture={false} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Create preset color roles' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Create color roles' }));
  const placement = dialog.getByLabelText('New roles go under');
  expect(placement).toHaveValue('');
  expect(dialog.getAllByRole('option').map(option => option.textContent)).toEqual(['Discord default', 'Community Manager (position 9)', 'Supporter (position 4)']);
  fireEvent.change(placement, { target: { value: ownerRole } });
  fireEvent.click(dialog.getByRole('button', { name: /^Preview / }));
  expect(dialog.getByText(/Immediately below/)).toHaveTextContent('Community Manager');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  fireEvent.click(dialog.getByRole('button', { name: /Create \d+ roles in Discord/ }));
  expect(await screen.findByText(/positions could not be verified/)).toBeVisible();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({ action: 'create-roles', placementAfterRoleId: ownerRole });
  expect(screen.getByLabelText('Label for Crimson')).toHaveValue('Crimson');
});

it('adds matching eligible existing roles together in the chosen display order without changing Discord', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  render(<ColorRolesView guildId={guild} csrfToken={null} fixture />);
  const search = await screen.findByLabelText('Add existing Discord roles');
  fireEvent.change(screen.getByLabelText('Sort roles'), { target: { value: 'name' } });
  fireEvent.change(search, { target: { value: 'er' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add 2 matching roles' }));
  expect(screen.getAllByLabelText(/^Label for /).map(input => (input as HTMLInputElement).value)).toEqual(['Amber', 'Emerald']);
  expect(fetchMock).not.toHaveBeenCalled();
});
