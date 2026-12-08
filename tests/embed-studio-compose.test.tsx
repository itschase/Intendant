// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { EmbedStudioView } from '../src/components/EmbedStudioView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import type { ComponentProps } from 'react';
import { webcrypto } from 'node:crypto';

const guildId = '100000000000000001';
const channelId = '100000000000000101';
type Props = ComponentProps<typeof EmbedStudioView>;
type Send = Props['onPublishToDiscord'];
const noop = () => {};
const asyncNoop = async () => {};
const empty = async () => null;
const content = () => screen.getByRole('textbox', { name: 'Message content above embeds' });
const reviewButton = () => screen.getByRole('button', { name: 'Review and send' });

beforeAll(() => {
  Element.prototype.scrollIntoView ??= vi.fn();
  HTMLElement.prototype.hasPointerCapture ??= vi.fn(() => false);
  HTMLElement.prototype.releasePointerCapture ??= vi.fn();
  HTMLElement.prototype.setPointerCapture ??= vi.fn();
});
afterEach(() => { cleanup(); sessionStorage.clear(); localStorage.clear(); });

async function open(send: Send = async () => ({ ok: true }), accountId?: string, keepDefault = false) {
  const workspace = await new FixturePreviewAdapter('dual_operator', 'normal').getEmbedsWorkspace(guildId);
  workspace.templates = [];
  workspace.availableChannels = [
    { id: channelId, name: 'general', isThread: false, type: 0, botCanSend: true, botCanEmbed: true, botCanAttach: true, botCanManageWebhooks: true },
  ];
  workspace.channelsStatus = 'available';
  const publish = vi.fn(send);
  const save = vi.fn(empty);
  render(<EmbedStudioView accountId={accountId} workspace={workspace} selectedTemplateId={null} loading={false}
    error={null} searchQuery="" showArchived={false} previewWidth="mobile" isFixture
    botHasAdministrator={true} mutating={false} onSelectTemplate={noop} onSearchChange={noop}
    onShowArchivedChange={noop} onPreviewWidthChange={noop} onRefresh={noop}
    onCreateTemplate={save} onUpdateTemplate={asyncNoop} onPublishRevision={asyncNoop}
    onDuplicateTemplate={asyncNoop} onExportTemplate={empty} onPublishToDiscord={publish}
    onEditPublication={async () => ({ ok: true })} onDeletePublication={asyncNoop}
    onReconcilePublication={asyncNoop} onSchedulePublication={asyncNoop}
    onToggleScheduledJob={asyncNoop} onDeleteScheduledJob={asyncNoop}
    onCreateManagedWebhook={asyncNoop} onVerifyExistingWebhook={asyncNoop}
    onUploadMedia={asyncNoop} onDeleteMedia={asyncNoop} />);
  if (!keepDefault) await pick('Discord message mode', 'Classic message & embeds');
  return { publish, save };
}

async function pick(label: string, option: string) {
  const field = screen.getByRole('combobox', { name: label });
  field.focus();
  fireEvent.keyDown(field, { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name: option }), { key: 'Enter' });
}

async function review() {
  fireEvent.click(reviewButton());
  return within(await screen.findByRole('alertdialog', { name: 'Publish message to Discord?' }));
}

it('drags a preview block and sends it in that order, without publishing during editing', async () => {
  const { publish } = await open(undefined, undefined, true);
  fireEvent.click(screen.getByRole('button', { name: 'Announcement card' }));
  const preview = screen.getByTestId('discord-message-preview');
  const textHandles = within(preview).getAllByRole('button', { name: 'Edit or drag Text' });
  fireEvent.click(textHandles[1]);
  expect(screen.getByText('3. Text', { selector: 'summary' })).toHaveFocus();
  const target = textHandles[0].closest<HTMLElement>('[data-studio-canvas-block]')!;
  const rect = { top: 10, bottom: 50, height: 40 } as DOMRect;
  vi.spyOn(target, 'getBoundingClientRect').mockReturnValue(rect);
  const oldHitTest = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
  Object.defineProperty(document, 'elementFromPoint', { value: () => target, configurable: true });
  const previewOrder = () => Array.from(preview.querySelectorAll('[data-studio-canvas-block][data-kind="text_display"]'))
    .map(element => element.textContent);
  try {
    const first = previewOrder()[0];
    fireEvent.pointerDown(textHandles[1], { button: 0, pointerId: 1, isPrimary: true, clientX: 15, clientY: 70 });
    // Devices can continue dispatching events to the current hit target despite capture.
    fireEvent.pointerMove(target, { pointerId: 1, isPrimary: true, clientX: 15, clientY: 12 });
    expect(target).toHaveAttribute('data-drop-edge', 'before');
    fireEvent.pointerUp(target, { pointerId: 1, isPrimary: true, clientX: 15, clientY: 12 });
    expect(previewOrder()[1]).toBe(first);
    expect(publish).not.toHaveBeenCalled();
    await pick('Channel', '#general');
    await act(async () => { fireEvent.click((await review()).getByRole('button', { name: 'Send now' })); });
    const sent = publish.mock.calls[0][0].draft!.componentsV2[0];
    expect(sent.type === 'container' && sent.blocks.map(block => block.type)).toEqual(['text_display', 'text_display', 'separator']);
    expect(sent.type === 'container' && sent.blocks[0]).toMatchObject({ content: '-# Add a date or next step.' });
  } finally {
    if (oldHitTest) Object.defineProperty(document, 'elementFromPoint', oldHitTest);
    else Reflect.deleteProperty(document, 'elementFromPoint');
  }
});

