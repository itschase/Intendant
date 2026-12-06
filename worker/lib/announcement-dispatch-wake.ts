/** Coalesce live and periodic wakes without leaving a saturated first batch to cron. */
export function createAnnouncementDispatchWake(tick: () => Promise<boolean>) {
  let inFlight: Promise<void> | undefined;
  let requested = false;
  return function requestDispatch() {
    requested = true;
    // Keep the existing two-pass budget. Durable work still survives this wake.
    return inFlight ??= (async () => {
      for (let pass = 0; requested && pass < 2; pass++) {
        requested = false;
        const saturated = await tick();
        requested ||= saturated;
      }
    })().finally(() => { inFlight = undefined; });
  };
}
