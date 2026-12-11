import { describe, expect, it } from 'vitest';
import { MIN_STICKY_INTERVAL_MS, planChannelAutomation, type ChannelAutomationConfig, type ChannelMessageEvent } from '../shared/channel-automation-plan';

const guildId = '130000000000000001';
const channelId = '130000000000000002';
const config: ChannelAutomationConfig = {
  guildId, channelId, revision: 1, active: true,
  reaction: { emoji: '👋' }, thread: { name: ' Discussion ' },
  sticky: { content: 'Start here. @everyone', everyMessages: 2, minimumIntervalMs: MIN_STICKY_INTERVAL_MS },
};
const event = (index: number, observedAtMs = 1000 * index): ChannelMessageEvent => ({
  guildId, channelId, messageId: String(130000000000000010n + BigInt(index)),
  observedAtMs, author: 'human', kind: 'ordinary',
});
const allowed = { addReaction: true, createThread: true, sendSticky: true };

describe('channel automation planning', () => {
  it('confines actions to the configured channel and never plans an action for a bot, webhook, system, or unknown event', () => {
    for (const changed of [
      { guildId: '130000000000000003' },
      { channelId: '130000000000000004' },
      { messageId: 'bad' },
      { author: 'bot' },
      { author: 'webhook' },
      { author: 'unknown' },
      { kind: 'system' },
      { kind: 'unknown' },
    ] as const) {
      expect(planChannelAutomation(config, { ...event(1), ...changed }, null, allowed))
        .toEqual({ accepted: false, reason: 'ineligible' });
    }
    expect(planChannelAutomation({ ...config, active: false }, event(1), null, allowed))
      .toEqual({ accepted: false, reason: 'ineligible' });
  });

  it('plans independently by capability, does not include message body, and produces stable action keys across config revisions', () => {
    const input = event(1);
    const a = planChannelAutomation(config, input, null, { ...allowed, createThread: false });
    expect(a).toMatchObject({ accepted: true, actions: [{ type: 'reaction', emoji: '👋', id: expect.stringMatching(/:reaction$/) }] });
    const b = planChannelAutomation({ ...config, revision: 2 }, input, null, allowed);
    expect(b).toMatchObject({ accepted: true, actions: [
      { type: 'reaction', emoji: '👋', id: a.accepted ? a.actions[0]?.id : 'not-accepted' },
      { type: 'thread', name: 'Discussion', id: expect.stringMatching(/:thread$/) },
    ] });
  });

  it('keeps the sticky notice quiet during bursts and schedules only one replacement when the interval has passed', () => {
    let cursor = null;
    const seen: number[] = [];
    for (const [index, time] of [[1, 1000], [2, 2000], [3, 3000], [4, 4000], [5, 5000], [6, 32000]]) {
      const next = planChannelAutomation(config, event(index, time), cursor, allowed);
      if (!next.accepted) throw new Error(next.reason);
      cursor = next.cursor;
      const sticky = next.actions.filter(action => action.type === 'sticky');
      if (sticky.length) {
        seen.push(index);
        expect(sticky).toMatchObject([{ content: 'Start here. @everyone', suppressMentions: true }]);
      }
    }
    expect(seen).toEqual([2, 6]);
  });

  it('ignores replayed and out-of-order IDs, and saturates the sticky count without building a retry backlog', () => {
    const first = planChannelAutomation(config, event(3), null, { ...allowed, sendSticky: false });
    if (!first.accepted) throw new Error(first.reason);
    for (const old of [event(2), event(3)]) {
      expect(planChannelAutomation(config, old, first.cursor, allowed)).toEqual({ accepted: false, reason: 'replayed' });
    }
    const second = planChannelAutomation(config, event(4), first.cursor, { ...allowed, sendSticky: false });
    if (!second.accepted) throw new Error(second.reason);
    const third = planChannelAutomation(config, event(5), second.cursor, { ...allowed, sendSticky: false });
    expect(third).toMatchObject({
      accepted: true,
      actions: [{ type: 'reaction' }, { type: 'thread' }],
      cursor: { stickyCount: 2, lastStickyScheduledAtMs: null },
    });
  });

  it('rejects malformed reaction, thread, and sticky settings instead of accepting a partial action set', () => {
    for (const bad of [
      { reaction: { emoji: '__' } },
      { thread: { name: 'line\nbreak' } },
      { sticky: { content: 'Notice', everyMessages: 0, minimumIntervalMs: MIN_STICKY_INTERVAL_MS } },
      { sticky: { content: ' '.repeat(2001), everyMessages: 1, minimumIntervalMs: 0 } },
      { revision: 0 },
    ]) {
      expect(planChannelAutomation({ ...config, ...bad }, event(1), null, allowed)).toEqual({
        accepted: false, reason: 'invalid_settings',
      });
    }
  });
});
