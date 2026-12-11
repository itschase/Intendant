import { isValidSnowflake } from './http';

export const NETWORK_SOCIAL_DESTINATION_LIMIT = 5;

// Both servers must be active members of the same concrete network. Multiple
// networks are not transitive: A→B→C cannot create an A→C permission.
export function networkSocialMembership(network: string, guild: string): string {
  return `(${network} = ${guild} OR EXISTS (
    SELECT 1 FROM server_network_peers p
    WHERE p.owner_guild_id = ${network} AND p.peer_guild_id = ${guild} AND p.state = 'active'
  ))`;
}

export function networkSocialDeliveryEligible(ruleAlias: string, requireEnabled: boolean): string {
  return `(${ruleAlias}.network_source_rule_id IS NULL OR EXISTS (
    SELECT 1 FROM social_alert_rules parent
    JOIN server_networks n ON n.owner_guild_id = ${ruleAlias}.network_owner_guild_id
    WHERE parent.id = ${ruleAlias}.network_source_rule_id AND parent.network_source_rule_id IS NULL
      AND parent.source_id = ${ruleAlias}.source_id
      AND parent.guild_id <> ${ruleAlias}.guild_id
      ${requireEnabled ? 'AND parent.enabled = 1' : ''}
      AND ${networkSocialMembership('n.owner_guild_id', 'parent.guild_id')}
      AND ${networkSocialMembership('n.owner_guild_id', `${ruleAlias}.guild_id`)}
      AND NOT EXISTS (SELECT 1 FROM social_alert_rules local
        WHERE local.guild_id = ${ruleAlias}.guild_id AND local.source_id = ${ruleAlias}.source_id
        AND local.channel_id = ${ruleAlias}.channel_id AND local.thread_id IS ${ruleAlias}.thread_id
        AND local.network_source_rule_id IS NULL AND local.enabled = 1)
  ))`;
}

export function networkSocialRoleIds(value: unknown, targetGuildId: string): string[] | null {
  if (!Array.isArray(value) || value.length > 10 ||
      !value.every((id) => typeof id === 'string' && isValidSnowflake(id) && id !== targetGuildId)) return null;
  return [...new Set<string>(value)];
}
