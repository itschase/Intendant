import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { createDepartureWakeScheduler } from '../worker/lib/announcement-departure-wake';
import { communityIntakePath, deriveCommunityGuildKey, receiverPairingPath, signReceiverDiscovery, type AnnouncementWakeEnvelope } from '../shared/community-ingest-auth';
import { createCommunityIntakeDelivery, connectGatewayWebSocket } from '../shared/community-gateway-adapters';
import { GatewayDeliveryError, runGatewayCompanion } from '../shared/community-gateway-companion';
import type { StatsMinuteEnvelope } from '../shared/community-stats';
import type { CommunityEvent } from '../shared/community-events';
import { channelAutomationScope, createChannelAutomationForwarder, createStickyActivityForwarder } from '../shared/sticky-message-events';
import { createGatewayVoiceMinutes } from '../shared/gateway-voice-minutes';
import { createGatewayMessageMinutes } from '../shared/gateway-message-minutes';
import type { GatewayCheckpoint } from '../shared/community-gateway';

const gatewayBotUrl = 'https://discord.com/api/v10/gateway/bot';
const gatewayUrlPattern = /^wss:\/\/gateway(?:-[a-z0-9-]+)?\.discord\.gg\/?$/;
// Guilds + Guild Members + Guild Moderation. No Message Content intent.
const baseIntents = (1 << 0) | (1 << 1) | (1 << 2);
const guildMessagesIntent = 1 << 9;
const guildReactionsIntent = 1 << 10;
const guildVoiceStatesIntent = 1 << 7;
type HostsEnv = Record<string, string | undefined>;

