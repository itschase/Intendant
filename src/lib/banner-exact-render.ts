import type { BannerEvent } from '../../shared/announcement-design';
import type { AnnouncementArtworkSettings } from '../../shared/announcement-artwork';
import type { ArtworkVariables } from '../../shared/announcement-layers';

export type ExactBannerRequest = {
  guildId: string;
  kind: BannerEvent;
  design: AnnouncementArtworkSettings;
  variables: ArtworkVariables;
  avatarUrl?: string;
  localAssets: Record<string, string>;
};
export type ExactBannerResult =
  | { blob: Blob; avatar: 'profile' | 'default' | 'initials' | 'none' }
  | { error: 'background' | 'renderer' };

let idleWorker: Worker | undefined;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

function close(instance: Worker) {
  instance.terminate();
  if (idleWorker === instance) idleWorker = undefined;
}

/** Preview never sends artwork, avatar data or draft text back to the API. */
export function renderExactBanner(request: ExactBannerRequest, signal: AbortSignal): Promise<ExactBannerResult> | undefined {
  if (typeof Worker !== 'function' || typeof WebAssembly === 'undefined' || signal.aborted) return;
  let instance: Worker;
  try {
    instance = idleWorker ?? new Worker(new URL('./banner-exact.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return;
  }
  idleWorker = undefined;
  clearTimeout(idleTimer);
  return new Promise(resolve => {
    const timer = setTimeout(failed, 12_000);
    function release(result: ExactBannerResult, terminate: boolean) {
      clearTimeout(timer);
      signal.removeEventListener('abort', failed);
      instance.removeEventListener('message', received);
      instance.removeEventListener('error', failed);
      instance.removeEventListener('messageerror', failed);
      if (terminate || idleWorker) close(instance);
      else {
        idleWorker = instance;
        idleTimer = setTimeout(() => close(instance), 60_000);
      }
      resolve(result);
    }
    function failed() { release({ error: 'renderer' }, true); }
    function received(event: MessageEvent<ExactBannerResult>) { release(event.data, false); }
    signal.addEventListener('abort', failed, { once: true });
    instance.addEventListener('message', received, { once: true });
    instance.addEventListener('error', failed, { once: true });
    instance.addEventListener('messageerror', failed, { once: true });
    try { instance.postMessage(request); } catch { failed(); }
  });
}
