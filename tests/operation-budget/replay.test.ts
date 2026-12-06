import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DeterministicClock,
  FakeAdapter,
  OperationBudgetExceeded,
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

  it('emits valid JSON only when --json is set', () => {
    const stdout = execFileSync(process.execPath, [cliPath, '--json'], { encoding: 'utf8' });
    const parsed = JSON.parse(stdout);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(5);
    for (const entry of parsed) {
      expect(entry).toHaveProperty('scenario');
      expect(entry).toHaveProperty('counts');
    }
  });

  it('exits nonzero when maxOperations is deliberately exceeded', () => {
    try {
      execFileSync(process.execPath, [cliPath, '--json', '--max-operations=1', 'burst'], { encoding: 'utf8' });
      expect.fail('Should have exited with nonzero status');
    } catch (error: any) {
      expect(error.status).toBe(1);
      const parsed = JSON.parse(error.stdout);
      expect(parsed.error).toMatch(/operation budget exceeded: 1/);
    }
  });
});
