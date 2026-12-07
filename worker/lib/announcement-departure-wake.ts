import { departureCorrelationMs } from '../../shared/announcement-events';

const wakeBucketMs = 100;
const correlationMarginMs = 100;

// D1 owns the deadlines; this only wakes the scoped dispatcher soon after
// each deadline. Coalesce near-simultaneous departures into one timer slot.
export function createDepartureWakeScheduler(dispatch: (guildIds: ReadonlySet<string>) => void, signal?: AbortSignal) {
  const deadlines = new Map<number, Set<string>>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let armedFor: number | undefined;

  const clearPending = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    armedFor = undefined;
    deadlines.clear();
  };
  signal?.addEventListener('abort', clearPending, { once: true });

  function arm() {
    if (signal?.aborted || deadlines.size === 0) return;
    const earliest = Math.min(...deadlines.keys());
    if (armedFor === earliest) return;
    if (timer !== undefined) clearTimeout(timer);
    armedFor = earliest;
    timer = setTimeout(() => {
      const now = Date.now();
      const ready = new Set<string>();
      let due = false;
      for (const [deadline, guildIds] of deadlines) {
        if (deadline <= now) {
          deadlines.delete(deadline);
          due = true;
          for (const guildId of guildIds) ready.add(guildId);
        }
      }
      timer = undefined;
      armedFor = undefined;
      if (signal?.aborted) {
        deadlines.clear();
        return;
      }
      arm();
      if (due) dispatch(ready);
    }, Math.max(0, earliest - Date.now()));
  }

  return (observedAt: number, guildId?: string) => {
    if (signal?.aborted) return;
    const now = Date.now();
    // The gateway stamps events locally. Ignore a non-finite or future stamp
    // for wake timing; it is not a reason to keep an unbounded timer window.
    const stamp = Number.isFinite(observedAt) ? Math.min(observedAt, now) : now;
    const due = Math.max(now, stamp + departureCorrelationMs) + correlationMarginMs;
    const bucket = Math.ceil(due / wakeBucketMs) * wakeBucketMs;
    const guildIds = deadlines.get(bucket) ?? new Set<string>();
    if (guildId) guildIds.add(guildId);
    deadlines.set(bucket, guildIds);
    arm();
  };
}
