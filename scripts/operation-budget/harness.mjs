export class OperationBudgetExceeded extends Error {
  constructor(limit) {
    super(`operation budget exceeded: ${limit}`);
    this.name = 'OperationBudgetExceeded';
    this.limit = limit;
  }
}

export class DeterministicClock {
  #now;

  constructor(start = 0) {
    this.#now = start;
  }

  now() {
    return this.#now;
  }

  advanceTo(timestamp) {
    if (timestamp < this.#now) {
      throw new Error(`clock cannot move backwards from ${this.#now} to ${timestamp}`);
    }
    this.#now = timestamp;
  }
}

export class FakeAdapter {
  #clock;
  #outage;
  #rateLimit;
  calls = [];

  constructor({ clock, outage = [], rateLimit = null }) {
    this.#clock = clock;
    this.#outage = outage;
    this.#rateLimit = rateLimit;
  }

  async apply(event) {
    const timestamp = this.#clock.now();
    const call = { id: event.id, timestamp };
    this.calls.push(call);

    if (this.#outage.some(([from, through]) => timestamp >= from && timestamp < through)) {
      return { status: 'outage' };
    }

    if (this.#rateLimit) {
      const window = Math.floor(timestamp / this.#rateLimit.windowMs);
      const callsInWindow = this.calls.filter(call => Math.floor(call.timestamp / this.#rateLimit.windowMs) === window).length;
      if (callsInWindow > this.#rateLimit.maxCalls) {
        return { status: 'rate_limited' };
      }
    }

    return { status: 'applied' };
  }
}

export async function replay(events, {
  clock = new DeterministicClock(),
  adapter = new FakeAdapter({ clock }),
  maxOperations = 100,
  until = null,
} = {}) {
  const status = new Map();
  const counts = {
    scheduled: events.length,
    requests: 0,
    applied: 0,
    rateLimited: 0,
    outages: 0,
    duplicates: 0,
    retries: 0,
    backlog: 0,
    modeledRows: 0,
    cfDurationMs: 0,
    modeledEstimateUsd: 0,
    budgetFailures: 0,
  };

  const sorted = [...events].sort((left, right) => left.at - right.at || left.id.localeCompare(right.id));

  for (const event of sorted) {
    clock.advanceTo(event.at);

    if (status.get(event.id) === 'applied') {
      counts.duplicates += 1;
      continue;
    }

    if (status.has(event.id)) {
      counts.retries += 1;
    }

    if (counts.requests >= maxOperations) {
      counts.budgetFailures += 1;
      throw new OperationBudgetExceeded(maxOperations);
    }

    counts.requests += 1;
    // Simulate Cloudflare Durable Object: 50ms wall time per request.
    counts.cfDurationMs += 50;

    const result = await adapter.apply(event);
    if (result.status === 'applied') {
      counts.applied += 1;
      counts.modeledRows += 1;
      status.set(event.id, 'applied');
    } else {
      status.set(event.id, 'failed');
      if (result.status === 'rate_limited') counts.rateLimited += 1;
      if (result.status === 'outage') counts.outages += 1;
    }
  }

  if (until !== null) {
    clock.advanceTo(until);
  }

  const allIds = new Set(events.map(e => e.id));
  for (const id of allIds) {
    if (status.get(id) !== 'applied') {
      counts.backlog += 1;
    }
  }

  // Modeled estimates based on Cloudflare Workers/DO pricing assumptions:
  // $0.15/1M requests + $12.50/1M GB-s (DOs metered at 128MB baseline).
  // 50ms at 128MB = 0.0064 GB-s per request.
  const requestCost = (counts.requests / 1_000_000) * 0.15;
  const durationCost = (counts.requests * 0.0064 / 1_000_000) * 12.50;
  counts.modeledEstimateUsd = Number((requestCost + durationCost).toFixed(8));

  return { counts, now: clock.now(), calls: adapter.calls };
}

export function scenarioEvents(name) {
  switch (name) {
    case 'idle':
      return [{ id: 'idle-1', at: 0 }, { id: 'idle-2', at: 60_000 }];
    case 'idle-gap':
      return [];
    case 'burst':
      return Array.from({ length: 8 }, (_, index) => ({ id: `burst-${index + 1}`, at: index }));
    case 'duplicates':
      return [
        { id: 'replay-1', at: 0 },
        { id: 'replay-1', at: 10 },
        { id: 'replay-2', at: 20 },
        { id: 'replay-2', at: 30 },
        { id: 'replay-1', at: 40 },
      ];
    case 'outage-recovery':
      return [
        { id: 'retry-1', at: 0 },
        { id: 'retry-1', at: 1_000 },
        { id: 'new-1', at: 1_100 },
      ];
    default:
      throw new Error(`unknown scenario: ${name}`);
  }
}

export async function runScenario(name, options = {}) {
  const clock = new DeterministicClock();
  const adapter = new FakeAdapter({
    clock,
    rateLimit: options.rateLimit ?? (name === 'burst' ? { maxCalls: 3, windowMs: 1_000 } : null),
    outage: options.outage ?? (name === 'outage-recovery' ? [[0, 500]] : []),
  });
  const result = await replay(scenarioEvents(name), {
    clock,
    adapter,
    maxOperations: options.maxOperations ?? 100,
    until: options.until ?? (name === 'idle-gap' ? 3600_000 : null),
  });
  return { scenario: name, ...result };
}

export const scenarioNames = ['idle', 'idle-gap', 'burst', 'duplicates', 'outage-recovery'];
