import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DeterministicClock,
  FakeAdapter,
  parseMaxOperations,
  replay,
  runScenario,
} from '../../scripts/operation-budget/harness.mjs';

const cliPath = join(dirname(fileURLToPath(import.meta.url)), '../../scripts/operation-budget/replay.mjs');

describe('offline operation-budget replay', () => {
  it('replays idle work with deterministic timestamps', async () => {
    const report = await runScenario('idle');
    expect(report.counts).toMatchObject({ scheduled: 2, requests: 2, applied: 2, duplicates: 0 });
    expect(report.now).toBe(60_000);
    expect(report.counts.cfDurationMs).toBe(100);
  });

  it('keeps a pure idle gap silent with zero modeled work', async () => {
    const clock = new DeterministicClock();
    const adapter = new FakeAdapter({ clock });
    // Pure elapsed time with no events scheduled.
    const report = await replay([], { clock, adapter, until: 3600_000 });
    expect(report.now).toBe(3600_000);
    expect(adapter.calls).toHaveLength(0);
    expect(report.counts).toMatchObject({
      scheduled: 0,
      requests: 0,
      applied: 0,
      modeledRows: 0,
      cfDurationMs: 0,
      retries: 0,
      backlog: 0,
      duplicates: 0,
      modeledEstimateUsd: 0,
    });
    // Scheduled polling comparator stays explicitly separate from the idle gap.
    const polling = await runScenario('idle');
    expect(polling.counts.requests).toBe(2);
    expect(polling.counts.cfDurationMs).toBeGreaterThan(0);
  });

  it('rate-limits a burst without live calls', async () => {
    const report = await runScenario('burst');
    expect(report.counts).toMatchObject({ scheduled: 8, requests: 8, applied: 3, rateLimited: 5 });
    expect(report.calls).toHaveLength(8);
  });

  it('deduplicates replayed event IDs', async () => {
    const report = await runScenario('duplicates');
    expect(report.counts).toMatchObject({ scheduled: 5, requests: 2, applied: 2, duplicates: 3 });
    expect(report.calls.map((call: { id: string }) => call.id)).toEqual(['replay-1', 'replay-2']);
  });

  it('records outage attempts and recovery retries', async () => {
    const report = await runScenario('outage-recovery', { outage: [[0, 500]] });
    // retry-1 (0) -> outage, retry-1 (1000) -> applied, new-1 (1100) -> applied
    expect(report.counts).toMatchObject({ requests: 3, applied: 2, outages: 1, retries: 1, backlog: 0 });
    expect(report.calls.map((call: { timestamp: number }) => call.timestamp)).toEqual([0, 1000, 1100]);
  });

  it('fails explicitly when unique work exceeds the operation budget', async () => {
    const clock = new DeterministicClock();
    const adapter = new FakeAdapter({ clock });
    await expect(replay([
      { id: 'one', at: 0 },
      { id: 'two', at: 1 },
    ], { clock, adapter, maxOperations: 1 })).rejects.toEqual(
      expect.objectContaining({ name: 'OperationBudgetExceeded', limit: 1 }),
    );
    expect(adapter.calls).toHaveLength(1);
  });

  it('calculates modeled cost based on duration and requests', async () => {
    const report = await runScenario('idle');
    // 2 requests * $0.15/1M = 0.0000003
    // 2 requests * 50ms = 100ms wall time
    // 100ms at 128MB = 0.0000128 GB-s
    // 0.0000128 GB-s * $12.50/1M = 0.00000016
    // Total = 0.00000046
    expect(report.counts.modeledEstimateUsd).toBeGreaterThan(0);
    expect(report.counts.modeledEstimateUsd).toBe(0.00000046);
  });

  it('reports backlog for unique events never applied', async () => {
    const report = await runScenario('outage-recovery', { outage: [[0, 2000]] });
    // all fail
    expect(report.counts.applied).toBe(0);
    expect(report.counts.backlog).toBe(2); // retry-1 and new-1
  });

  it('enforces per-server fairness: noisy server does not starve quiet server', async () => {
    // Noisy server generates 10 events, quiet server generates 2.
    // Rate limit: 2 events per window.
    const report = await runScenario('fairness-backpressure', { perServerRateLimit: { maxCalls: 2, windowMs: 1_000 } });

    // Noisy should hit the limit, but quiet should be processed if scheduled in the same window,
    // assuming per-server isolation.
    // Actually, per-server isolation means noisy server can't block quiet server.
    const noisy = report.counts.perServer['server-noisy'];
    const quiet = report.counts.perServer['server-quiet'];

    expect(noisy.applied).toBe(2);
    expect(quiet.applied).toBe(2);
  });

  it('handles cross-server duplicate IDs independently', async () => {
    const report = await runScenario('cross-server-duplicates');
    expect(report.counts.applied).toBe(2);
    expect(report.counts.perServer['server-alpha'].applied).toBe(1);
    expect(report.counts.perServer['server-beta'].applied).toBe(1);
  });

  it('reports backlog for unique events never applied', async () => {
    const report = await runScenario('outage-recovery', { outage: [[0, 2000]] });
    // all fail
    expect(report.counts.applied).toBe(0);
    expect(report.counts.backlog).toBe(2); // retry-1 and new-1
  });

  it('measures quota, backlog and recovery transitions separately per server', async () => {
    const events = [
      { id: 'r-1', at: 0, serverId: 'guild-a' },
      { id: 'r-1', at: 1_000, serverId: 'guild-a' },
      { id: 'n-1', at: 1_100, serverId: 'guild-a' },
      { id: 'q-1', at: 0, serverId: 'guild-b' },
    ];
    const clock = new DeterministicClock();
    const adapter = new FakeAdapter({
      clock,
      outage: [[0, 500]],
      perServerRateLimit: { maxCalls: 5, windowMs: 1_000 },
    });
    const report = await replay(events, { clock, adapter });

    const guildA = report.counts.perServer['guild-a'];
    const guildB = report.counts.perServer['guild-b'];
    // Recovery transition is measured per server: guild-a retried r-1 after the outage and recovered;
    // guild-b's failed q-1 was never retried and remains in its own backlog.
    expect(guildA).toMatchObject({ outages: 1, retries: 1, applied: 2, backlog: 0 });
    expect(guildB).toMatchObject({ outages: 1, retries: 0, applied: 0, backlog: 1 });
  });

  it('is independent of the order events are scheduled in the fixture', async () => {
    const events = [
      { id: 'ev-b', at: 10 },
      { id: 'ev-a', at: 0 },
    ];
    const first = await runScenario('order-independence');
    const clock = new DeterministicClock();
    const adapter = new FakeAdapter({ clock });
    const reversed = await replay([events[1], events[0]], { clock, adapter });
    expect(reversed.counts.applied).toBe(first.counts.applied);
    expect(reversed.calls.map((call: { id: string; timestamp: number }) => call.id)).toEqual(
      first.calls.map((call: { id: string; timestamp: number }) => call.id),
    );
  });

  it('isolates a skewed burst so one server cannot starve another', async () => {
    const report = await runScenario('skewed-burst', { perServerRateLimit: { maxCalls: 2, windowMs: 1_000 } });
    const heavy = report.counts.perServer['server-heavy'];
    const light = report.counts.perServer['server-light'];
    // Heavy server is backpressured to its per-server quota; the light server is unaffected.
    expect(heavy.rateLimited).toBeGreaterThan(0);
    expect(light.rateLimited).toBe(0);
    expect(light.applied).toBe(1);
  });

  it('emits valid JSON only when --json is set', () => {
    const stdout = execFileSync(process.execPath, [cliPath, '--json'], { encoding: 'utf8' });
    const parsed = JSON.parse(stdout);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed.length).toBeGreaterThan(0);
    for (const entry of parsed) {
      expect(entry).toHaveProperty('scenario');
      expect(entry).toHaveProperty('counts');
    }
  });

  function runCliJson(...extra: string[]) {
    try {
      const stdout = execFileSync(process.execPath, [cliPath, '--json', ...extra], { encoding: 'utf8' });
      return { status: 0 as number, stdout, stderr: '' };
    } catch (error: unknown) {
      const err = error as { status?: number; stdout?: string; stderr?: string };
      return { status: err.status ?? -1, stdout: err.stdout ?? '', stderr: err.stderr ?? '' };
    }
  }

  it('exits nonzero when maxOperations is deliberately exceeded', () => {
    const result = runCliJson('--max-operations=1', 'burst');
    expect(result.status).toBe(1);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.error).toMatch(/operation budget exceeded: 1/);
  });

  it('parses --max-operations as a positive integer or rejects it', () => {
    expect(parseMaxOperations(undefined)).toBe(undefined);
    expect(parseMaxOperations('1')).toBe(1);
    expect(parseMaxOperations('100')).toBe(100);
    for (const bad of ['0', 'abc', '', '-3', '2.5', ' 5', '5 ']) {
      expect(() => parseMaxOperations(bad)).toThrow(TypeError);
    }
  });

  it('rejects a malformed, non-positive, or unsafe --max-operations before any scenario runs', () => {
    for (const bad of ['0', 'abc', '', '-3', '2.5']) {
      const result = runCliJson(`--max-operations=${bad}`, 'burst');
      // Distinct usage error (2), not the runtime budget-exceeded path (1).
      expect(result.status).toBe(2);
      const parsed = JSON.parse(result.stdout);
      expect(parsed.error).toMatch(/must be a positive integer/);
    }
  });

  it('applies backpressure to the default skewed burst without starving the quiet guild', async () => {
    const report = await runScenario('skewed-burst');
    const heavy = report.counts.perServer['server-heavy'];
    const light = report.counts.perServer['server-light'];
    // The default (no explicit perServerRateLimit) now backpressures the heavy server.
    expect(heavy.rateLimited).toBeGreaterThan(0);
    expect(light.rateLimited).toBe(0);
    expect(light.applied).toBe(1);
  });

  it('counts outage calls against the per-window quota like the prior full-history scan', async () => {
    const clock = new DeterministicClock();
    const adapter = new FakeAdapter({
      clock,
      outage: [[0, 50]],
      rateLimit: { maxCalls: 2, windowMs: 1_000 },
    });
    // t=0 is an outage but still counts against the window-0 total, so the later
    // non-outage call at t=100 (window total now 3) exceeds maxCalls=2 and is rate-limited.
    const results: Array<{ status: string }> = [];
    for (const at of [0, 50, 100]) {
      clock.advanceTo(at);
      results.push(await adapter.apply({ id: `e-${at}`, at }));
    }
    expect(results.map((r) => r.status)).toEqual(['outage', 'applied', 'rate_limited']);
  });
});

