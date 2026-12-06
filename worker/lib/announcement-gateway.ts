import { DurableObject } from 'cloudflare:workers';
import { runGatewayCompanion, type GatewaySocket } from '../../shared/community-gateway-companion';
import { connectGatewayWebSocket } from '../../shared/community-gateway-adapters';
import type { GatewayCheckpoint } from '../../shared/community-gateway';
import { persistCommunityMemberEvent } from '../routes/community-ingest';
import type { Env } from '../types';
import { hasManagedAnnouncementConfig, isManagedAnnouncementGuild, parseManagedAnnouncementScope } from './announcement-scope';
import { runAnnouncementTick } from './announcement-tick';
import { createAnnouncementDispatchWake } from './announcement-dispatch-wake';
import { createDepartureWakeScheduler } from './announcement-departure-wake';

const defaultGateway = 'wss://gateway.discord.gg';
const cycleMs = 10 * 60_000; // Stay below Cloudflare's 15-minute alarm/socket limits.
const readyWindowMs = 150_000;
const intents = (1 << 1) | (1 << 2); // GUILD_MEMBERS and GUILD_MODERATION; no message or presence access.

export class AnnouncementGateway extends DurableObject<Env> {
  private running = false;
  private lastAck = 0;
  private reason = 'starting';
  private readonly requestDispatch = createAnnouncementDispatchWake(() => runAnnouncementTick(this.env));
  private readonly scheduleDepartureWake = createDepartureWakeScheduler(() => {
    this.ctx.waitUntil(this.requestDispatch());
  });

  async health(wake = true) {
    // The existing editor may wake the receiver; the Issues status check never does.
    if (wake) await this.ensureRunning();
    const ready = this.running && this.lastAck > 0 && Date.now() - this.lastAck < readyWindowMs;
    return { ready, reason: ready ? 'connected' : this.reason };
  }

  async wakeForEnabledRule() {
    if (!this.configured()) return;
    if (!this.running && (this.reason === 'no_enabled_rules' || this.reason === 'starting' || this.reason === 'configuration_missing')) {
      await this.ctx.storage.delete('retryAt');
    }
    await this.ensureRunning();
  }

  async serviceTick() {
    if (!this.configured()) return;
    await this.ensureRunning();
    // Recover queued work and bounded retries even if the live event signal was interrupted.
    await this.requestDispatch();
  }

  private async ensureRunning() {
    if (!this.configured()) {
      this.reason = hasManagedAnnouncementConfig(this.env) && !parseManagedAnnouncementScope(this.env).valid
        ? 'configuration_invalid'
        : 'configuration_missing';
      return;
    }
    if (this.running) return;
    const retryAt = await this.ctx.storage.get<number>('retryAt') ?? 0;
    if (!this.running && retryAt <= Date.now()) {
      // Start now even if a previous deployment left a deferred alarm behind.
      this.ctx.waitUntil(this.alarm());
    }
  }

  private configured() {
    const scope = parseManagedAnnouncementScope(this.env);
    return Boolean(this.env.DISCORD_BOT_TOKEN?.trim() && scope.valid && scope.guildIds.size > 0 &&
      this.env.COMMUNITY_ANNOUNCEMENTS_ENABLED === 'true');
  }

