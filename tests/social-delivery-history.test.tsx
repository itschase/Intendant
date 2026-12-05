// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SocialAlertDeliveryRecord } from '../shared/types';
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
});

