// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ChannelAutomationsSettings } from '../src/components/ChannelAutomationsSettings';
import type { ChannelAutomationSetting } from '../shared/channel-automation-settings';

const guild = '170000000000000101';
const channel = '170000000000000201';
const checked = [{ id: channel, name: 'discussions', type: 'text' as const, canSend: true,
  canEmbed: true, canAttach: true, canManageWebhooks: true }];
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function openPanel() {
  const summary = screen.getByText('Channel automations');
  const panel = summary.parentElement as HTMLDetailsElement;
  panel.open = true;
  fireEvent(panel, new Event('toggle'));
}

it('loads on demand, saves an enabled draft, and restores it and its outcomes on reload', async () => {
  let saved: ChannelAutomationSetting | null = null;
  const request = vi.fn<typeof fetch>(async (_input, init) => {
    if (init?.method === 'POST') {
      saved = { ...JSON.parse(String(init.body)), revision: 1 };
    }
    return Response.json({ scopedChannelIds: [channel], settings: saved ? [saved] : [],
      recent: saved ? [{ channelId: channel, messageId: '170000000000000301', action: 'thread',
        status: 'already_exists', attemptedAt: 1796947200000 }] : [] });
  });
  vi.stubGlobal('fetch', request);
  const renderPanel = () => render(<ChannelAutomationsSettings guildId={guild} csrfToken="fixture" channels={checked} />);
  const pickChannel = async () => {
    fireEvent.click(await screen.findByRole('combobox', { name: 'Automation channel' }));
    fireEvent.click(await screen.findByRole('option', { name: /discussions/ }));
  };
  const first = renderPanel();
  expect(request).not.toHaveBeenCalled();
  openPanel();
  await pickChannel();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  fireEvent.change(screen.getByRole('textbox', { name: 'Thread name' }), { target: { value: 'Discuss here' } });
  fireEvent.click(screen.getByRole('switch', { name: 'Enable automation' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Thread already exists')).toBeVisible();
  expect(saved).toMatchObject({ channelId: channel, threadName: 'Discuss here', reaction: '', enabled: true });
  first.unmount();
  renderPanel();
  openPanel();
  await pickChannel();
  expect(screen.getByRole('textbox', { name: 'Thread name' })).toHaveValue('Discuss here');
  expect(screen.getByRole('switch', { name: 'Enable automation' })).toBeChecked();
  expect(screen.getByRole('button', { name: 'Pause' })).toBeEnabled();
});