it('opens a blank composer and sends its exact message without creating a template', async () => {
  const { publish, save } = await open();
  const nav = within(screen.getByRole('navigation', { name: 'Embed Studio sections' }));
  expect(nav.getByRole('button', { name: 'Compose' })).toHaveAttribute('aria-current', 'page');
  expect(content()).toHaveValue('');
  expect(screen.queryByLabelText('Template name')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Revision to send')).not.toBeInTheDocument();
  expect(reviewButton()).toBeDisabled();
  fireEvent.change(content(), { target: { value: 'A one-time message' } });
  expect(reviewButton()).toBeDisabled(); // Destination must be explicit.
  await pick('Channel', '#general');
  const dialog = await review();
  expect(dialog.getByText('#general')).toBeInTheDocument();
  expect(publish).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  expect(publish).not.toHaveBeenCalled();
  const confirm = await review();
  const button = confirm.getByRole('button', { name: 'Send now' });
  await act(async () => { fireEvent.click(button); fireEvent.click(button); });
  expect(publish).toHaveBeenCalledTimes(1);
  const [input] = publish.mock.calls[0];
  expect(input).toMatchObject({
    channelId, senderMode: 'bot', messageMode: 'classic',
    draft: { content: 'A one-time message', embeds: [] }, isTest: false, idempotencyKey: expect.any(String),
  });
  expect(input).not.toHaveProperty('templateId');
  expect(input).not.toHaveProperty('revisionId');
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByText('Fixture send recorded.')).toBeInTheDocument();
});

it('keeps unsent content across sections and uses the same key to recheck an uncertain send', async () => {
  const { publish, save } = await open(async () => ({ ok: false, code: 'MISSING_MESSAGE_ID', error: 'Unknown outcome' }));
  fireEvent.change(content(), { target: { value: 'Unsaved draft' } });
  const nav = within(screen.getByRole('navigation', { name: 'Embed Studio sections' }));
  fireEvent.click(nav.getByRole('button', { name: 'Sent' }));
  expect(screen.getByRole('region', { name: 'Publication history' })).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Schedule publication' })).not.toBeInTheDocument();
  fireEvent.click(nav.getByRole('button', { name: 'Scheduled' }));
  expect(screen.getByRole('region', { name: 'Schedule publication' })).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Publication history' })).not.toBeInTheDocument();
  fireEvent.click(nav.getByRole('button', { name: 'Compose' }));
  expect(content()).toHaveValue('Unsaved draft');
  await pick('Channel', '#general');
  fireEvent.click((await review()).getByRole('button', { name: 'Send now' }));
  expect(await screen.findByText('Delivery not confirmed')).toBeInTheDocument();
  expect(content()).toHaveValue('Unsaved draft');
  fireEvent.click(screen.getByRole('button', { name: 'Resume send' }));
  const recheck = await screen.findByRole('alertdialog', { name: 'Resume previous send?' });
  fireEvent.click(within(recheck).getByRole('button', { name: 'Resume' }));
  expect(await screen.findByText('Delivery not confirmed')).toBeInTheDocument();
  expect(publish).toHaveBeenCalledTimes(2);
  expect(publish.mock.calls[0][0].idempotencyKey).toBe(publish.mock.calls[1][0].idempotencyKey);
  expect(save).not.toHaveBeenCalled();
});

