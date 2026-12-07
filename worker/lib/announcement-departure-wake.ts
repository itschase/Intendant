import { departureCorrelationMs } from '../../shared/announcement-events';

const wakeBucketMs = 100;
const correlationMarginMs = 100;

// D1 owns the deadlines; this only wakes the scoped dispatcher soon after
// each deadline. Coalesce near-simultaneous departures into one timer slot.
export function createDepartureWakeScheduler(dispatch: () => void, signal?: AbortSignal) {
  const deadlines = new Set<number>();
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
    const earliest = Math.min(...deadlines);
    if (armedFor === earliest) return;
    if (timer !== undefined) clearTimeout(timer);
    armedFor = earliest;
    timer = setTimeout(() => {
      const now = Date.now();
      let ready = false;
      for (const deadline of deadlines) {
        if (deadline <= now) {
          deadlines.delete(deadline);
          ready = true;
        }
      }
      timer = undefined;
      armedFor = undefined;
      if (signal?.aborted) {
        deadlines.clear();
        return;
      }
      arm();
      if (ready) dispatch();
    }, Math.max(0, earliest - Date.now()));
  }

  return (observedAt: number) => {
    if (signal?.aborted) return;
    const now = Date.now();
    // The gateway stamps events locally. Ignore a non-finite or future stamp
    // for wake timing; it is not a reason to keep an unbounded timer window.
    const stamp = Number.isFinite(observedAt) ? Math.min(observedAt, now) : now;
    const due = Math.max(now, stamp + departureCorrelationMs) + correlationMarginMs;
    deadlines.add(Math.ceil(due / wakeBucketMs) * wakeBucketMs);
    arm();
  };
}
