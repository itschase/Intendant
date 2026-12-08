import { consumeGatewayDispatch, type GatewayCheckpoint } from './community-gateway';
import type { ReactionRoleEvent } from './reaction-role-events';
import type { CommunityEvent } from './community-events';

export interface GatewaySocket {
  send(frame: { op: number; d: unknown }): void;
  listen(receive: (frame: unknown) => void, closed: (code: number) => void): () => void;
  close(code: number): void;
}

interface CompanionOptions {
  token: string;
  url: string;
  shard: readonly [id: number, count: number];
  intents: number;
  connect(url: string, signal: AbortSignal): Promise<GatewaySocket>;
  // Host coordinates this across concurrent shards and consumes a permit before IDENTIFY.
  acquireIdentify(shardId: number, signal: AbortSignal): Promise<void>;
  loadCheckpoint(signal: AbortSignal): Promise<GatewayCheckpoint | null>;
  saveCheckpoint(checkpoint: GatewayCheckpoint | null, signal: AbortSignal): Promise<void>;
  deliver(event: CommunityEvent, signal: AbortSignal): Promise<void>;
  deliverReaction?(event: ReactionRoleEvent, signal: AbortSignal): Promise<void>;
  observeLiveDispatch?(type: 'GUILD_CREATE' | 'GUILD_DELETE' | 'MESSAGE_CREATE' | 'VOICE_STATE_UPDATE', data: unknown, observedAt: number): void;
  onConnected?(session: 'new' | 'resumed'): void;
  onDisconnect?(): void;
  onResumeDrained?(): void;
  report?(state: 'coverage_gap' | 'blocked' | 'reconnecting', reason: string): void;
  random?: () => number;
  now?: () => number;
}

export class GatewayDeliveryError extends Error {
  constructor(readonly status: number, readonly retryAfterMs = 0) {
    super(`Community intake returned HTTP ${status}`);
  }
}

const reconnect = { kind: 'resume', reason: 'transport_closed' } as const;
type Outcome = { kind: 'resume' | 'identify' | 'blocked'; reason: string; retryAfterMs?: number };

function connectionUrl(url: string) {
  if (!/^wss:\/\/gateway(?:-[a-z0-9-]+)?\.discord\.gg\/?$/.test(url)) {
    throw new Error('Invalid Discord Gateway URL');
  }
  return new URL('/?v=10&encoding=json', url).href;
}

function closeOutcome(code: number): Outcome {
  if ([4004, 4010, 4011, 4012, 4013, 4014].includes(code)) {
    return { kind: 'blocked', reason: `gateway_close_${code}` };
  }
  if (code === 4007 || code === 4009) {
    return { kind: 'identify', reason: `gateway_close_${code}` };
  }
  return reconnect;
}

async function wait(ms: number, signal: AbortSignal): Promise<void> {
  const timerMax = 2_147_483_647;
  while (ms > timerMax && !signal.aborted) {
    await waitSlice(timerMax, signal);
    ms -= timerMax;
  }
  await waitSlice(ms, signal);
}

function waitSlice(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, { once: true });
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    }
  });
}

