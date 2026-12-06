// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MembersView } from '../src/components/MembersView';
import type { GuildMemberSummary, GuildMembersResponse, MemberChannelAccessResponse } from '../shared/types';

afterEach(cleanup);

const guildId = '123456789012345678';
const channelId = '123456789012345679';
const alice = '123456789012345680';
const bob = '123456789012345681';

function member(userId: string, displayName: string): GuildMemberSummary {
  return {
    userId, username: displayName.toLowerCase(), displayName, globalName: null, nick: null,
    isBot: false, joinedAt: null, pending: false, communicationDisabledUntil: null,
    userAvatarHash: null, guildAvatarHash: null, userBannerHash: null,
    avatarDecorationData: null, roleIds: [], roles: [], highestRoleName: null,
  };
}
const roster: GuildMembersResponse = {
  guild: { id: guildId, name: 'Fixture server', iconHash: null },
  status: 'available', coverageNote: 'Fixture roster', intentRequirementNote: 'Fixture intent',
  checkedAt: '2026-12-05T12:00:00Z', members: [member(alice, 'Alice'), member(bob, 'Bob')],
  hasMore: false, nextAfter: null, visibleChannels: [{ id: channelId, name: 'general', type: 0 }],
  roles: [],
};

function response(memberId: string, recommendedReview: string): MemberChannelAccessResponse {
  return {
    guildId, memberId, memberDisplayName: memberId === alice ? 'Alice' : 'Bob',
    channelId, channelName: 'general', effectiveViewChannel: true, effectiveSendMessages: false,
    isServerOwner: false, hasAdministratorBypass: false, isTimedOut: false,
    contributingFactors: [], missingInputs: [], recommendedReview,
  };
}

function deferred() {
  let resolve!: (value: MemberChannelAccessResponse) => void;
  const promise = new Promise<MemberChannelAccessResponse>((complete) => { resolve = complete; });
  return { promise, resolve };
}

function props(onExplainChannelAccess: ComponentProps<typeof MembersView>['onExplainChannelAccess']): ComponentProps<typeof MembersView> {
  const noop = () => {};
  return {
    guildId, guildName: roster.guild.name, membersData: roster, loading: false, error: null,
    isFixture: true, searchQuery: '', typeFilter: 'all', roleFilter: 'all', page: 1,
    selectedMemberId: alice, onSearchChange: noop, onTypeFilterChange: noop,
    onRoleFilterChange: noop, onPageChange: noop, onSelectMember: noop, onRefresh: noop,
    onExplainChannelAccess,
  };
}

function check() {
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Check channel access' }));
}

describe('Members channel access request scope', () => {
  it('does not let a pending request block or overwrite the next member check', async () => {
    const first = deferred();
    const second = deferred();
    const explain = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const base = props(explain);
    const view = render(<MembersView {...base} />);

    check();
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Checking access…' })).toHaveProperty('disabled', true);
    view.rerender(<MembersView {...base} selectedMemberId={bob} />);
    check();
    expect(explain.mock.calls).toEqual([[alice, channelId], [bob, channelId]]);
    await act(async () => second.resolve(response(bob, 'Bob result')));
    expect(screen.getByText('Bob result')).toBeTruthy();
    await act(async () => first.resolve(response(alice, 'Old Alice result')));
    expect(screen.getByText('Bob result')).toBeTruthy();

    view.rerender(<MembersView {...base} />);
    expect(screen.queryByText('Old Alice result')).toBeNull();
    expect(screen.queryByText('Bob result')).toBeNull();
  });

  it('rejects a response for another server and resets a valid result when the roster refreshes', async () => {
    const explain = vi.fn()
      .mockResolvedValueOnce({ ...response(alice, 'Wrong server result'), guildId: bob })
      .mockResolvedValueOnce(response(alice, 'Verified fixture result'));
    const base = props(explain);
    const view = render(<MembersView {...base} />);
    check();
    expect(await screen.findByText('Could not confirm access for this member and channel. Check again.')).toBeTruthy();
    expect(screen.queryByText('Wrong server result')).toBeNull();
    check();
    expect(await screen.findByText('Verified fixture result')).toBeTruthy();
    view.rerender(<MembersView {...base} loading />);
    view.rerender(<MembersView {...base} membersData={{ ...roster, checkedAt: '2026-12-05T12:01:00Z' }} />);
    expect(screen.queryByText('Verified fixture result')).toBeNull();
  });
});
