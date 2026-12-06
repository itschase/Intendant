// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ExampleTicketQueue } from '@/fixture/ExampleTicketQueue';
import {
  createExampleTicketQueue,
  EXAMPLE_TICKET_LIMIT,
  updateExampleTicketQueue,
} from '@/fixture/example-ticket-state';

afterEach(cleanup);

const alderId = '100000000000001001';
const birchId = '100000000000001002';

describe('fixture ticket lifecycle', () => {
  it('applies only the valid transition from the original server and ignores duplicates and foreign references', () => {
    const initial = createExampleTicketQueue(alderId);
    const reference = initial.tickets[0].reference;
    expect(updateExampleTicketQueue(initial, { guildId: alderId, type: 'close', reference })).toBe(initial);
    expect(updateExampleTicketQueue(initial, { guildId: alderId, type: 'reopen', reference })).toBe(initial);
    expect(updateExampleTicketQueue(initial, { guildId: birchId, type: 'open' })).toBe(initial);
    expect(updateExampleTicketQueue(initial, { guildId: birchId, type: 'claim', reference })).toBe(initial);
    const birch = createExampleTicketQueue(birchId);
    expect(updateExampleTicketQueue(birch, { guildId: birchId, type: 'claim', reference })).toBe(birch);

    const claimed = updateExampleTicketQueue(initial, { guildId: alderId, type: 'claim', reference });
    expect(claimed.tickets[0]).toMatchObject({ reference, status: 'claimed' });
    expect(initial.tickets[0].status).toBe('open');
    expect(updateExampleTicketQueue(claimed, { guildId: alderId, type: 'claim', reference })).toBe(claimed);
    const closed = updateExampleTicketQueue(claimed, { guildId: alderId, type: 'close', reference });
    expect(closed.tickets[0]).toMatchObject({ reference, status: 'closed' });
    const reopened = updateExampleTicketQueue(closed, { guildId: alderId, type: 'reopen', reference });
    expect(reopened.tickets[0]).toMatchObject({ reference, status: 'open' });
  });

  it('bounds the example queue and keeps references deterministic and unique', () => {
    let state = createExampleTicketQueue(alderId);
    for (let i = state.tickets.length; i < EXAMPLE_TICKET_LIMIT; i += 1) {
      state = updateExampleTicketQueue(state, { guildId: alderId, type: 'open' });
    }
    expect(state.tickets).toHaveLength(EXAMPLE_TICKET_LIMIT);
    expect(new Set(state.tickets.map(({ reference }) => reference)).size).toBe(EXAMPLE_TICKET_LIMIT);
    expect(state.tickets[3].reference).toBe('EXAMPLE:' + alderId + ':TICKET:4');
    expect(updateExampleTicketQueue(state, { guildId: alderId, type: 'open' })).toBe(state);
  });

  it('moves a sample between labeled queues, retains focus, and drops synthetic state on guild switch', () => {
    const { rerender } = render(<ExampleTicketQueue guildId={alderId} guildName="Example Alder" />);
    const openDialog = () => fireEvent.click(screen.getByRole('button', { name: 'Example ticket queue' }));
    const section = (name: string) => within(screen.getByRole('region', { name }));
    const subject = 'Example support question 4';

    openDialog();
    expect(screen.getByText(/Synthetic tickets for Example Alder/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open sample ticket' }));
    const claim = section('Open tickets').getByRole('button', { name: 'Claim ticket: ' + subject });
    fireEvent.click(claim);
    const close = section('Claimed tickets').getByRole('button', { name: 'Close ticket: ' + subject });
    expect(close).toHaveFocus();
    fireEvent.click(close);
    const reopen = section('Closed tickets').getByRole('button', { name: 'Reopen ticket: ' + subject });
    expect(reopen).toHaveFocus();
    fireEvent.click(reopen);
    expect(section('Open tickets').getByRole('button', { name: 'Claim ticket: ' + subject })).toHaveFocus();

    rerender(<ExampleTicketQueue guildId={birchId} guildName="Example Birch" />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    openDialog();
    expect(screen.getByText(/Synthetic tickets for Example Birch/)).toBeInTheDocument();
    expect(screen.queryByText(subject)).not.toBeInTheDocument();
    expect(screen.getByText('EXAMPLE:' + birchId + ':TICKET:1')).toBeInTheDocument();
    expect(screen.queryByText('EXAMPLE:' + alderId + ':TICKET:1')).not.toBeInTheDocument();
  });
});
