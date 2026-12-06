declare module '../../scripts/operation-budget/harness.mjs' {
  export class OperationBudgetExceeded extends Error {
    limit: number;
    constructor(limit: number);
  }
  export class DeterministicClock {
    constructor(start?: number);
    now(): number;
    advanceTo(timestamp: number): void;
  }
  export class FakeAdapter {
    calls: Array<{ id: string; timestamp: number }>;
    constructor(options: { clock: DeterministicClock; outage?: Array<[number, number]>; rateLimit?: { maxCalls: number; windowMs: number } | null });
    apply(event: { id: string; at: number }): Promise<{ status: string }>;
  }
  export function replay(events: Array<{ id: string; at: number }>, options?: {
    clock?: DeterministicClock;
    adapter?: FakeAdapter;
    maxOperations?: number;
    until?: number | null;
  }): Promise<{
    counts: {
      scheduled: number;
      requests: number;
      applied: number;
      rateLimited: number;
      outages: number;
      duplicates: number;
      retries: number;
      backlog: number;
      modeledRows: number;
      cfDurationMs: number;
      modeledEstimateUsd: number;
      budgetFailures: number;
    };
    now: number;
    calls: Array<{ id: string; timestamp: number }>;
  }>;
  export function scenarioEvents(name: string): Array<{ id: string; at: number }>;
  export function runScenario(name: string, options?: any): Promise<any>;
  export const scenarioNames: string[];
}
