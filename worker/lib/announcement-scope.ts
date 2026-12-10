import { isValidSnowflake } from './http';
import type { Env } from '../types';

const maxManagedGuilds = 100;

export function usesInstalledAnnouncementGuilds(env: Pick<Env, 'COMMUNITY_GATEWAY_SCOPE'>) {
  return env.COMMUNITY_GATEWAY_SCOPE === 'installed';
}

export function readGatewayHostKey(env: Env): string | null {
  const value = env.GATEWAY_TOKEN?.trim();
  return value && /^[a-f0-9]{64}$/i.test(value) ? value : null;
}

export function hasExternalAnnouncementReceiver(env: Env, guildId?: string) {
  if ([env.COMMUNITY_INGEST_ROOT, env.COMMUNITY_INGEST_PREVIOUS_ROOT]
    .some((root) => typeof root === 'string' && root.length >= 32)) return true;
  return readGatewayHostKey(env) !== null &&
    (guildId ? isManagedAnnouncementGuild(env, guildId) : hasManagedAnnouncementScope(env));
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
  env: Pick<Env, 'COMMUNITY_GATEWAY_GUILD_ID' | 'COMMUNITY_GATEWAY_GUILD_IDS' | 'COMMUNITY_GATEWAY_SCOPE'>,
): boolean {
  const scope = parseManagedAnnouncementScope(env);
  return usesInstalledAnnouncementGuilds(env) || (scope.valid && scope.guildIds.size > 0);
}

export function isManagedAnnouncementGuild(
  env: Pick<Env, 'COMMUNITY_GATEWAY_GUILD_ID' | 'COMMUNITY_GATEWAY_GUILD_IDS' | 'COMMUNITY_GATEWAY_SCOPE'>,
  guildId: string,
): boolean {
  const scope = parseManagedAnnouncementScope(env);
  return isValidSnowflake(guildId) && (usesInstalledAnnouncementGuilds(env) || (scope.valid && scope.guildIds.has(guildId)));
}