/** Run one shard for one explicitly started host process. Adapters must honor abort and bound I/O. */
export async function runGatewayCompanion(options: CompanionOptions, signal: AbortSignal) {
  const [shardId, shardCount] = options.shard;
  if (!options.token.trim() || !Number.isSafeInteger(shardId) || !Number.isSafeInteger(shardCount) ||
      shardId < 0 || shardId >= shardCount || !Number.isSafeInteger(options.intents) || options.intents < 0) {
    throw new Error('Invalid Gateway companion configuration');
  }
  const random = options.random ?? Math.random;
  const now = options.now ?? Date.now;
  const initialUrl = connectionUrl(options.url);
  if (signal.aborted) return;
  let checkpoint = await options.loadCheckpoint(signal);
  let failures = 0;

  while (!signal.aborted) {
    const started = now();
    const attempt = await runConnection(checkpoint);
    if (signal.aborted) break;
    if (attempt.kind === 'blocked') {
      options.report?.('blocked', attempt.reason);
      break;
    }
    if (attempt.kind === 'identify') {
      options.report?.('coverage_gap', attempt.reason);
      await options.saveCheckpoint(null, signal);
      checkpoint = null;
    } else {
      options.report?.('reconnecting', attempt.reason);
    }
    if (now() - started >= 120_000) failures = 0;
    const base = 1000 * 2 ** Math.min(failures++, 6);
    await wait(Math.max(Math.min(60_000, base * (1 + random())), attempt.retryAfterMs ?? 0), signal);
  }

  async function runConnection(saved: GatewayCheckpoint | null): Promise<Outcome> {
    const attempt = new AbortController();
    const attemptSignal = attempt.signal;
    let socket: GatewaySocket | undefined;
    let unsubscribe: (() => void) | undefined;
    let heartbeatTimer: ReturnType<typeof setTimeout> | undefined;
    let sawHello = false;
    let authSent = false;
    let sessionReady = false;
    let awaitingAck = false;
    let observedSequence: number | null = null;
    const queue: { frame: unknown; observedAt: number; replayed: boolean; resumeBoundary: boolean; readyBoundary: boolean }[] = [];
    let dispatch: Promise<void> | undefined;
    let authentication: Promise<void> | undefined;
    let outcome = reconnect as Outcome;
    const connected = new Promise<void>((resolve) => attemptSignal.addEventListener('abort', () => resolve(), { once: true }));
    const handshake = setTimeout(() => finish({ kind: 'resume', reason: 'handshake_timeout' }), 30_000);
    const stop = () => finish(reconnect);
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) stop();

    try {
      socket = await options.connect(saved ? connectionUrl(saved.resumeUrl) : initialUrl, attemptSignal);
      if (!attemptSignal.aborted) {
        unsubscribe = socket.listen(receive, (code) => finish(closeOutcome(code)));
        await connected;
      }
    } catch {
      finish(reconnect);
    } finally {
      clearTimeout(handshake);
      clearTimeout(heartbeatTimer);
      signal.removeEventListener('abort', stop);
      unsubscribe?.();
      // A non-normal close preserves eligibility for RESUME.
      socket?.close(4000);
      await Promise.all([dispatch, authentication]);
    }
    return outcome;

    function finish(next: Outcome) {
      if (attemptSignal.aborted) return;
      outcome = next;
      options.onDisconnect?.();
      attempt.abort();
    }

    function send(op: number, d: unknown) {
      if (attemptSignal.aborted) return;
      try {
        socket?.send({ op, d });
      } catch {
        finish(reconnect);
      }
    }

    function heartbeat() {
      awaitingAck = true;
      send(1, observedSequence);
    }

    function scheduleHeartbeat(interval: number, delay: number) {
      heartbeatTimer = setTimeout(() => {
        if (attemptSignal.aborted) return;
        if (awaitingAck) {
          finish({ kind: 'resume', reason: 'heartbeat_ack_missing' });
          return;
        }
        heartbeat();
        scheduleHeartbeat(interval, interval);
      }, delay);
    }

    async function authenticate() {
      if (saved) {
        authSent = true;
        send(6, { token: options.token, session_id: saved.sessionId, seq: saved.sequence });
        return;
      }
      await options.acquireIdentify(shardId, attemptSignal);
      if (attemptSignal.aborted) return;
      authSent = true;
      send(2, { token: options.token, intents: options.intents, shard: options.shard,
        properties: { os: 'linux', browser: 'intendant', device: 'intendant' } });
    }

    function receive(frame: unknown) {
      if (attemptSignal.aborted || !frame || typeof frame !== 'object') return;
      const packet = frame as { op?: unknown; d?: unknown; s?: unknown; t?: unknown };
      switch (packet.op) {
        case 10: {
          const data = packet.d as { heartbeat_interval?: number } | null;
          const interval = data?.heartbeat_interval;
          if (sawHello || typeof interval !== 'number' || !Number.isSafeInteger(interval) || interval < 1 || interval > 300_000) {
            finish({ kind: 'resume', reason: 'invalid_hello' });
            return;
          }
          sawHello = true;
          scheduleHeartbeat(interval, interval * random());
          authentication = authenticate().catch(() => finish({ kind: 'resume', reason: 'identify_budget_unavailable' }));
          return;
        }
        case 1:
          if (sawHello) heartbeat();
          return;
        case 11:
          awaitingAck = false;
          return;
        case 7:
          finish({ kind: 'resume', reason: 'gateway_reconnect' });
          return;
        case 9:
          finish({ kind: packet.d === true && checkpoint ? 'resume' : 'identify', reason: 'invalid_session',
            retryAfterMs: 1000 + 4000 * random() });
          return;
        case 0: {
          if (!authSent || typeof packet.s !== 'number' || !Number.isSafeInteger(packet.s) || packet.s < 0) return;
          if (packet.t === 'READY' && (saved || sessionReady)) {
            finish({ kind: 'identify', reason: 'unexpected_ready' });
            return;
          }
          const isNew = packet.s > (observedSequence ?? -1);
          observedSequence = Math.max(observedSequence ?? packet.s, packet.s);
          const isActivityDispatch = packet.t === 'MESSAGE_CREATE' || packet.t === 'VOICE_STATE_UPDATE';
          if (sessionReady && isNew && (packet.t === 'GUILD_CREATE' || packet.t === 'GUILD_DELETE' || packet.t === 'MESSAGE_CREATE' || packet.t === 'VOICE_STATE_UPDATE')) {
            options.observeLiveDispatch?.(packet.t, packet.d, now());
          }
          // Message volume must not drive the durable community event checkpoint.
          // Replay remains harmless because activity observations wait for RESUMED.
          if (isActivityDispatch) return;
          const resumeBoundary = Boolean(saved && !sessionReady && packet.t === 'RESUMED');
          if (packet.t === (saved ? 'RESUMED' : 'READY')) {
            sessionReady = true;
            clearTimeout(handshake);
          }
          // On resume Discord replays dispatches before sending RESUMED.
          if (!saved && !sessionReady) return;
          if (queue.length >= 128) {
            finish({ kind: 'resume', reason: 'dispatch_backlog_limit' });
            return;
          }
          queue.push({ frame, observedAt: now(), replayed: !!saved && !sessionReady, resumeBoundary, readyBoundary: !saved && packet.t === 'READY' });
          startDispatch();
        }
      }
    }

    function startDispatch() {
      if (dispatch || attemptSignal.aborted || !queue.length) return;
      dispatch = drain().finally(() => {
        dispatch = undefined;
        startDispatch();
      });
    }

    async function drain() {
      try {
        while (queue.length && !attemptSignal.aborted) {
          const next = queue.shift()!;
          const committed = await consumeGatewayDispatch(next.frame, checkpoint,
            (event) => options.deliver(next.replayed ? { ...event, replayed: true } : event, attemptSignal), next.observedAt,
            options.deliverReaction && ((event) => options.deliverReaction!(event, attemptSignal)));
          if (committed !== checkpoint && !attemptSignal.aborted) {
            await options.saveCheckpoint(committed, attemptSignal);
            checkpoint = committed;
            if (!attemptSignal.aborted) {
              if (next.resumeBoundary) {
                options.onConnected?.('resumed');
                options.onResumeDrained?.();
              } else if (next.readyBoundary) {
                options.onConnected?.('new');
              }
            }
          }
        }
      } catch (error) {
        if (error instanceof GatewayDeliveryError && error.status >= 400 && error.status < 500 &&
            ![408, 425, 429].includes(error.status)) {
          finish({ kind: 'blocked', reason: `intake_http_${error.status}` });
        } else {
          finish({ kind: 'resume', reason: 'dispatch_uncommitted',
            retryAfterMs: error instanceof GatewayDeliveryError ? error.retryAfterMs : undefined });
        }
      }
    }
  }
}