it('reuses a lost send receipt after refreshing without keeping message text in storage', async () => {
  const oldSubtle = Object.getOwnPropertyDescriptor(crypto, 'subtle');
  Object.defineProperty(crypto, 'subtle', { configurable: true, value: webcrypto.subtle });
  try {
    const message = 'Discarded sensitive draft';
    const writes = new Set<string>();
    const first = await open(async (input) => {
      writes.add(input.idempotencyKey!);
      throw new Error('Response lost after receipt');
    });
    fireEvent.change(content(), { target: { value: message } });
    await pick('Channel', '#general');
    fireEvent.click((await review()).getByRole('button', { name: 'Send now' }));
    expect(await screen.findByText('The send result could not be checked.')).toBeInTheDocument();
    expect(sessionStorage.length).toBe(1);
    expect(JSON.stringify(sessionStorage)).not.toContain(message);
    cleanup();
    const second = await open(async (input) => {
      writes.add(input.idempotencyKey!);
      return { ok: true };
    });
    fireEvent.change(content(), { target: { value: message } });
    await pick('Channel', '#general');
    fireEvent.click((await review()).getByRole('button', { name: 'Send now' }));
    expect(await screen.findByText('Fixture send recorded.')).toBeInTheDocument();
    expect(first.publish).toHaveBeenCalledTimes(1);
    expect(second.publish).toHaveBeenCalledTimes(1);
    expect(writes.size).toBe(1);
    expect(sessionStorage.length).toBe(0);
  } finally {
    if (oldSubtle) Object.defineProperty(crypto, 'subtle', oldSubtle);
    else Reflect.deleteProperty(crypto, 'subtle');
  }
});

it('applies the pinned brand to an unsent fixture message without publishing or altering content', async () => {
  const branding = { id: 'kit-id', version: 2, name: 'Video style', colors: { background: '#111111', foreground: '#ffffff', accent: '#987654' },
    assets: { cover: 'https://example.org/cover.webp' }, cta: 'Watch', layout: 'stacked' };
  const storageKey = 'intendant:fixture:brand-kits:' + guildId;
  localStorage.setItem(storageKey, JSON.stringify({ versions: [branding], placements: [{
    surface: 'studio', target: 'default', kitId: branding.id, version: 2, generation: 1, overrides: {}, kit: branding,
  }] }));
  try {
    const { publish, save } = await open();
    fireEvent.change(content(), { target: { value: 'Keep my message' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add embed' }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Keep my embed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply brand kit' }));
    expect(await screen.findByText('Video style v2 applied.')).toBeInTheDocument();
    expect(screen.getByLabelText('Accent hex (#RRGGBB)')).toHaveValue('#987654');
    expect(screen.getByLabelText('Main image URL')).toHaveValue('https://example.org/cover.webp');
    expect(content()).toHaveValue('Keep my message');
    expect(screen.getByLabelText('Title')).toHaveValue('Keep my embed');
    expect(publish).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  } finally {
    localStorage.removeItem(storageKey);
  }
});

it('sends only the active Components V2 format and suppresses role pings in test sends', async () => {
  const { publish } = await open();
  fireEvent.change(content(), { target: { value: 'Convert this message' } });
  await pick('Discord message mode', 'Components V2');
  await pick('Channel', '#general');
  const role = screen.getAllByRole('checkbox', { name: /^@/ })[0];
  expect(role).toBeDefined();
  fireEvent.click(role);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send test' })));
  expect(publish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    channelId, senderMode: 'bot', messageMode: 'components_v2', isTest: true, allowedRoleIds: [],
    draft: expect.objectContaining({
      content: '', embeds: [], linkButtons: [],
      componentsV2: [expect.objectContaining({ type: 'text_display', content: 'Convert this message' })],
    }),
  }));
  expect(screen.getByText('Fixture send recorded.')).toBeInTheDocument();
});

