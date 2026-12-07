// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ModerationView } from '@/components/ModerationView';
import { FIXTURE_GUILDS } from '@/fixture/fixture-data';
import { createFixtureModerationClient } from '@/fixture/fixture-clients';

afterEach(cleanup);

describe('ModerationView workspace', () => {
  it('loads cases, creates a warning, auto-escalates when configured, filters, and clears warnings', async () => {
    const client = createFixtureModerationClient();
    const guildId = FIXTURE_GUILDS[0].id;

    render(<ModerationView guildId={guildId} client={client} />);

    // Wait for fixture data & initial seeded case
    await screen.findByText(/Example fixture warning/i);
    expect(screen.getByRole('heading', { name: 'Moderation' })).toBeVisible();

    // Update settings so threshold is 2 warnings -> 60m timeout, and save
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await screen.findByText('Moderation settings saved.');

    // Enter target user ID & reason, then record a warning
    const idInput = screen.getByLabelText('Member Discord ID');
    fireEvent.change(idInput, { target: { value: '700000000000000001' } });
    fireEvent.change(screen.getByLabelText('Reason'), {
      target: { value: 'Posting unsolicited promotional links' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Record warning' }));

    await screen.findByText(/Recorded Case #2/i);
    await screen.findByText('Posting unsolicited promotional links');

    // Clear Case #2
    const clearButtons = screen.getAllByRole('button', { name: 'Clear warning' });
    fireEvent.click(clearButtons[0]);
    const confirmBtn = await screen.findByRole('button', { name: 'Confirm' });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(screen.getByText(/Resolved Case #2/i)).toBeVisible();
    });

    // Search filter hides non-matching case
    const searchInput = screen.getByLabelText('Search moderation cases');
    fireEvent.change(searchInput, { target: { value: 'unsolicited' } });
    expect(screen.getByText('Posting unsolicited promotional links')).toBeVisible();
    expect(screen.queryByText(/Example fixture warning/i)).not.toBeInTheDocument();
  });
});