function decodeScopedKeys(raw: string, allowEmpty = false) {
  let input: unknown;
  try { input = JSON.parse(raw); } catch { throw new Error('Invalid guild key configuration.'); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid guild key configuration.');
  const pairs = Object.entries(input as Record<string, unknown>);
  if (!allowEmpty && (!pairs.length || pairs.length > 100)) throw new Error('Provide between 1 and 100 explicitly scoped guild keys.');
  return new Map(pairs.map(([id, value]) => {
    if (!/^\d{17,20}$/.test(id) || typeof value !== 'string' || !/^[0-9a-f]{64}$/i.test(value)) {
      throw new Error('Each guild requires its own 32-byte hex key.');
    }
    return [id, Uint8Array.from(Buffer.from(value, 'hex')).buffer];
  }));
}

export function createHostAnnouncementCoordinator(
  guildIds: Iterable<string>,
  deliverWake: (wake: AnnouncementWakeEnvelope, signal: AbortSignal) => Promise<void>,
  signal: AbortSignal,
  now = Date.now,
) {
  const scopedGuilds = guildIds instanceof Set ? guildIds : new Set(guildIds);
  const pendingGuilds = new Set<string>();
  let inflight: Promise<void> | undefined;
  let nextResumeWakeAt = 0;

  function flush() {
    if (signal.aborted || inflight || !pendingGuilds.size) return;
    inflight = Promise.resolve().then(async () => {
      while (!signal.aborted && pendingGuilds.size) {
        const guildId = pendingGuilds.values().next().value!;
        pendingGuilds.delete(guildId);
        try {
          await deliverWake({ version: 1, type: 'announcement_wake', guildId, observedAt: now() }, signal);
        } catch {
          // A wake is best-effort. The persisted event remains the source of truth.
          if (!signal.aborted) console.error(JSON.stringify({ kind: 'announcement_wake_failed', guildId }));
        }
      }
    }).finally(() => { inflight = undefined; flush(); });
  }

  const triggerWakes = (targets: Iterable<string>) => {
    if (signal.aborted) return;
    for (const guildId of targets) if (scopedGuilds.has(guildId)) pendingGuilds.add(guildId);
    flush();
  };
  const scheduleDeparture = createDepartureWakeScheduler(triggerWakes, signal);

  return {
    observeEvent(event: CommunityEvent) {
      if (event.kind === 'member_leave' && !signal.aborted && scopedGuilds.has(event.guildId)) {
        scheduleDeparture(event.observedAt, event.guildId);
      }
    },
    wakeAfterResume() {
      const at = now();
      if (signal.aborted || at < nextResumeWakeAt) return;
      nextResumeWakeAt = at + 30_000;
      triggerWakes(scopedGuilds);
    },
    async drainWakes() {
      while (inflight) await inflight;
    },
  };
}

export function readCommunityHostConfig(env: HostsEnv, allowEmpty = false) {
  const url = new URL(env.INTENDANT_COMMUNITY_ENDPOINT ?? '');
  if (url.protocol !== 'https:' || url.pathname !== communityIntakePath || url.username || url.password || url.search || url.hash) {
    throw new Error('Set an explicit HTTPS Intendant event intake URL.');
  }
  const storage = env.INTENDANT_GATEWAY_STATE_DIR?.trim();
  if (!storage) throw new Error('Set a persistent checkpoint directory.');
  const keys = decodeScopedKeys(env.INTENDANT_COMMUNITY_GUILD_KEYS ?? '', allowEmpty);
  function statsScope(raw: string) {
    const selected = new Set(raw.split(/[,\s]+/).filter(Boolean));
    if ([...selected].some(id => !keys.has(id))) throw new Error('Activity stats guilds must also have scoped intake keys.');
    return selected;
  }
  const messageStats = statsScope(env.INTENDANT_MESSAGE_STATS_GUILDS ?? '');
  const voiceStats = statsScope(env.INTENDANT_VOICE_STATS_GUILDS ?? '');
  const announcementGuilds = new Set((env.INTENDANT_ANNOUNCEMENT_WAKE_GUILDS ?? '').split(/[,\s]+/).filter(Boolean));
  if ([...announcementGuilds].some(id => !keys.has(id))) throw new Error('Announcement wake guilds must also have scoped intake keys.');
  const reactionGuilds = new Set((env.INTENDANT_REACTION_ROLE_GUILDS ?? '').split(/[,\s]+/).filter(Boolean));
  if ([...reactionGuilds].some(id => !keys.has(id))) throw new Error('Reaction Role guilds must also have scoped intake keys.');
  // Explicit operator-only scope. The paired announcement host does not opt in.
  const stickyChannels = new Set((env.INTENDANT_STICKY_MESSAGE_CHANNELS ?? '').split(/[,\s]+/).filter(Boolean));
  if (stickyChannels.size > 12 || [...stickyChannels].some(pair => !/^\d{17,20}:\d{17,20}$/.test(pair) || !keys.has(pair.split(':')[0]))) {
    throw new Error('Sticky message channels require scoped guild and channel IDs with intake keys (up to 12).');
  }
  const automationChannels = channelAutomationScope(env.INTENDANT_CHANNEL_AUTOMATION_CHANNELS ?? '');
  if (!automationChannels || [...automationChannels].some(pair => !keys.has(pair.split(':')[0]))) {
    throw new Error('Channel automations require scoped guild and channel IDs with intake keys (up to 12).');
  }
  return { endpoint: url.href, storage: resolve(storage), keys, messageStats, voiceStats, reactionGuilds, announcementGuilds,
    stickyChannels, automationChannels,
    intents: baseIntents | (messageStats.size || stickyChannels.size || automationChannels.size ? guildMessagesIntent : 0) | (voiceStats.size ? guildVoiceStatesIntent : 0) |
      (reactionGuilds.size ? guildReactionsIntent : 0) };
}

export async function openSingleHostState(storage: string, intents = baseIntents, recoverStale = false) {
  await mkdir(storage, { recursive: true, mode: 0o700 });
  const lockPath = join(storage, 'gateway.lock');
  const path = join(storage, 'checkpoint.json');
  const busy = () => new Error('Another Gateway process owns this directory, or left a stale lock.');
  let lock;
  try { lock = await open(lockPath, 'wx', 0o600); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    if (!recoverStale) throw busy();
    const guardPath = join(storage, 'gateway-recovery.lock');
    const guard = await open(guardPath, 'wx', 0o600).catch(() => { throw busy(); });
    try {
      const raw = (await readFile(lockPath, 'utf8').catch(() => '')).trim();
      if (!/^\d{1,10}$/.test(raw) || Number(raw) < 1 || Number(raw) > 0x7fffffff) throw busy();
      let ownerMissing = false;
      try { process.kill(Number(raw), 0); }
      catch (probe) { ownerMissing = (probe as NodeJS.ErrnoException).code === 'ESRCH'; }
      if (!ownerMissing) throw busy();
      await unlink(lockPath);
      lock = await open(lockPath, 'wx', 0o600);
    } finally {
      await guard.close();
      await unlink(guardPath);
    }
  }
  try { await lock.writeFile(String(process.pid)); } catch (error) {
    await lock.close();
    await unlink(lockPath);
    throw error;
  }
  return {
    async load(): Promise<GatewayCheckpoint | null> {
      let raw: string;
      try { raw = await readFile(path, 'utf8'); } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw error;
      }
      const data = JSON.parse(raw) as (GatewayCheckpoint & { gatewayIntents?: number }) | null;
      if (data === null) return null;
      if (typeof data.sessionId !== 'string' || !/^[\w-]{1,128}$/.test(data.sessionId) ||
          !Number.isSafeInteger(data.sequence) || data.sequence < 0 || !gatewayUrlPattern.test(data.resumeUrl)) {
        throw new Error('Invalid Gateway checkpoint. Retain it for operator review.');
      }
      if ((data.gatewayIntents ?? baseIntents) !== intents) {
        throw new Error('Gateway intents changed. Archive the old checkpoint while stopped before identifying again.');
      }
      return { sequence: data.sequence, sessionId: data.sessionId, resumeUrl: data.resumeUrl };
    },
    async save(checkpoint: GatewayCheckpoint | null) {
      const temporary = path + '.new';
      const file = await open(temporary, 'w', 0o600);
      try { await file.writeFile(JSON.stringify(checkpoint && { ...checkpoint, gatewayIntents: intents }), 'utf8'); await file.sync(); }
      finally { await file.close(); }
      await rename(temporary, path);
    },
    async close() { await lock.close(); await unlink(lockPath); },
  };
}

