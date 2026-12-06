import { describe, expect, it } from 'vitest';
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
    expect(report.counts).toMatchObject({ scheduled: 2, attempted: 2, applied: 2, duplicates: 0 });
    expect(report.now).toBe(60_000);
  });

  it('rate-limits a burst without live calls', async () => {
    const report = await runScenario('burst');
    expect(report.counts).toMatchObject({ scheduled: 8, attempted: 8, applied: 3, rateLimited: 5 });
    expect(report.calls).toHaveLength(8);
  });

  it('deduplicates replayed event IDs', async () => {
    const report = await runScenario('duplicates');
    expect(report.counts).toMatchObject({ scheduled: 5, attempted: 2, applied: 2, duplicates: 3 });
    expect(report.calls.map(call => call.id)).toEqual(['replay-1', 'replay-2']);
  });

  it('records outage attempts and recovery applications', async () => {
    const report = await runScenario('outage-recovery');
    expect(report.counts).toMatchObject({ attempted: 4, applied: 2, outages: 2 });
    expect(report.calls.map(call => call.timestamp)).toEqual([0, 100, 1_000, 1_100]);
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

  it('keeps rate limits scoped to a deterministic window', async () => {
    const report = await runScenario('idle', { rateLimit: { maxCalls: 1, windowMs: 120_000 } });
    expect(report.counts).toMatchObject({ applied: 1, rateLimited: 1 });
  });

  it('exports the budget error as a stable error type', () => {
    expect(new OperationBudgetExceeded(4)).toBeInstanceOf(Error);
  });
});
