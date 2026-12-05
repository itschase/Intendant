// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SocialAlertDeliveryRecord, SocialAlertMessage } from '../shared/types';
import { SocialDeliveryHistory } from '../src/components/SocialDeliveryHistory';

const makeDelivery = (number: number): SocialAlertDeliveryRecord => ({
  id: 'delivery-' + number,
  guildId: 'guild-1',
  ruleId: 'rule-1',
  ruleName: 'YouTube uploads',
  provider: 'youtube',
  providerEventId: 'event-' + number,
  eventTitle: 'Upload ' + number,
  publicationId: 'publication-' + number,
  status: 'sent',
  discordMessageId: 'message-' + number,
  errorMessage: null,
  isTest: number === 3,
  createdAt: '2026-11-02T18:00:00.000Z',
  updatedAt: '2026-11-02T18:00:00.000Z',
});

beforeAll(() => {
  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});
afterEach(cleanup);

describe('Social alert delivery history', () => {
  it('shows five per page, removes a selection across pages, and retains failed or removed records appropriately', async () => {
    const snapshot = Array.from({ length: 6 }, (_, index) => makeDelivery(index + 1));
    let records = [...snapshot];
    const onLoadPage = vi.fn(async (requested: number, _provider?: string, includeRemoved?: boolean) => {
      const rows = records.filter((row) => includeRemoved || !row.messageRemoved);
      const page = Math.min(requested, Math.max(1, Math.ceil(rows.length / 5)));
      return { page, total: rows.length, pageSize: 5, deliveries: rows.slice((page - 1) * 5, page * 5) };
    });
    let attempts = 0;
    const onRemove = vi.fn(async (ids: string[]) => {
      attempts++;
      const failed = attempts === 1 ? [{ id: 'delivery-6', message: 'Discord did not respond.' }] : [];
      const removedIds = ids.filter((id) => !failed.some((item) => item.id === id));
      records = records.map((row) => removedIds.includes(row.id) ? { ...row, messageRemoved: true } : row);
      return { removedIds, failed };
    });
    render(<SocialDeliveryHistory guildName="Example guild" latest={snapshot} onLoadPage={onLoadPage} onRemove={onRemove} />);
    expect(await screen.findAllByRole('listitem')).toHaveLength(5);
    expect(screen.getByText('Page 1 of 2 · 6 deliveries')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Upload 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Page 2 of 2 · 6 deliveries')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select removable messages on this page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove selected' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Remove 2 Discord messages?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove messages' }));
    expect(await screen.findByText('Page 1 of 1 · 5 deliveries')).toBeTruthy();
    expect(onRemove).toHaveBeenNthCalledWith(1, ['delivery-1', 'delivery-6']);
    expect(screen.getByText('1 selected')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Discord did not respond.');
    expect(screen.queryByText('Upload 1')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove selected' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove message' }));
    expect(await screen.findByText('Page 1 of 1 · 4 deliveries')).toBeTruthy();
    expect(onRemove).toHaveBeenNthCalledWith(2, ['delivery-6']);
    expect(screen.queryByText('1 selected')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include removed messages' }));
    expect(await screen.findByText('Upload 1')).toBeTruthy();
    expect(screen.getByText('Removed')).toBeTruthy();
    await waitFor(() => expect(onLoadPage).toHaveBeenLastCalledWith(1, undefined, true));
  });

  it('refreshes eligible posts in place without an editor or repost', async () => {
    const refresh = vi.fn(async () => {});
    render(<SocialDeliveryHistory guildName="Example guild" latest={[
      { ...makeDelivery(1), canEdit: true }, { ...makeDelivery(2), canEdit: true, messageRemoved: true },
    ]} onRefreshMessage={refresh} />);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh Discord message: Upload 1' }));
    expect(await screen.findByText('Discord message refreshed in place.')).toBeVisible();
    expect(refresh).toHaveBeenCalledExactlyOnceWith('delivery-1');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Refresh Discord message: Upload 2' })).toBeNull();
  });

  it('updates a selected delivery without posting again or leaving its history page', async () => {
    const snapshot = Array.from({ length: 6 }, (_, index) => makeDelivery(index + 1));
    snapshot[5].canEdit = true;
    let records = [...snapshot];
    const loadPage = vi.fn(async (page: number) => ({
      page, pageSize: 5, total: records.length, deliveries: records.slice((page - 1) * 5, page * 5),
    }));
    const details = {
      deliveryId: 'delivery-6', provider: 'youtube' as const, eventTitle: 'Upload 6', channelName: 'video-alerts',
      message: { layout: 'compact' as const, title: 'Original heading', body: '', linkLabel: '', accentColor: '#52525b' },
      previewVariables: { 'event.title': 'Actual upload title', 'event.url': 'https://www.youtube.com/watch?v=jNQXAC9IVRw' },
    };
    const loadMessage = vi.fn(async () => details);
    const saveMessage = vi.fn(async (_id: string, message: SocialAlertMessage) => {
      records = records.map((row) => row.id === 'delivery-6' ? { ...row, status: 'edited' } : row);
      return { ...details, message };
    }).mockRejectedValueOnce(new Error('Discord timed out. Check the existing post and try again.'));
    const remove = vi.fn(async () => ({ removedIds: [], failed: [] }));
    render(<SocialDeliveryHistory guildName="Example guild" latest={snapshot} onLoadPage={loadPage}
      onRemove={remove} onLoadMessage={loadMessage} onSaveMessage={saveMessage} />);
    await screen.findByText('Page 1 of 2 · 6 deliveries');
    expect(screen.queryByRole('button', { name: 'Edit Discord message: Upload 1' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Discord message: Upload 6' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit sent Discord message' });
    expect(await within(dialog).findByText('Destination: #video-alerts')).toBeTruthy();
    expect(within(dialog).getByText(/No new post, role ping, or alert rule change/)).toBeTruthy();
    expect(loadMessage).toHaveBeenCalledExactlyOnceWith('delivery-6');
    const heading = within(dialog).getByRole('textbox', { name: 'Heading (optional)' }) as HTMLInputElement;
    const save = within(dialog).getByRole('button', { name: 'Save changes' }) as HTMLButtonElement;
    expect(heading.value).toBe('Original heading');
    expect(save.disabled).toBe(true);
    fireEvent.change(heading, { target: { value: '' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Message text' }), { target: { value: '## {{event.title}}' } });
    fireEvent.click(save);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Discord timed out');
    expect(heading.value).toBe('');
    expect(within(dialog).getByText('Actual upload title')).toBeTruthy();
    fireEvent.click(save);
    expect(await screen.findByText('Discord message updated in place.')).toBeTruthy();
    expect(await screen.findByText('Page 2 of 2 · 6 deliveries')).toBeTruthy();
    expect(screen.getByText('edited')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove Discord message: Upload 6' })).toBeTruthy();
    expect(saveMessage).toHaveBeenLastCalledWith('delivery-6', { ...details.message, title: '', body: '## {{event.title}}' });
    expect(remove).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
