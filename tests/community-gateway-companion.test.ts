import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createCommunityIntakeDelivery } from '../shared/community-gateway-adapters';
import { GatewayDeliveryError, runGatewayCompanion, type GatewaySocket } from '../shared/community-gateway-companion';
import type { GatewayCheckpoint } from '../shared/community-gateway';
import { normalizeCommunityDispatch } from '../shared/community-events';
import { deriveCommunityGuildKey, verifyCommunitySignature } from '../shared/community-ingest-auth';

const guild = '100000000000000001';
const now = Date.parse('2026-01-01T00:00:00Z');
const ready = { op: 0, t: 'READY', s: 1, d: { session_id: 'test-session', resume_gateway_url: 'wss://gateway-us-east1-b.discord.gg' } };
const join = { op: 0, t: 'GUILD_MEMBER_ADD', s: 2, d: {
  guild_id: guild, user: { id: '900000000000000001' }, joined_at: new Date(now).toISOString(),
} };
const hello = { op: 10, d: { heartbeat_interval: 1000 } };
const saved = { sessionId: 'test-session', sequence: 1, resumeUrl: ready.d.resume_gateway_url };

class FakeSocket implements GatewaySocket {
  send = vi.fn<GatewaySocket['send']>();
  close = vi.fn<GatewaySocket['close']>();
  receive: (frame: unknown) => void = () => {};
  closed: (code: number) => void = () => {};

  listen(receive: (frame: unknown) => void, closed: (code: number) => void) {
    this.receive = receive;
    this.closed = closed;
    return () => { this.receive = this.closed = () => {}; };
  }
}

function setup(initial: GatewayCheckpoint | null = null) {
  const sockets: FakeSocket[] = [];
  const controller = new AbortController();
  const options = {
    url: 'wss://gateway.discord.gg',
    token: 'test-token',
    intents: 3,
    shard: [0, 1] as const,
    random: () => 0,
    connect: vi.fn(async (...args: [string, AbortSignal]) => {
      expect(args[1].aborted).toBe(false);
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    }),
    acquireIdentify: vi.fn(async (_shard: number, signal: AbortSignal) => signal.throwIfAborted()),
    loadCheckpoint: vi.fn(async () => initial),
    saveCheckpoint: vi.fn<(checkpoint: GatewayCheckpoint | null, signal: AbortSignal) => Promise<void>>()
      .mockResolvedValue(undefined),
    deliver: vi.fn(async (_event: unknown, signal: AbortSignal) => signal.throwIfAborted()),
    observeLiveDispatch: vi.fn(),
    onConnected: vi.fn(),
    onDisconnect: vi.fn(),
    onResumeDrained: vi.fn(),
    report: vi.fn(),
  };
  return { options, sockets, controller, start: () => runGatewayCompanion(options, controller.signal) };
}

const flush = () => vi.advanceTimersByTimeAsync(0);
beforeEach(() => vi.useFakeTimers({ now }));
afterEach(() => vi.useRealTimers());

it('identifies after Hello, heartbeats during a slow delivery, and resumes from the committed sequence', async () => {
  const { sockets, start, options, controller } = setup();
  let complete!: () => void;
  options.deliver.mockImplementationOnce(() => new Promise<void>((resolve) => { complete = resolve; }));
  const run = start();
  await flush();
  const first = sockets[0];
  expect(first.send).not.toHaveBeenCalled();
  expect(options.onConnected).not.toHaveBeenCalled();
  first.receive(hello);
  await flush();
  expect(options.acquireIdentify).toHaveBeenCalledOnce();
  expect(first.send).toHaveBeenCalledWith({ op: 2, d: expect.objectContaining({ token: 'test-token', intents: 3 }) });
  expect(first.send).toHaveBeenCalledWith({ op: 1, d: null });
  first.receive({ op: 11 });
  first.receive(ready);
  await flush();
  expect(options.onConnected.mock.calls).toEqual([["new"]]);
  first.receive(join);
  await flush();
  first.receive({ op: 1 });
  expect(first.send).toHaveBeenLastCalledWith({ op: 1, d: 2 });
  first.receive({ op: 11 });
  expect(options.saveCheckpoint).toHaveBeenLastCalledWith(saved, expect.any(AbortSignal));

  await vi.advanceTimersByTimeAsync(1000);
  expect(first.send).toHaveBeenLastCalledWith({ op: 1, d: 2 });
  await vi.advanceTimersByTimeAsync(1000);
  expect(first.close).toHaveBeenCalledWith(4000);
  complete();
  await flush();
  expect(options.saveCheckpoint).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(options.connect).toHaveBeenLastCalledWith(
    'wss://gateway-us-east1-b.discord.gg/?v=10&encoding=json', expect.any(AbortSignal));
  sockets[1].receive(hello);
  expect(sockets[1].send).toHaveBeenCalledWith({ op: 6, d: { token: 'test-token', session_id: 'test-session', seq: 1 } });
  sockets[1].receive(join);
  sockets[1].receive({ op: 0, t: 'RESUMED', s: 3, d: {} });
  sockets[1].receive(join);
  await flush();
  expect(options.onConnected.mock.calls).toEqual([["new"],["resumed"]]);
  expect(options.deliver).toHaveBeenCalledTimes(2);
  expect(options.saveCheckpoint).toHaveBeenLastCalledWith({ ...saved, sequence: 3 }, expect.any(AbortSignal));
  controller.abort();
  await run;
  expect(vi.getTimerCount()).toBe(0);
});

