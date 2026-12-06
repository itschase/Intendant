// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { ActivityView } from '@/components/ActivityView';
import { ExampleModerationCase } from '@/fixture/ExampleModerationCase';
import { FIXTURE_DISCORD_AUDIT_LOGS, FIXTURE_GUILD_DETAILS, FIXTURE_GUILDS } from '@/fixture/fixture-data';

afterEach(cleanup);

const alder = FIXTURE_GUILD_DETAILS[FIXTURE_GUILDS[0].id];
const birch = FIXTURE_GUILD_DETAILS[FIXTURE_GUILDS[1].id];
const log = FIXTURE_DISCORD_AUDIT_LOGS[alder.guild.id];
const renderExampleModerationCase = (props: ComponentProps<typeof ExampleModerationCase>) => <ExampleModerationCase {...props} />;
const props = {
  detail: alder,
  isFixture: true,
  source: 'discord' as const,
  discordAudit: log,
  onSelectAudit: vi.fn(),
  renderNativeAuditAccessory: renderExampleModerationCase,
};
const trigger = () => screen.getByRole('button', { name: /view example case for member kicked/i });
const dialog = () => screen.getByRole('dialog', { name: 'Example moderation case' });
const readCase = () => within(dialog()).getByText('Case reference').parentElement!.textContent;
const open = () => fireEvent.click(trigger());
const noCase = () => expect(screen.queryByRole('dialog', { name: 'Example moderation case' })).not.toBeInTheDocument();

describe('Fixture moderation case details', () => {
  it('opens only for moderation rows and keeps a stable, explicitly synthetic reference', () => {
    render(<ActivityView {...props} />);
    expect(screen.getAllByRole('button', { name: /view example case for member/i })).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /example case for role updated/i })).not.toBeInTheDocument();
    open();
    expect(within(dialog()).getByText(/synthetic fixture only/i)).toBeVisible();
    expect(within(dialog()).getByText('Discord native audit (fixture)')).toBeVisible();
    const reference = readCase();
    expect(reference).not.toBe('Case reference');
    expect(within(dialog()).queryByRole('button', { name: /ban|save|resolve/i })).not.toBeInTheDocument();
    fireEvent.click(within(dialog()).getAllByRole('button', { name: 'Close' })[0]);
    noCase();
    open();
    expect(readCase()).toBe(reference);
  });

  it('removes the case on guild switch and creates a distinct reference when the event ID is reused', () => {
    const { rerender } = render(<ActivityView {...props} />);
    open();
    const first = readCase();
    rerender(<ActivityView {...props} detail={birch} />);
    noCase();
    expect(screen.queryByRole('button', { name: /view example case/i })).not.toBeInTheDocument();
    rerender(<ActivityView {...props} detail={birch} discordAudit={{ ...log, guildId: birch.guild.id }} />);
    open();
    expect(readCase()).not.toBe(first);
  });

  it('closes on unavailable data and never restores a stale open case', () => {
    const { rerender } = render(<ActivityView {...props} />);
    open();
    rerender(<ActivityView {...props} discordAudit={{ ...log, status: 'missing_permissions' }} />);
    noCase();
    expect(screen.queryByRole('button', { name: /view example case/i })).not.toBeInTheDocument();
    rerender(<ActivityView {...props} loadingDiscordAudit />);
    noCase();
    rerender(<ActivityView {...props} />);
    noCase();
    expect(trigger()).toBeVisible();
  });

  it('does not render or invoke a fixture-only case hook in live mode', () => {
    const renderer = vi.fn(renderExampleModerationCase);
    render(<ActivityView {...props} isFixture={false} renderNativeAuditAccessory={renderer} />);
    expect(screen.getByText('Member kicked')).toBeVisible();
    expect(screen.queryByRole('button', { name: /view example case/i })).not.toBeInTheDocument();
    expect(renderer).not.toHaveBeenCalled();
  });
});
