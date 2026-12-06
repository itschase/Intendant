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
} = {}) {
  const seen = new Set();
  const counts = {
    scheduled: events.length,
    duplicates: 0,
    attempted: 0,
    applied: 0,
    rateLimited: 0,
    outages: 0,
    budgetFailures: 0,
  };

  for (const event of [...events].sort((left, right) => left.at - right.at || left.id.localeCompare(right.id))) {
    clock.advanceTo(event.at);
    if (seen.has(event.id)) {
      counts.duplicates += 1;
      continue;
    }
    seen.add(event.id);

    if (counts.attempted >= maxOperations) {
      counts.budgetFailures += 1;
      throw new OperationBudgetExceeded(maxOperations);
    }

    counts.attempted += 1;
    const result = await adapter.apply(event);
    if (result.status === 'applied') counts.applied += 1;
    if (result.status === 'rate_limited') counts.rateLimited += 1;
    if (result.status === 'outage') counts.outages += 1;
  }

  return { counts, now: clock.now(), calls: adapter.calls };
}

export function scenarioEvents(name) {
  switch (name) {
    case 'idle':
      return [{ id: 'idle-1', at: 0 }, { id: 'idle-2', at: 60_000 }];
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
        { id: 'outage-1', at: 0 },
        { id: 'outage-2', at: 100 },
        { id: 'recovered-1', at: 1_000 },
        { id: 'recovered-2', at: 1_100 },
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
  });
  return { scenario: name, ...result };
}

export const scenarioNames = ['idle', 'burst', 'duplicates', 'outage-recovery'];