it('clears a rejected checkpoint before a fresh budgeted IDENTIFY and stops on denied intents', async () => {
  const { sockets, start, options } = setup(saved);
  const run = start();
  await flush();
  sockets[0].receive(hello);
  sockets[0].receive({ op: 9, d: false });
  await vi.advanceTimersByTimeAsync(1000);
  expect(options.saveCheckpoint).toHaveBeenCalledWith(null, expect.any(AbortSignal));
  expect(options.report).toHaveBeenCalledWith('coverage_gap', 'invalid_session');
  expect(options.connect).toHaveBeenLastCalledWith('wss://gateway.discord.gg/?v=10&encoding=json', expect.any(AbortSignal));
  sockets[1].receive(hello);
  await flush();
  expect(options.acquireIdentify).toHaveBeenCalledOnce();
  sockets[1].closed(4014);
  await run;
  expect(options.report).toHaveBeenLastCalledWith('blocked', 'gateway_close_4014');
  expect(vi.getTimerCount()).toBe(0);
});

it('honors retry-after without advancing and halts on rejected intake credentials', async () => {
  const { sockets, start, options } = setup(saved);
  options.deliver.mockRejectedValueOnce(new GatewayDeliveryError(429, 4_000))
    .mockRejectedValueOnce(new GatewayDeliveryError(401));
  const run = start();
  await flush();
  sockets[0].receive(hello);
  sockets[0].receive(join);
  await vi.advanceTimersByTimeAsync(3999);
  expect(sockets).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  sockets[1].receive(hello);
  sockets[1].receive(join);
  await run;
  expect(options.saveCheckpoint).not.toHaveBeenCalled();
  expect(options.report).toHaveBeenLastCalledWith('blocked', 'intake_http_401');
});

it('replays a delivered event if checkpoint storage fails and resumes from the previous sequence', async () => {
  const { sockets, start, options, controller } = setup(saved);
  options.saveCheckpoint.mockRejectedValueOnce(new Error('checkpoint store unavailable'));
  const run = start();
  await flush();
  sockets[0].receive(hello);
  sockets[0].receive(join);
  await vi.advanceTimersByTimeAsync(1000);
  sockets[1].receive(hello);
  expect(sockets[1].send).toHaveBeenCalledWith({ op: 6, d: expect.objectContaining({ seq: 1 }) });
  sockets[1].receive(join);
  await flush();
  expect(options.onConnected).not.toHaveBeenCalled();
  expect(options.deliver).toHaveBeenCalledTimes(2);
  expect(options.saveCheckpoint).toHaveBeenLastCalledWith({ ...saved, sequence: 2 }, expect.any(AbortSignal));
  controller.abort();
  await run;
});

it('backs off on repeated reconnects and releases pending delay on shutdown', async () => {
  const { sockets, start, controller } = setup(saved);
  const run = start();
  await flush();
  sockets[0].closed(1006);
  await vi.advanceTimersByTimeAsync(1000);
  sockets[1].closed(1006);
  await vi.advanceTimersByTimeAsync(1999);
  expect(sockets).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(sockets).toHaveLength(3);
  sockets[2].closed(1006);
  controller.abort();
  await run;
  expect(vi.getTimerCount()).toBe(0);
});

