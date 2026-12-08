// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SetupView } from '@/components/SetupView';
import { FIXTURE_GUILD_DETAILS, FIXTURE_GUILDS } from '@/fixture/fixture-data';
import { setupProgressKey } from '@/lib/setup-progress';

const base = FIXTURE_GUILD_DETAILS[FIXTURE_GUILDS[0].id];
const second = FIXTURE_GUILD_DETAILS[FIXTURE_GUILDS[1].id];
const owner = { ...base, userAuthority: { ...base.userAuthority, authorized: true, reason: 'owner' as const } };
const props = {
  accountId: 'operator-a',
  isFixture: false,
  isRefreshing: false,
  isToggling: false,
  actionError: null,
  refreshFeedback: null,
  actionFeedback: null,
  onRefreshDiagnostics: vi.fn(),
  onToggleDiagnostics: vi.fn(),
  onRoleSetupOpened: vi.fn(),
};

function goals() { return within(screen.getByRole('region', { name: 'What are you setting up?' })); }
function chooseCreator() { fireEvent.click(goals().getByRole('button', { name: 'Creator Hub' })); }
function firstCreatorItem() { return goals().getByRole('checkbox', { name: 'Add your creator profiles' }); }

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  window.localStorage.clear();
});

it('resumes the selected goal and checked items after navigation without doing a Discord check', () => {
  const room = render(<SetupView {...props} detail={owner} />);
  chooseCreator();
  fireEvent.click(firstCreatorItem());
  room.unmount();

  render(<SetupView {...props} detail={owner} />);
  expect(goals().getByRole('button', { name: 'Creator Hub' })).toHaveAttribute('aria-pressed', 'true');
  expect(firstCreatorItem()).toBeChecked();
  expect(goals().getByText(/1\/3/)).toBeVisible();
  expect(goals().getByRole('link', { name: 'Open Creator Hub' })).toHaveAttribute('href', '/app/servers/' + base.guild.id + '/creator-hub');
  expect(props.onRefreshDiagnostics).not.toHaveBeenCalled();
  expect(props.onToggleDiagnostics).not.toHaveBeenCalled();
});

it('isolates the checklist by account, server, fixture, and current authority', () => {
  const room = render(<SetupView {...props} detail={owner} />);
  chooseCreator();
  fireEvent.click(firstCreatorItem());

  function expectIsolated() {
    expect(goals().getByRole('button', { name: 'Welcome and goodbye' })).toHaveAttribute('aria-pressed', 'true');
    chooseCreator();
    expect(firstCreatorItem()).not.toBeChecked();
  }

  room.rerender(<SetupView {...props} detail={owner} accountId="operator-b" />);
  expectIsolated();
  room.rerender(<SetupView {...props} detail={{ ...second, userAuthority: owner.userAuthority }} />);
  expectIsolated();
  room.rerender(<SetupView {...props} detail={owner} isFixture />);
  expectIsolated();

  room.rerender(<SetupView {...props} detail={{ ...owner, userAuthority: { ...owner.userAuthority, authorized: false, reason: 'revoked_or_missing' } }} />);
  expect(goals().queryByRole('checkbox')).not.toBeInTheDocument();
  expect(goals().queryByRole('link')).not.toBeInTheDocument();

  room.rerender(<SetupView {...props} detail={owner} />);
  expect(firstCreatorItem()).toBeChecked();
});

it('clears the selected goal and progress only after confirmation', () => {
  const room = render(<SetupView {...props} detail={owner} />);
  chooseCreator();
  fireEvent.click(firstCreatorItem());
  fireEvent.click(goals().getByRole('button', { name: 'Clear setup progress' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(firstCreatorItem()).toBeChecked();
  fireEvent.click(goals().getByRole('button', { name: 'Clear setup progress' }));
  fireEvent.click(screen.getByRole('button', { name: 'Clear progress' }));
  expect(goals().getByRole('button', { name: 'Welcome and goodbye' })).toHaveAttribute('aria-pressed', 'true');
  expect(window.localStorage.getItem(setupProgressKey(base.guild.id, props.accountId, false)!)).toBeNull();
  room.unmount();
  render(<SetupView {...props} detail={owner} />);
  chooseCreator();
  expect(firstCreatorItem()).not.toBeChecked();
});

it('keeps a usable in-memory checklist when storage is blocked', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
  render(<SetupView {...props} detail={owner} />);
  chooseCreator();
  fireEvent.click(firstCreatorItem());
  expect(firstCreatorItem()).toBeChecked();
  expect(goals().getByRole('alert')).toHaveTextContent('Browser storage may be blocked');
  expect(goals().getByText(/for this visit only/)).toBeInTheDocument();
});