it('saves named Compose drafts across reloads without retaining a destination, and confirms destructive actions', async () => {
  const { save, publish } = await open(undefined, 'shelf-owner');
  fireEvent.change(content(), { target: { value: 'First draft' } });
  await pick('Channel', '#general');
  fireEvent.click(screen.getByRole('button', { name: 'Draft shelf' }));
  fireEvent.change(screen.getByLabelText('Draft name'), { target: { value: 'Launch' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save new draft' }));
  expect(screen.getByText('Draft saved.')).toBeInTheDocument();
  fireEvent.change(content(), { target: { value: 'Second draft' } });
  fireEvent.change(screen.getByLabelText('Draft name'), { target: { value: 'Follow-up' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save new draft' }));
  expect(screen.getByRole('button', { name: 'Open Follow-up' })).toBeInTheDocument();

  fireEvent.change(content(), { target: { value: 'Unsaved edits' } });
  fireEvent.click(screen.getByRole('button', { name: 'Open Launch' }));
  let dialog = within(screen.getByRole('alertdialog', { name: 'Replace the current Compose draft?' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  expect(content()).toHaveValue('Unsaved edits');
  fireEvent.click(screen.getByRole('button', { name: 'Open Launch' }));
  dialog = within(screen.getByRole('alertdialog', { name: 'Replace the current Compose draft?' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Replace and open' }));
  expect(content()).toHaveValue('First draft');
  expect(reviewButton()).toBeDisabled();
  expect(save).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();

  cleanup();
  await open(undefined, 'another-account');
  fireEvent.click(screen.getByRole('button', { name: 'Draft shelf' }));
  expect(screen.getByText('No saved drafts.')).toBeInTheDocument();

  cleanup();
  await open(undefined, 'shelf-owner');
  fireEvent.click(screen.getByRole('button', { name: 'Draft shelf' }));
  fireEvent.click(screen.getByRole('button', { name: 'Open Launch' }));
  expect(content()).toHaveValue('First draft');
  fireEvent.change(content(), { target: { value: 'Updated copy' } });
  fireEvent.click(screen.getByRole('button', { name: 'Update Launch' }));
  fireEvent.click(within(screen.getByRole('alertdialog', { name: 'Update saved draft?' })).getByRole('button', { name: 'Update draft' }));
  expect(screen.getByText('Draft updated.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Delete Launch' }));
  fireEvent.click(within(screen.getByRole('alertdialog', { name: 'Delete saved draft?' })).getByRole('button', { name: 'Delete draft' }));
  expect(screen.queryByRole('button', { name: 'Open Launch' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Open Follow-up' })).toBeInTheDocument();
  expect(content()).toHaveValue('Updated copy');
});


it('starts in V2 and builds a multi-link card without silently dropping incomplete links', async () => {
  const { publish, save } = await open(undefined, undefined, true);
  expect(screen.getByRole('combobox', { name: 'Discord message mode' })).toHaveTextContent('Components V2');
  expect(screen.queryByRole('textbox', { name: 'Message content above embeds' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Resource guide' }));
  const box = within(screen.getByRole('region', { name: 'Message review' }));
  const issue = box.getByRole('button', { name: 'Block 1.2' });
  fireEvent.click(issue);
  expect(screen.getByText('2. Link buttons', { selector: 'summary' })).toHaveFocus();
  fireEvent.change(screen.getByRole('textbox', { name: 'Link 1 URL' }), { target: { value: 'https://example.com/start' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add link' }));
  await pick('Channel', '#general');
  expect(reviewButton()).toBeDisabled();
  fireEvent.change(screen.getByRole('textbox', { name: 'Link 2 label' }), { target: { value: 'Updates' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Link 2 URL' }), { target: { value: 'https://example.com/updates' } });
  fireEvent.click(screen.getByRole('button', { name: 'Move link 2 up' }));
  expect(box.getByText('No message issues found.')).toBeInTheDocument();
  const dialog = await review();
  expect(dialog.getByText('Preview outgoing message')).toBeInTheDocument();
  const details = dialog.getByText('Preview outgoing message').parentElement!;
  await act(async () => { details.setAttribute('open', ''); fireEvent(details, new Event('toggle')); });
  expect(await dialog.findByText('Updates')).toBeVisible();
  expect(publish).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(dialog.getByRole('button', { name: 'Send now' })));
  const input = publish.mock.calls[0][0];
  expect(input.messageMode).toBe('components_v2');
  expect(input.draft?.componentsV2[0]).toMatchObject({
    type: 'container',
    blocks: [expect.objectContaining({ type: 'text_display' }), expect.objectContaining({
      type: 'action_row',
      buttons: [
        expect.objectContaining({ label: 'Updates', url: 'https://example.com/updates' }),
        expect.objectContaining({ url: 'https://example.com/start' }),
      ],
    })],
  });
  expect(save).not.toHaveBeenCalled();
});