it('signs exact bytes with the scoped key and never sends unassigned guilds or follows redirects', async () => {
  const root = 'test root value for local fixture only';
  const key = await deriveCommunityGuildKey(root, guild);
  const other = await deriveCommunityGuildKey(root, '100000000000000002');
  const event = normalizeCommunityDispatch(join, 'test-session', now)!;
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
  const delivery = createCommunityIntakeDelivery('https://intendant.example/api/internal/community/events',
    new Map([[guild, key]]), fetcher, () => now);
  const controller = new AbortController();
  await delivery({ ...event, guildId: '100000000000000002' }, controller.signal);
  expect(fetcher).not.toHaveBeenCalled();
  await delivery(event, controller.signal);
  const [url, init] = fetcher.mock.calls[0];
  const request = new Request(url, init);
  const raw = new Uint8Array(await request.arrayBuffer());
  const signature = request.headers.get('X-Intendant-Signature')!;
  const mac = Uint8Array.from(signature.match(/../g)!, (byte) => parseInt(byte, 16));
  expect(init?.redirect).toBe('error');
  expect(await verifyCommunitySignature(key, guild, String(now), raw, mac)).toBe(true);
  expect(await verifyCommunitySignature(other, guild, String(now), raw, mac)).toBe(false);
  expect(await verifyCommunitySignature(key, guild, String(now), raw.slice(1), mac)).toBe(false);
});

it('signals one completed resume only after replayed deliveries and the RESUMED checkpoint are durable', async () => {
  const { sockets, start, options, controller } = setup(saved);
  let complete!: () => void;
  options.saveCheckpoint.mockImplementation(async (checkpoint) => {
    if (checkpoint?.sequence === 4) await new Promise<void>(resolve => { complete = resolve; });
  });
  const run = start();
  await flush();
  const socket = sockets[0];
  socket.receive(hello);
  socket.receive(join);
  socket.receive({ op: 0, t: 'GUILD_MEMBER_REMOVE', s: 3, d: join.d });
  socket.receive({ op: 0, t: 'RESUMED', s: 4, d: {} });
  await flush();
  expect(options.deliver.mock.calls.map(call => call[0])).toMatchObject([
    { kind: 'member_join', replayed: true }, { kind: 'member_leave', replayed: true },
  ]);
  expect(options.saveCheckpoint).toHaveBeenLastCalledWith({ ...saved, sequence: 4 }, expect.any(AbortSignal));
  expect(options.onResumeDrained).not.toHaveBeenCalled();
  complete();
  await flush();
  expect(options.onResumeDrained).toHaveBeenCalledOnce();
  socket.receive({ op: 0, t: 'RESUMED', s: 5, d: {} });
  await flush();
  expect(options.onResumeDrained).toHaveBeenCalledOnce();
  controller.abort();
  await run;
});

it('ignores replayed activity and keeps live high-volume activity out of checkpoint writes', async () => {
  const { sockets, options, start, controller } = setup(saved);
  const run = start();
  await flush();
  const socket = sockets[0];
  socket.receive(hello);
  const message = { op: 0, t: 'MESSAGE_CREATE', s: 2, d: { guild_id: guild } };
  const voice = { op: 0, t: 'VOICE_STATE_UPDATE', s: 3, d: { guild_id: guild } };
  socket.receive(message);
  socket.receive(voice);
  expect(options.observeLiveDispatch).not.toHaveBeenCalled();
  socket.receive({ op: 0, t: 'RESUMED', s: 4, d: {} });
  await flush();
  socket.receive({ ...message, s: 5 });
  socket.receive({ ...message, s: 5 });
  socket.receive({ ...voice, s: 6 });
  await flush();
  expect(options.observeLiveDispatch.mock.calls.map(call => call[0])).toEqual(['MESSAGE_CREATE', 'VOICE_STATE_UPDATE']);
  expect(options.saveCheckpoint).toHaveBeenCalledTimes(1);
  expect(options.saveCheckpoint).toHaveBeenLastCalledWith({ ...saved, sequence: 4 }, expect.any(AbortSignal));
  socket.receive({ op: 1 });
  expect(socket.send).toHaveBeenLastCalledWith({ op: 1, d: 6 });
  controller.abort();
  await run;
  expect(options.onDisconnect).toHaveBeenCalledOnce();
});
