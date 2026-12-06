export declare class OperationBudgetExceeded extends Error {
  limit: number;
  constructor(limit: number);
}
export declare class DeterministicClock {
  constructor(start?: number);
  now(): number;
  advanceTo(timestamp: number): void;
}
export interface PerServerCounts {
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
}
export interface RateLimitConfig {
  maxCalls: number;
  windowMs: number;
}
export declare class FakeAdapter {
  calls: Array<{ id: string; serverId: string; timestamp: number }>;
  constructor(options: {
    clock: DeterministicClock;
    outage?: Array<[number, number]>;
    rateLimit?: RateLimitConfig | null;
    perServerRateLimit?: RateLimitConfig | null;
  });
  apply(event: { id: string; at: number; serverId?: string }): Promise<{ status: string }>;
}
export declare function replay(
  events: Array<{ id: string; at: number; serverId?: string }>,
  options?: {
    clock?: DeterministicClock;
    adapter?: FakeAdapter;
    maxOperations?: number;
    until?: number | null;
  },
): Promise<{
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
    perServer: Record<string, PerServerCounts>;
  };
  now: number;
  calls: Array<{ id: string; serverId: string; timestamp: number }>;
}>;
export declare function scenarioEvents(name: string): Array<{ id: string; at: number; serverId?: string }>;
export declare function parseMaxOperations(raw: string | undefined): number | undefined;
export declare function runScenario(name: string, options?: any): Promise<any>;
export declare const scenarioNames: string[];
