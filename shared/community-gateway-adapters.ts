import type { ReactionRoleEvent } from './reaction-role-events';
import { communityIntakePath, signCommunityEvent, type AnnouncementWakeEnvelope, type ReceiverCheckEnvelope } from './community-ingest-auth';
import { GatewayDeliveryError, type GatewaySocket } from './community-gateway-companion';
import type { CommunityEvent } from './community-events';
import type { StatsMinuteEnvelope } from './community-stats';

// The host decides when to call this and must supply a persistent checkpoint store.
export function connectGatewayWebSocket(url: string, signal: AbortSignal): Promise<GatewaySocket> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.addEventListener('open', opened, { once: true });
    ws.addEventListener('error', failed, { once: true });
    ws.addEventListener('close', failed, { once: true });
    signal.addEventListener('abort', failed, { once: true });

    function cleanup() {
      ws.removeEventListener('open', opened);
      ws.removeEventListener('error', failed);
      ws.removeEventListener('close', failed);
      signal.removeEventListener('abort', failed);
    }

    function failed() {
      cleanup();
      if (ws.readyState < WebSocket.CLOSING) ws.close();
      reject(new Error('Discord Gateway connection failed'));
    }

    function opened() {
      cleanup();
      resolve({
        send: (frame) => ws.send(JSON.stringify(frame)),
        close: (code) => { if (ws.readyState < WebSocket.CLOSING) ws.close(code); },
        listen(receive, closed) {
          function message(event: MessageEvent) {
            if (typeof event.data !== 'string' || event.data.length > 1024 * 1024) {
              closed(1009);
              return;
            }
            try {
              receive(JSON.parse(event.data));
            } catch {
              closed(1007);
            }
          }
          function close(event: CloseEvent) { closed(event.code); }
          function error() { closed(1006); }
          ws.addEventListener('message', message);
          ws.addEventListener('close', close);
          ws.addEventListener('error', error);
          return () => {
            ws.removeEventListener('message', message);
            ws.removeEventListener('close', close);
            ws.removeEventListener('error', error);
          };
        },
      });
    }
  });
}

export function createCommunityIntakeDelivery(endpoint: string, keys: ReadonlyMap<string, ArrayBuffer>,
  fetcher: typeof fetch = fetch, now = Date.now) {
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.pathname !== communityIntakePath || url.username || url.password ||
      url.search || url.hash) throw new Error('Invalid Intendant community intake endpoint');
  return async (event: CommunityEvent | StatsMinuteEnvelope | ReactionRoleEvent | AnnouncementWakeEnvelope | ReceiverCheckEnvelope | import('./sticky-message-events').StickyMessageEvent, signal: AbortSignal) => {
    const key = keys.get(event.guildId);
    if (!key) return; // No intake for guilds outside this companion's explicit scope.
    const signed = await signCommunityEvent(event, key, now());
    const response = await fetcher(url.href, {
      ...signed, method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    });
    if (response.status === 204) return;
    const retryAfter = response.headers.get('Retry-After');
    const seconds = retryAfter !== null && /^\d+(?:\.\d+)?$/.test(retryAfter) ? Number(retryAfter) : NaN;
    const retryDelay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter ?? '') - now();
    await response.body?.cancel().catch(() => {});
    throw new GatewayDeliveryError(response.status, Number.isSafeInteger(Math.ceil(retryDelay)) ?
      Math.max(0, Math.ceil(retryDelay)) : 0);
  };
}
