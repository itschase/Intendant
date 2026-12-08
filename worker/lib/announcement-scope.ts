import { isValidSnowflake } from './http';
import type { Env } from '../types';

const maxManagedGuilds = 100;

export function readAnnouncementReceiverKey(env: Env, guildId: string): ArrayBuffer | null {
  if (!isManagedAnnouncementGuild(env, guildId)) return null;
  const value = env[`COMMUNITY_RECEIVER_KEY_${guildId}`];
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/i.test(value)) return null;
  return Uint8Array.from(value.match(/../g) ?? [], (byte) => parseInt(byte, 16)).buffer;
}

export function hasExternalAnnouncementReceiver(env: Env, guildId?: string) {
  if ([env.COMMUNITY_INGEST_ROOT, env.COMMUNITY_INGEST_PREVIOUS_ROOT]
    .some((root) => typeof root === 'string' && root.length >= 32)) return true;
  return guildId ? readAnnouncementReceiverKey(env, guildId) !== null
    : [...parseManagedAnnouncementScope(env).guildIds].some(id => readAnnouncementReceiverKey(env, id) !== null);
}

export interface ManagedAnnouncementScope {
  configured: boolean;
  valid: boolean;
  guildIds: ReadonlySet<string>;
}

/**
 * Parse an explicit allowlist of managed Discord server IDs from env.
 * Fails closed whenever a configuration string contains malformed values.
 */
export function parseManagedAnnouncementScope(
  env: Pick<Env, 'COMMUNITY_GATEWAY_GUILD_ID' | 'COMMUNITY_GATEWAY_GUILD_IDS'>,
): ManagedAnnouncementScope {
  const single = env.COMMUNITY_GATEWAY_GUILD_ID?.trim() ?? '';
  const list = env.COMMUNITY_GATEWAY_GUILD_IDS?.trim() ?? '';
  if (!single && !list) {
    return { configured: false, valid: true, guildIds: new Set() };
  }

  const tokens = [
    ...(single ? single.split(/[,\s]+/) : []),
    ...(list ? list.split(/[,\s]+/) : []),
  ].filter(Boolean);

  if (!tokens.length || tokens.length > maxManagedGuilds) {
    return { configured: true, valid: false, guildIds: new Set() };
  }

  const ids = new Set<string>();
  for (const token of tokens) {
    if (!isValidSnowflake(token)) {
      return { configured: true, valid: false, guildIds: new Set() };
    }
    ids.add(token);
  }

  if (ids.size > maxManagedGuilds) {
    return { configured: true, valid: false, guildIds: new Set() };
  }
  return { configured: true, valid: true, guildIds: ids };
}

export function hasManagedAnnouncementConfig(
  env: Pick<Env, 'COMMUNITY_GATEWAY_GUILD_ID' | 'COMMUNITY_GATEWAY_GUILD_IDS'>,
): boolean {
  return parseManagedAnnouncementScope(env).configured;
}

export function hasManagedAnnouncementScope(
  env: Pick<Env, 'COMMUNITY_GATEWAY_GUILD_ID' | 'COMMUNITY_GATEWAY_GUILD_IDS'>,
): boolean {
  const scope = parseManagedAnnouncementScope(env);
  return scope.valid && scope.guildIds.size > 0;
}

export function isManagedAnnouncementGuild(
  env: Pick<Env, 'COMMUNITY_GATEWAY_GUILD_ID' | 'COMMUNITY_GATEWAY_GUILD_IDS'>,
  guildId: string,
): boolean {
  const scope = parseManagedAnnouncementScope(env);
  return scope.valid && scope.guildIds.has(guildId);
}
