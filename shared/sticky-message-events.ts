export interface StickyMessageEvent {
  version: 1;
  type: 'sticky_message_activity';
  guildId: string;
  channelId: string;
  messageId: string;
  observedAt: number;
}
export type ChannelAutomationEvent = Omit<StickyMessageEvent, 'type'> & { type: 'channel_automation_activity' };
const id = (value: unknown): value is string => typeof value === 'string' && /^[1-9]\d{16,19}$/.test(value);
const keys = ['version', 'type', 'guildId', 'channelId', 'messageId', 'observedAt'];

function isChannelActivity(value: unknown, type: StickyMessageEvent['type'] | ChannelAutomationEvent['type']): boolean {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === keys.length && keys.every(key => Object.hasOwn(v, key))
    && v.version === 1 && v.type === type && id(v.guildId) && id(v.channelId) && id(v.messageId)
    && typeof v.observedAt === 'number' && Number.isSafeInteger(v.observedAt) && v.observedAt > 0;
}

export function isStickyMessageEvent(value: unknown): value is StickyMessageEvent {
  return isChannelActivity(value, 'sticky_message_activity');
}

export function isChannelAutomationEvent(value: unknown): value is ChannelAutomationEvent {
  return isChannelActivity(value, 'channel_automation_activity');
}

/** Only explicitly scoped, human-authored ordinary posts. No user ID or content leaves the host. */
export function projectStickyMessageEvent(
  packet: unknown, observedAt: number, scope: ReadonlySet<string>,
): StickyMessageEvent | null {
  if (!packet || typeof packet !== 'object') return null;
  const v = packet as Record<string, unknown>, author = v.author as { id?: unknown; bot?: unknown; system?: unknown } | null;
  if (!id(v.guild_id) || !id(v.channel_id) || !scope.has(v.guild_id + ':' + v.channel_id) ||
    v.type !== 0 || v.webhook_id != null || v.application_id != null || !author || !id(author.id)
    || (author.bot !== false && author.bot !== undefined) || (author.system !== false && author.system !== undefined)) return null;
  const event: StickyMessageEvent = { version: 1, type: 'sticky_message_activity', guildId: v.guild_id,
    channelId: v.channel_id, messageId: typeof v.id === 'string' ? v.id : '', observedAt };
  return isStickyMessageEvent(event) ? event : null;
}

export const MIN_STICKY_ACTIVITY_INTERVAL_MS = 60_000;
export const CHANNEL_AUTOMATION_INTERVAL_MS = 30_000;

export function channelAutomationScope(raw: string, maxChannels = 12): ReadonlySet<string> | null {
  const pairs = new Set(raw.split(/[,\s]+/).filter(Boolean));
  return pairs.size <= maxChannels && [...pairs].every(pair => {
    const [guild, channel, extra] = pair.split(':');
    return !extra && !pair.endsWith(':') && id(guild) && id(channel);
  }) ? pairs : null;
}

/** Bounded best-effort wake path: no unbounded queue or replay on reconnect. */
export function createStickyActivityForwarder(
  scope: ReadonlySet<string>, deliver: (event: StickyMessageEvent, signal: AbortSignal) => Promise<void>, signal: AbortSignal,
) {
  return createChannelActivityForwarder(scope, deliver, signal, MIN_STICKY_ACTIVITY_INTERVAL_MS);
}

export function createChannelAutomationForwarder(
  scope: ReadonlySet<string>, deliver: (event: ChannelAutomationEvent, signal: AbortSignal) => Promise<void>, signal: AbortSignal,
) {
  return createChannelActivityForwarder(scope,
    (event, currentSignal) => deliver({ ...event, type: 'channel_automation_activity' }, currentSignal),
    signal, CHANNEL_AUTOMATION_INTERVAL_MS);
}

function createChannelActivityForwarder(
  scope: ReadonlySet<string>, deliver: (event: StickyMessageEvent, signal: AbortSignal) => Promise<void>,
  signal: AbortSignal, intervalMs: number,
) {
  const next = new Map<string, number>();
  let inFlight = 0;
  return (packet: unknown, observedAt: number) => {
    if (signal.aborted || inFlight >= 2) return;
    const event = projectStickyMessageEvent(packet, observedAt, scope);
    if (!event) return;
    const key = event.guildId + ':' + event.channelId;
    if (observedAt < (next.get(key) ?? 0)) return;
    next.set(key, observedAt + intervalMs);
    inFlight += 1;
    void Promise.resolve().then(() => signal.aborted ? undefined : deliver(event, signal)).catch(() => {})
      .finally(() => { inFlight -= 1; });
  };
}