  async alarm() {
    if (!this.configured() || this.running) return;
    const scope = parseManagedAnnouncementScope(this.env);
    if (!scope.valid || !scope.guildIds.size) return;
    const scopedGuilds = [...scope.guildIds];
    const placeholders = scopedGuilds.map(() => '?').join(',');
    this.running = true;
    this.lastAck = 0;
    this.reason = 'connecting';
    const storage = this.ctx.storage;
    const token = this.env.DISCORD_BOT_TOKEN!.trim();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cycleMs);
    let nextDelay = 1_000;
    try {
      // Opt in only explicitly allowlisted guilds that already have at least one enabled canonical rule.
      const intake = await this.env.DB.prepare(`INSERT INTO community_event_intake (guild_id, enabled)
        SELECT DISTINCT guild_id, 1 FROM announcement_rules WHERE guild_id IN (${placeholders}) AND enabled = 1
          AND id = 'announcement-' || kind
        ON CONFLICT(guild_id) DO UPDATE SET enabled=1 WHERE enabled=0`).bind(...scopedGuilds).run();
      if (intake.meta.changes) console.info('Announcement intake enabled for scoped guild(s)');
      const optedIn = await this.env.DB.prepare(`SELECT 1 AS ready FROM community_event_intake WHERE guild_id IN (${placeholders}) AND enabled=1 LIMIT 1`)
        .bind(...scopedGuilds).first();
      if (!optedIn) {
        this.reason = 'no_enabled_rules';
        nextDelay = 60_000;
        return;
      }
      // Drain any due work left across a DO restart/cycle rotation without waiting for cron.
      this.ctx.waitUntil(this.requestDispatch());
      let hasCheckpoint = false;
      let identifyPermit = false;
      let replayMayHaveAnnouncements = false;
      await runGatewayCompanion({
        token, url: defaultGateway, shard: [0, 1], intents,
        connect: async (url, signal) => {
          identifyPermit = false;
          if (!hasCheckpoint) {
            // Acquire the budget in the alarm/RPC before opening a socket. The HELLO
            // callback can then send IDENTIFY without network or storage I/O.
            const now = Date.now();
            const lastIdentify = await storage.get<number>('lastIdentify') ?? 0;
            if (now - lastIdentify < 15_000) {
              this.reason = 'identify_cooldown';
              throw new Error('Identify cooldown');
            }
            this.reason = 'identify_budget_check';
            let res: Response;
            try {
              res = await fetch('https://discord.com/api/v10/gateway/bot', {
                headers: { Authorization: 'Bot ' + token },
                redirect: 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
              });
            } catch {
              this.reason = 'identify_budget_network';
              throw new Error('Gateway budget lookup failed');
            }
            if (!res.ok) {
              this.reason = 'identify_budget_http_' + res.status;
              await res.body?.cancel();
              throw new Error('Gateway budget unavailable');
            }
            const budget = await res.json() as { shards?: number; session_start_limit?: { remaining?: number } };
            if (budget.shards !== 1 || !Number.isSafeInteger(budget.session_start_limit?.remaining)) {
              this.reason = 'identify_budget_invalid';
              throw new Error('Unexpected Gateway shard configuration');
            }
            if (!(Number(budget.session_start_limit?.remaining) > 0)) {
              this.reason = 'identify_budget_exhausted';
              throw new Error('Gateway session-start budget exhausted');
            }
            await storage.put('lastIdentify', now);
            identifyPermit = true;
          }
          return this.openSocket(url, signal);
        },
        acquireIdentify: async () => {
          if (!identifyPermit) throw new Error('Missing reserved Gateway session permit');
          identifyPermit = false;
        },
        loadCheckpoint: async () => {
          const saved = await storage.get<GatewayCheckpoint>('checkpoint') ?? null;
          hasCheckpoint = Boolean(saved);
          return saved;
        },
        saveCheckpoint: async (checkpoint) => {
          if (checkpoint) await storage.put('checkpoint', checkpoint);
          else await storage.delete('checkpoint');
          hasCheckpoint = Boolean(checkpoint);
        },
        deliver: async (event, signal) => {
          if (!isManagedAnnouncementGuild(this.env, event.guildId) || signal.aborted) return;
          await persistCommunityMemberEvent(this.env, event, Date.now(), true);
          if (event.replayed) {
            // Only timestamped candidates can be eligible after a replay. Wait until the
            // complete batch is durable so a later disappearance still suppresses Welcome.
            replayMayHaveAnnouncements ||= (event.kind === 'member_join' && Boolean(event.member?.joinedAt)) ||
              (event.kind === 'member_update' && Boolean(event.member?.premiumSince && event.member.joinedAt));
            return;
          }
          if (event.kind === 'member_leave') {
            // Give a corresponding ban time to arrive before classifying it as Goodbye.
            this.scheduleDepartureWake(event.observedAt);
          } else {
            // Start Welcome, Boost, and Ban immediately after durable intake.
            this.ctx.waitUntil(this.requestDispatch());
          }
        },
        onResumeDrained: () => {
          if (!replayMayHaveAnnouncements) return;
          replayMayHaveAnnouncements = false;
          this.ctx.waitUntil(this.requestDispatch());
        },
        onDisconnect: () => { this.lastAck = 0; },
        report: (state, reason) => {
          if (reason !== 'transport_closed' || !/^(socket_|identify_)/.test(this.reason)) this.reason = reason;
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
        if (this.configured()) {
          const retryAt = Date.now() + nextDelay;
          await storage.put('retryAt', retryAt);
          await storage.setAlarm(retryAt);
        }
      } finally {
        this.running = false;
      }
    }
  }

  private async openSocket(url: string, signal: AbortSignal): Promise<GatewaySocket> {
    this.reason = 'socket_opening';
    let ws: GatewaySocket;
    try {
      ws = await connectGatewayWebSocket(url, signal);
    } catch {
      this.reason = 'socket_upgrade_failed';
      throw new Error('Gateway upgrade failed');
    }
    this.reason = 'socket_open';
    return {
      send: (frame) => ws.send(frame),
      close: (code) => ws.close(code),
      listen: (receive, closed) => {
        let authenticated = false;
        return ws.listen((frame) => {
          const packet = frame as { op?: unknown; t?: unknown } | null;
          if (packet?.op === 10) this.reason = 'socket_waiting_for_discord_session';
          if (packet?.op === 0 && (packet.t === 'READY' || packet.t === 'RESUMED')) {
            this.reason = 'socket_waiting_for_heartbeat';
            authenticated = true;
          }
          if (packet?.op === 11 && authenticated) {
            if (!this.lastAck) console.info('Announcement Gateway heartbeat confirmed');
            this.lastAck = Date.now();
          }
          receive(frame);
        }, (code) => {
          this.reason = 'socket_close_' + code;
          closed(code);
        });
      },
    };
  }
}
