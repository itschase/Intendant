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
  #perServerRateLimit;
  #serverWindows = new Map();
  #globalWindow = null;
  calls = [];

  constructor({ clock, outage = [], rateLimit = null, perServerRateLimit = null }) {
    this.#clock = clock;
    this.#outage = outage;
    this.#rateLimit = rateLimit;
    this.#perServerRateLimit = perServerRateLimit;
  }

  async apply(event) {
    const timestamp = this.#clock.now();
    const serverId = event.serverId ?? 'default';
    const call = { id: event.id, serverId, timestamp };
    this.calls.push(call);

    // Bounded per-window counters replace the prior full-history scan. Every call still
    // counts against its window (an outage is a Discord call too), so behavior matches the
    // original filter; only the cost drops from O(calls) to O(1) with a constant footprint.
    if (this.#perServerRateLimit) {
      const window = Math.floor(timestamp / this.#perServerRateLimit.windowMs);
      let entry = this.#serverWindows.get(serverId);
      if (!entry || entry.window !== window) {
        entry = { window, count: 0 };
        this.#serverWindows.set(serverId, entry);
      }
      entry.count += 1;
    }
    if (this.#rateLimit) {
      const window = Math.floor(timestamp / this.#rateLimit.windowMs);
      if (!this.#globalWindow || this.#globalWindow.window !== window) {
        this.#globalWindow = { window, count: 0 };
      }
      this.#globalWindow.count += 1;
    }

    if (this.#outage.some(([from, through]) => timestamp >= from && timestamp < through)) {
      return { status: 'outage' };
    }

    if (this.#perServerRateLimit && this.#serverWindows.get(serverId).count > this.#perServerRateLimit.maxCalls) {
      return { status: 'rate_limited' };
    }

    if (this.#rateLimit && this.#globalWindow.count > this.#rateLimit.maxCalls) {
      return { status: 'rate_limited' };
    }

    return { status: 'applied' };
  }
}

/**
 * Parse and validate the `--max-operations` CLI value. Returns `undefined` when no value is
 * supplied; throws a `TypeError` for malformed, non-positive, or non-integer values so the
 * caller can reject them before any scenario work begins.
 */
export function parseMaxOperations(raw) {
  if (raw === undefined) return undefined; // No --max-operations flag supplied: use the default.
  const text = String(raw);
  if (!/^\d+$/.test(text)) {
    throw new TypeError(`--max-operations must be a positive integer, got "${raw}"`);
  }
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1) {
    throw new TypeError(`--max-operations must be a positive integer, got "${raw}"`);
  }
  return value;
}

export async function replay(events, {
  clock = new DeterministicClock(),
  adapter = new FakeAdapter({ clock }),
  maxOperations = 100,
  until = null,
} = {}) {
  if (!Number.isInteger(maxOperations) || maxOperations < 1) {
    throw new TypeError(`maxOperations must be a positive integer, got ${maxOperations}`);
  }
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
    perServer: {},
  };

  const sorted = [...events].sort((left, right) => left.at - right.at || left.id.localeCompare(right.id));

  for (const event of sorted) {
    clock.advanceTo(event.at);
    const serverId = event.serverId ?? 'default';
    if (!counts.perServer[serverId]) {
      counts.perServer[serverId] = {
        scheduled: 0,
        requests: 0,
        applied: 0,
        rateLimited: 0,
        outages: 0,
        duplicates: 0,
        retries: 0,
        backlog: 0,
        modeledRows: 0,
        cfDurationMs: 0,
      };
    }
    counts.perServer[serverId].scheduled += 1;

    const eventKey = `${serverId}:${event.id}`;

    if (status.get(eventKey) === 'applied') {
      counts.duplicates += 1;
      counts.perServer[serverId].duplicates += 1;
      continue;
    }

    if (status.has(eventKey)) {
      counts.retries += 1;
      counts.perServer[serverId].retries += 1;
    }

    if (counts.requests >= maxOperations) {
      counts.budgetFailures += 1;
      throw new OperationBudgetExceeded(maxOperations);
    }

    counts.requests += 1;
    counts.cfDurationMs += 50;
    counts.perServer[serverId].requests += 1;
    counts.perServer[serverId].cfDurationMs += 50;

    const result = await adapter.apply(event);
    if (result.status === 'applied') {
      counts.applied += 1;
      counts.modeledRows += 1;
      status.set(eventKey, 'applied');
      counts.perServer[serverId].applied += 1;
      counts.perServer[serverId].modeledRows += 1;
    } else {
      status.set(eventKey, 'failed');
      if (result.status === 'rate_limited') {
        counts.rateLimited += 1;
        counts.perServer[serverId].rateLimited += 1;
      }
      if (result.status === 'outage') {
        counts.outages += 1;
        counts.perServer[serverId].outages += 1;
      }
    }
  }

  if (until !== null) {
    clock.advanceTo(until);
  }

  // Calculate backlogs per server and globally
  const allEventKeys = new Set(events.map(e => `${e.serverId ?? 'default'}:${e.id}`));
  for (const eventKey of allEventKeys) {
    const [serverId] = eventKey.split(':');
    if (status.get(eventKey) !== 'applied') {
      counts.backlog += 1;
      if (counts.perServer[serverId]) {
        counts.perServer[serverId].backlog += 1;
      }
    }
  }

  // Modeled estimates based on Cloudflare Workers/DO pricing assumptions:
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
    case 'fairness-backpressure':
      return [
        // Noisy server generates many burst events at t=0
        ...Array.from({ length: 10 }, (_, i) => ({ id: `noisy-${i + 1}`, serverId: 'server-noisy', at: 0 })),
        // Unrelated quiet server generates events at t=0 and t=100
        { id: 'quiet-1', serverId: 'server-quiet', at: 0 },
        { id: 'quiet-2', serverId: 'server-quiet', at: 100 },
      ];
    case 'order-independence':
      return [
        { id: 'ev-b', at: 10 },
        { id: 'ev-a', at: 0 },
      ];
    case 'cross-server-duplicates':
      return [
        { id: 'shared-id', serverId: 'server-alpha', at: 0 },
        { id: 'shared-id', serverId: 'server-beta', at: 10 },
      ];
    case 'skewed-burst':
      return [
        ...Array.from({ length: 5 }, (_, i) => ({ id: `heavy-${i}`, serverId: 'server-heavy', at: i })),
        { id: 'light-1', serverId: 'server-light', at: 2 },
      ];
    default:
      throw new Error(`unknown scenario: ${name}`);
  }
}

export async function runScenario(name, options = {}) {
  const clock = new DeterministicClock();
  let perServerRateLimit = options.perServerRateLimit ?? null;
  if (!perServerRateLimit && (name === 'fairness-backpressure' || name === 'skewed-burst')) {
    perServerRateLimit = { maxCalls: 2, windowMs: 1_000 };
  }
  const adapter = new FakeAdapter({
    clock,
    rateLimit: options.rateLimit ?? (name === 'burst' ? { maxCalls: 3, windowMs: 1_000 } : null),
    perServerRateLimit,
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

export const scenarioNames = ['idle', 'idle-gap', 'burst', 'duplicates', 'outage-recovery', 'fairness-backpressure', 'order-independence', 'cross-server-duplicates', 'skewed-burst'];
