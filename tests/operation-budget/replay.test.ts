import { describe, expect, it } from 'vitest';
// @ts-ignore - harness.mjs has no types
import {
  DeterministicClock,
  FakeAdapter,
  OperationBudgetExceeded,
  replay,
  runScenario,
} from '../../scripts/operation-budget/harness.mjs';

describe('offline operation-budget replay', () => {
  it('replays idle work with deterministic timestamps', async () => {
    const report = await runScenario('idle');
    expect(report.counts).toMatchObject({ scheduled: 2, requests: 2, applied: 2, duplicates: 0 });
    expect(report.now).toBe(60_000);
    expect(report.counts.cfDurationMs).toBe(100);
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
});