async function readGatewayBudget(token: string, signal: AbortSignal, fetcher: typeof fetch) {
  const response = await fetcher(gatewayBotUrl, {
    headers: { Authorization: 'Bot ' + token }, redirect: 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (!response.ok) throw new Error('Discord Gateway preflight was refused (HTTP ' + response.status + ').');
  const value = await response.json() as { url?: string; shards?: number; session_start_limit?: { remaining?: number } };
  if (value.shards !== 1 || !value.url || !gatewayUrlPattern.test(value.url) ||
      !Number.isSafeInteger(value.session_start_limit?.remaining) || (value.session_start_limit?.remaining ?? 0) <= 0) {
    throw new Error('Discord did not grant a single-shard session-start budget.');
  }
  return value.url;
}

async function checkReceiverPairing(config: ReturnType<typeof readCommunityHostConfig>, deliver = createCommunityIntakeDelivery(config.endpoint, config.keys)) {
  const signal = AbortSignal.timeout(8000);
  for (const guildId of config.announcementGuilds) {
    await deliver({ type: 'receiver_check', version: 1, guildId }, signal);
  }
}

async function discoverPairedGuilds(endpoint: string, root: string) {
  if (!/^[a-f0-9]{64}$/i.test(root)) throw new GatewayDeliveryError(401);
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.pathname !== communityIntakePath || url.username || url.password || url.search || url.hash) {
    throw new Error('Invalid Intendant endpoint.');
  }
  const response = await fetch(new URL(receiverPairingPath, url.origin), {
    method: 'POST', headers: await signReceiverDiscovery(root, Date.now()),
    redirect: 'error', signal: AbortSignal.timeout(8000),
  });
  if (response.status !== 200) throw new GatewayDeliveryError(response.status);
  const data = await response.json() as { version?: number; guildIds?: unknown[] };
  if (data.version !== 1 || !Array.isArray(data.guildIds) ||
      !data.guildIds.every((id): id is string => typeof id === 'string' && /^\d{17,20}$/.test(id))) throw new Error('Invalid Intendant receiver directory.');
  return [...new Set(data.guildIds)];
}

export function createAnnouncementDirectoryRefresh(
  config: Pick<ReturnType<typeof readCommunityHostConfig>, 'keys' | 'announcementGuilds'>,
  discover: () => Promise<string[]>,
  derive: (id: string) => Promise<ArrayBuffer>,
  now = Date.now,
) {
  let nextAttemptAt = 0;
  let inflight: Promise<void> | undefined;
  return function refresh(): Promise<void> {
    if (inflight) return inflight;
    if (now() < nextAttemptAt) return Promise.resolve();
    nextAttemptAt = now() + 20_000;
    inflight = (async () => {
      const ids = await discover();
      const next = await Promise.all(ids.map(async id => [id, config.keys.get(id) ?? await derive(id)] as const));
      // A failed refresh leaves the last authenticated directory in place.
      config.keys.clear();
      config.announcementGuilds.clear();
      for (const [id, key] of next) {
        config.keys.set(id, key);
        config.announcementGuilds.add(id);
      }
    })().finally(() => { inflight = undefined; });
    return inflight;
  };
}

async function main() {
  if (process.argv[2] !== '--run' && process.env.INTENDANT_GATEWAY_START === '1') {
    throw new Error('Specify --run explicitly to start the Gateway.');
  }
  const hostKey = process.env.INTENDANT_GATEWAY_TOKEN?.trim();
  delete process.env.INTENDANT_GATEWAY_TOKEN;
  let config: ReturnType<typeof readCommunityHostConfig>;
  if (hostKey && (process.argv[2] === '--run' || process.argv[2] === '--pairing-check')) {
    try {
      const guilds = await discoverPairedGuilds(process.env.INTENDANT_COMMUNITY_ENDPOINT ?? '', hostKey);
      if (process.argv[2] === '--pairing-check') {
        console.log('PAIRING_STATUS 204');
        return;
      }
      const keys = await Promise.all(guilds.map(async id => [id, Buffer.from(await deriveCommunityGuildKey(hostKey, id)).toString('hex')]));
      config = readCommunityHostConfig({
        ...process.env,
        INTENDANT_COMMUNITY_GUILD_KEYS: JSON.stringify(Object.fromEntries(keys)),
        INTENDANT_ANNOUNCEMENT_WAKE_GUILDS: guilds.join(','),
        INTENDANT_REACTION_ROLE_GUILDS: '', INTENDANT_VOICE_STATS_GUILDS: '', INTENDANT_MESSAGE_STATS_GUILDS: '',
        INTENDANT_STICKY_MESSAGE_CHANNELS: '', INTENDANT_CHANNEL_AUTOMATION_CHANNELS: '',
      }, true);
    } catch (error) {
      const detail = error instanceof GatewayDeliveryError ? String(error.status) : 'network';
      if (process.argv[2] === '--pairing-check') console.log('PAIRING_STATUS ' + detail);
      else if (process.env.INTENDANT_GATEWAY_TRAY === '1') console.log('INTENDANT_TRAY\tpairing_failed\t' + detail);
      process.exitCode = 1;
      return;
    }
  } else config = readCommunityHostConfig(process.env);
  if (process.argv[2] === '--pairing-check') {
    if (config.keys.size !== 1 || config.announcementGuilds.size !== 1) throw new Error('Pair one server at a time.');
    try {
      await checkReceiverPairing(config);
      console.log('PAIRING_STATUS 204');
    } catch (error) {
      console.log('PAIRING_STATUS ' + (error instanceof GatewayDeliveryError ? error.status : 'network'));
      process.exitCode = 1;
    }
    return;
  }
  if (process.argv[2] !== '--run') {
    if (process.argv[2] && process.argv[2] !== '--check') throw new Error('Use --check or --run.');
    console.log('Configuration valid for ' + config.keys.size + ' guild(s). No network requests made.');
    return;
  }
  const token = process.env.DISCORD_BOT_TOKEN?.trim();
  if (!token || process.env.INTENDANT_GATEWAY_START !== '1') throw new Error('Explicit startup and a bot credential are both required.');
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
  const managed = process.env.INTENDANT_GATEWAY_TRAY === '1';
  const reportTray = (kind: string, detail: string) => {
    if (managed) console.log('INTENDANT_TRAY\t' + kind + '\t' + detail);
  };
  const state = await openSingleHostState(config.storage, config.intents, managed);
  if (managed) {
    // The parent closes its pipe to request a graceful stop on Windows.
    process.stdin.once('end', stop);
    process.stdin.resume();
  }
  const deliver = createCommunityIntakeDelivery(config.endpoint, config.keys);
  const announcements = createHostAnnouncementCoordinator(config.announcementGuilds, async (wake, signal) => {
    try { await deliver(wake, signal); }
    catch (error) {
      if (!signal.aborted) reportTray('wake_failed', error instanceof GatewayDeliveryError ? String(error.status) : 'network');
      throw error;
    }
  }, controller.signal);
  const refresh = hostKey ? createAnnouncementDirectoryRefresh(
    config, () => discoverPairedGuilds(config.endpoint, hostKey), id => deriveCommunityGuildKey(hostKey, id),
  ) : undefined;
  const refreshSafely = () => refresh?.().catch(() => {
    if (!controller.signal.aborted) reportTray('directory_refresh_failed', 'network');
  });
  const refreshTimer = refresh && setInterval(() => { void refreshSafely(); }, 120_000);
  const activity = [
    ...(config.messageStats.size ? [createGatewayMessageMinutes(config.messageStats)] : []),
    ...(config.voiceStats.size ? [createGatewayVoiceMinutes(config.voiceStats)] : []),
  ];
  const forwardStickyActivity = createStickyActivityForwarder(config.stickyChannels, deliver, controller.signal);
  const forwardChannelAutomation = createChannelAutomationForwarder(config.automationChannels, deliver, controller.signal);
  const pending = new Map<string, StatsMinuteEnvelope>();
  const maxQueued = (config.messageStats.size + config.voiceStats.size) * 2;
  let running = 0;
  let dropped = 0;
  const emit = (minutes: StatsMinuteEnvelope[]) => {
    for (const minute of minutes) {
      if (pending.size >= maxQueued) { dropped += 1; continue; }
      pending.set(minute.guildId + ':' + minute.kind + ':' + minute.minute, minute);
    }
    while (running < 4 && pending.size && !controller.signal.aborted) {
      const [key, minute] = pending.entries().next().value!;
      pending.delete(key);
      running += 1;
      void deliver(minute, controller.signal).catch(() => { dropped += 1; }).finally(() => { running -= 1; emit([]); });
    }
  };
  let lastTimer = Date.now();
  const timer = activity.length && setInterval(() => {
    const now = Date.now();
    if (now - lastTimer > 10_000) activity.forEach(collector => collector.disconnect());
    lastTimer = now;
    emit(activity.flatMap(collector => collector.advance(now)));
    if (dropped) { console.error(JSON.stringify({ kind: 'stats_coverage_gap', droppedMinutes: dropped })); dropped = 0; }
  }, 1_000);
  try {
    if (managed && !hostKey) {
      try { await checkReceiverPairing(config, deliver); }
      catch (error) {
        reportTray('pairing_failed', error instanceof GatewayDeliveryError ? String(error.status) : 'network');
        process.exitCode = 1;
        return;
      }
    }
    const url = await readGatewayBudget(token, controller.signal, fetch);
    let lastIdentify = 0;
    await runGatewayCompanion({
      token, url, shard: [0, 1], intents: config.intents, connect: connectGatewayWebSocket,
      acquireIdentify: async (_shard, signal) => {
        await wait(Math.max(0, 5500 - (Date.now() - lastIdentify)), undefined, { signal });
        await readGatewayBudget(token, signal, fetch);
        lastIdentify = Date.now();
      },
      loadCheckpoint: () => state.load(), saveCheckpoint: checkpoint => state.save(checkpoint),
      deliver: async (event, signal) => {
        if (!config.keys.has(event.guildId)) await refreshSafely();
        if (!config.keys.has(event.guildId) || signal.aborted) return;
        try { await deliver(event, signal); }
        catch (error) {
          if (!signal.aborted) reportTray('intake_failed', error instanceof GatewayDeliveryError ? String(error.status) : 'network');
          throw error;
        }
        reportTray('intake_accepted', event.kind);
        announcements.observeEvent(event);
      },
      deliverReaction: config.reactionGuilds.size ? async (event, signal) => {
        if (config.reactionGuilds.has(event.guildId)) await deliver(event, signal);
      } : undefined,
      observeLiveDispatch: activity.length || config.stickyChannels.size || config.automationChannels.size ? (type, data, at) => {
        if (activity.length) emit(activity.flatMap(collector => collector.observe(type, data, at)));
        if (type === 'MESSAGE_CREATE') {
          forwardStickyActivity(data, at);
          forwardChannelAutomation(data, at);
        }
      } : undefined,
      onResumeDrained: () => announcements.wakeAfterResume(),
      onDisconnect: () => activity.forEach(collector => collector.disconnect()),
      onConnected: session => reportTray('connected', session),
      report: (kind, reason) => {
        console.error(JSON.stringify({ kind, reason }));
        reportTray(kind, reason);
      },
    }, controller.signal);
  } finally {
    if (timer) clearInterval(timer);
    if (refreshTimer) clearInterval(refreshTimer);
    controller.abort();
    await announcements.drainWakes();
    process.off('SIGINT', stop); process.off('SIGTERM', stop);
    if (managed) {
      process.stdin.off('end', stop);
      process.stdin.pause();
    }
    await state.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => {
    console.error('Gateway stopped: ' + (error instanceof Error && !/url|fetch failed/i.test(error.message) ? error.message : 'configuration or transport unavailable.'));
    process.exitCode = 1;
  });
}
