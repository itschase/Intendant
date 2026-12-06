import { DurableObject } from 'cloudflare:workers';
import { runGatewayCompanion, type GatewaySocket } from '../../shared/community-gateway-companion';
import type { GatewayCheckpoint } from '../../shared/community-gateway';
import { persistCommunityMemberEvent } from '../routes/community-ingest';
import type { Env } from '../types';
import { runAnnouncementTick } from './announcement-tick';

const defaultGateway = 'wss://gateway.discord.gg';
const cycleMs = 10 * 60_000; // Stay below Cloudflare's 15-minute alarm/socket limits.
const readyWindowMs = 150_000;
const intents = (1 << 1) | (1 << 2); // GUILD_MEMBERS and GUILD_MODERATION; no message or presence access.

export class AnnouncementGateway extends DurableObject<Env> {
  private running = false;
  private lastAck = 0;
  private reason = 'starting';

  async health() {
    // An authenticated workspace check can wake the receiver during initial cron propagation.
    await this.ensureRunning();
    const ready = this.running && this.lastAck > 0 && Date.now() - this.lastAck < readyWindowMs;
    return { ready, reason: ready ? 'connected' : this.reason };
  }

  async serviceTick() {
    if (!this.configured()) return;
    await this.ensureRunning();
    // Render on the Durable Object CPU budget, not the Free Worker cron budget.
    await runAnnouncementTick(this.env);
  }

  private async ensureRunning() {
    if (!this.configured() || this.running) return;
    const store = this.ctx.storage;
    if (await store.getAlarm() == null) await store.setAlarm(Date.now() + 100);
  }

  private configured() {
    return Boolean(this.env.DISCORD_BOT_TOKEN && /^\d{17,20}$/.test(this.env.COMMUNITY_GATEWAY_GUILD_ID ?? '') &&
      this.env.COMMUNITY_ANNOUNCEMENTS_ENABLED === 'true');
  }

  async alarm() {
    if (!this.configured() || this.running) return;
    this.running = true;
    this.lastAck = 0;
    this.reason = 'connecting';
    const storage = this.ctx.storage;
    const guildId = this.env.COMMUNITY_GATEWAY_GUILD_ID!;
    const token = this.env.DISCORD_BOT_TOKEN!;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cycleMs);
    let nextDelay = 1_000;
    try {
      // Only opt in this deployment's selected guild, and only if its owner has enabled an announcement.
      const intake = await this.env.DB.prepare(`INSERT INTO community_event_intake (guild_id, enabled)
        SELECT guild_id, 1 FROM announcement_rules WHERE guild_id = ? AND enabled = 1
          AND id = 'announcement-' || kind LIMIT 1
        ON CONFLICT(guild_id) DO UPDATE SET enabled=1 WHERE enabled=0`).bind(guildId).run();
      if (intake.meta.changes) console.info('Announcement intake enabled for scoped guild');
      const optedIn = await this.env.DB.prepare('SELECT 1 AS ready FROM community_event_intake WHERE guild_id=? AND enabled=1')
        .bind(guildId).first();
      if (!optedIn) {
        this.reason = 'no_enabled_rules';
        nextDelay = 60_000;
        return;
      }
      await runGatewayCompanion({
        token, url: defaultGateway, shard: [0, 1], intents,
        connect: (url, signal) => this.openSocket(url, signal),
        acquireIdentify: async (_shard, signal) => {
          const now = Date.now();
          const lastIdentify = await storage.get<number>('lastIdentify') ?? 0;
          if (now - lastIdentify < 60_000) throw new Error('Identify cooldown');
          const res = await fetch('https://discord.com/api/v10/gateway/bot', {
            headers: { Authorization: 'Bot ' + token }, redirect: 'error',
            signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
          });
          if (!res.ok) { await res.body?.cancel(); throw new Error('Gateway budget unavailable'); }
          const budget = await res.json() as { shards?: number; session_start_limit?: { remaining?: number } };
          if (budget.shards !== 1 || !(Number(budget.session_start_limit?.remaining) > 0)) throw new Error('Gateway identify unavailable');
          await storage.put('lastIdentify', now);
        },
        loadCheckpoint: async () => await storage.get<GatewayCheckpoint>('checkpoint') ?? null,
        saveCheckpoint: async (checkpoint) => {
          if (checkpoint) await storage.put('checkpoint', checkpoint);
          else await storage.delete('checkpoint');
        },
        deliver: async (event, signal) => {
          if (event.guildId !== guildId || signal.aborted) return;
          await persistCommunityMemberEvent(this.env, event, Date.now(), true);
        },
        onDisconnect: () => { this.lastAck = 0; },
        report: (state, reason) => {
          this.reason = reason;
          if (state === 'blocked') {
            nextDelay = 5 * 60_000;
            console.warn('Announcement Gateway blocked', reason);
          }
        },
      }, controller.signal);
    } catch {
      this.reason = 'receiver_retry';
      nextDelay = 60_000;
      console.warn('Announcement Gateway will retry');
    } finally {
      clearTimeout(timer);
      this.lastAck = 0;
      try {
        if (this.configured()) await storage.setAlarm(Date.now() + nextDelay);
      } finally {
        this.running = false;
      }
    }
  }

  private async openSocket(url: string, signal: AbortSignal): Promise<GatewaySocket> {
    const target = new URL(url);
    target.protocol = 'https:';
    const response = await fetch(target, {
      headers: { Upgrade: 'websocket' }, redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    });
    const ws = response.webSocket;
    if (!ws || response.status !== 101) {
      await response.body?.cancel();
      throw new Error('Gateway upgrade failed');
    }
    if (signal.aborted) {
      ws.accept();
      ws.close(4000);
      signal.throwIfAborted();
    }
    return {
      send: (frame) => ws.send(JSON.stringify(frame)),
      close: (code) => { if (ws.readyState < WebSocket.CLOSING) ws.close(code); },
      listen: (receive, closed) => {
        let authenticated = false;
        const onMessage = (event: MessageEvent) => {
          if (typeof event.data !== 'string' || event.data.length > 1_048_576) { closed(1009); return; }
          try {
            const frame = JSON.parse(event.data) as { op?: unknown; t?: unknown } | null;
            if (frame?.op === 0 && (frame.t === 'READY' || frame.t === 'RESUMED')) authenticated = true;
            if (frame?.op === 11 && authenticated) {
              if (!this.lastAck) console.info('Announcement Gateway heartbeat confirmed');
              this.lastAck = Date.now();
            }
            receive(frame);
          } catch { closed(1007); }
        };
        const onClose = (event: CloseEvent) => closed(event.code);
        const onError = () => closed(1006);
        ws.addEventListener('message', onMessage);
        ws.addEventListener('close', onClose);
        ws.addEventListener('error', onError);
        ws.accept();
        return () => {
          ws.removeEventListener('message', onMessage);
          ws.removeEventListener('close', onClose);
          ws.removeEventListener('error', onError);
        };
      },
    };
  }
}