describe('review regressions', () => {
  it('keeps delimiter-containing identities separate and clears only recovered backlog', async () => {
    const clock = new DeterministicClock();
    const adapter = new FakeAdapter({ clock, outage: [[0, 10]] });
    const result = await replay([
      { id: 'c', serverId: 'a:b', at: 0 },
      { id: 'b:c', serverId: 'a', at: 2 },
      { id: 'c', serverId: 'a:b', at: 4 },
      { id: 'b:c', serverId: 'a', at: 11 },
      { id: 'b:c', serverId: 'a', at: 12 },
    ], { clock, adapter });
    expect(result.counts).toMatchObject({ requests: 4, retries: 2, duplicates: 1, backlog: 1 });
    expect(result.counts.perServer['a:b'].backlog).toBe(1);
    expect(result.counts.perServer.a.backlog).toBe(0);
  });

  it('rejects unsafe integer limits before any adapter work', async () => {
    const clock = new DeterministicClock();
    const adapter = new FakeAdapter({ clock });
    expect(() => parseMaxOperations('9007199254740993')).toThrow(TypeError);
    await expect(replay([{ id: 'x', at: 0 }], {
      clock, adapter, maxOperations: Number.MAX_SAFE_INTEGER + 1,
    })).rejects.toThrow(TypeError);
    expect(adapter.calls).toHaveLength(0);
  });
});
