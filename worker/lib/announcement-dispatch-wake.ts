/** Coalesce live and periodic wakes and bound each drain to a small number of passes. */
export function createAnnouncementDispatchWake(tick: () => Promise<boolean>) {
  let inFlight: Promise<void> | undefined;
  let requested = false;
  return function requestDispatch() {
    requested = true;
    return inFlight ??= (async () => {
      let saturated = false;
      for (let pass = 0; pass < 3 && (requested || (pass < 2 && saturated)); pass++) {
        requested = false;
        // Saturation alone can earn pass two, never pass three. Reserve the
        // final pass for a new signal that would otherwise wait for recovery.
        saturated = await tick();
      }
    })().finally(() => { inFlight = undefined; });
  };
}
