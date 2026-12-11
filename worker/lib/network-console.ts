import type { NetworkChange, NetworkLink, NetworkPeerState, NetworkPortfolio, NetworkWorkspace } from '../../shared/network-console';

interface PeerRow {
  owner_guild_id: string;
  peer_guild_id: string;
  name: string;
  state: NetworkPeerState;
  owner_directory: number;
  peer_directory: number;
}

const selection = `SELECT p.owner_guild_id, p.peer_guild_id, p.state, p.owner_directory,
  p.peer_directory, n.name FROM server_network_peers p JOIN server_networks n ON n.owner_guild_id = p.owner_guild_id`;
const maxPeers = 20;

export async function loadNetworkPortfolio(db: D1Database, verifiedGuildIds: string[]): Promise<NetworkPortfolio> {
  if (!verifiedGuildIds.length) return { networks: [], limited: false };
  const limit = 100;
  const { results } = await db.prepare(`WITH managed AS (SELECT DISTINCT value AS id FROM json_each(?)),
    networks AS (
      SELECT n.owner_guild_id AS id, n.name FROM managed JOIN server_networks n ON n.owner_guild_id = managed.id
      ORDER BY n.name COLLATE NOCASE, n.owner_guild_id LIMIT ?
    )
    SELECT n.id AS guildId, n.name,
      SUM(CASE WHEN p.state = 'active' THEN 1 ELSE 0 END) AS connected,
      SUM(CASE WHEN p.state = 'pending' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN p.state = 'paused' THEN 1 ELSE 0 END) AS paused
    FROM networks n LEFT JOIN server_network_peers p ON p.owner_guild_id = n.id
      AND p.peer_guild_id IN (SELECT id FROM managed)
    GROUP BY n.id, n.name ORDER BY n.name COLLATE NOCASE, n.id`)
    .bind(JSON.stringify(verifiedGuildIds), limit + 1).all<NetworkPortfolio['networks'][number]>();
  return { networks: results.slice(0, limit), limited: results.length > limit };
}

export async function loadNetworkWorkspace(db: D1Database, guildId: string): Promise<NetworkWorkspace> {
  const [network, outbound, inbound, directory] = await db.batch([
    db.prepare('SELECT name FROM server_networks WHERE owner_guild_id = ?').bind(guildId),
    db.prepare(`${selection} WHERE p.owner_guild_id = ? ORDER BY p.peer_guild_id LIMIT ?`).bind(guildId, maxPeers),
    db.prepare(`${selection} WHERE p.peer_guild_id = ? ORDER BY p.owner_guild_id LIMIT ?`).bind(guildId, maxPeers),
    db.prepare(`WITH visible_networks(owner_guild_id) AS (
      SELECT owner_guild_id FROM server_networks WHERE owner_guild_id = ?1
      UNION ALL
      SELECT owner_guild_id FROM server_network_peers
      WHERE peer_guild_id = ?1 AND state = 'active' AND owner_directory = 1 AND peer_directory = 1
    )
    SELECT p.owner_guild_id, p.peer_guild_id, p.directory_label
    FROM visible_networks v JOIN server_network_peers p ON p.owner_guild_id = v.owner_guild_id
    WHERE p.state = 'active' AND p.owner_directory = 1 AND p.peer_directory = 1 AND p.directory_label IS NOT NULL
    ORDER BY p.owner_guild_id, p.peer_guild_id LIMIT 420`).bind(guildId),
  ]);
  const links = [...outbound.results, ...inbound.results].map((raw): NetworkLink => {
    const row = raw as unknown as PeerRow;
    return {
      ownerGuildId: row.owner_guild_id,
      peerGuildId: row.peer_guild_id,
      networkName: row.name,
      state: row.state,
      ownDirectory: Boolean(row.owner_guild_id === guildId ? row.owner_directory : row.peer_directory),
      mutualDirectory: row.state === 'active' && Boolean(row.owner_directory && row.peer_directory),
    };
  });
  const groups = new Map<string, NetworkWorkspace['directories'][number]>();
  for (const raw of directory.results) {
    const row = raw as { owner_guild_id: string; peer_guild_id: string; directory_label: string };
    const group = groups.get(row.owner_guild_id) ?? { ownerGuildId: row.owner_guild_id, members: [] };
    group.members.push({ guildId: row.peer_guild_id, label: row.directory_label });
    groups.set(row.owner_guild_id, group);
  }
  return { ownedName: (network.results[0] as { name?: string } | undefined)?.name ?? null, links, directories: [...groups.values()] };
}

export async function applyNetworkChange(
  db: D1Database, guildId: string, actorGuildName: string, input: NetworkChange,
  options?: { verifiedPairAdministrator?: boolean },
): Promise<boolean> {
  let query: D1PreparedStatement;
  if (input.action === 'save') {
    query = db.prepare(`INSERT INTO server_networks(owner_guild_id, name) VALUES (?, ?)
      ON CONFLICT(owner_guild_id) DO UPDATE SET name = excluded.name`).bind(guildId, input.name);
  } else if (input.action === 'invite' || input.action === 'connect') {
    const insert = db.prepare(`INSERT INTO server_network_peers(owner_guild_id, peer_guild_id, state)
      SELECT ?1, ?2, ?4 WHERE
        EXISTS (SELECT 1 FROM server_networks WHERE owner_guild_id = ?1)
        AND (SELECT count(*) FROM server_network_peers WHERE owner_guild_id = ?1) < ?3
        AND (SELECT count(*) FROM server_network_peers WHERE peer_guild_id = ?2) < ?3
        AND NOT EXISTS (SELECT 1 FROM server_network_peers WHERE owner_guild_id = ?2 AND peer_guild_id = ?1)
      ON CONFLICT DO NOTHING`).bind(guildId, input.peerGuildId, maxPeers, input.action === 'connect' ? 'active' : 'pending');
    if (input.action === 'connect') {
      if (!options?.verifiedPairAdministrator) return false;
      // A verified administrator on both sides can complete an older request.
      const [accepted, created] = await db.batch([
        db.prepare(`UPDATE server_network_peers SET state = 'active'
          WHERE state = 'pending' AND ((owner_guild_id = ?1 AND peer_guild_id = ?2)
            OR (owner_guild_id = ?2 AND peer_guild_id = ?1))`).bind(guildId, input.peerGuildId),
        insert,
      ]);
      if (accepted.meta.changes > 0 || created.meta.changes > 0) return true;
      return Boolean(await db.prepare(`SELECT 1 FROM server_network_peers WHERE state = 'active'
        AND ((owner_guild_id = ?1 AND peer_guild_id = ?2) OR (owner_guild_id = ?2 AND peer_guild_id = ?1))`)
        .bind(guildId, input.peerGuildId).first());
    }
    query = insert;
  } else {
    const outbound = input.direction === 'outbound';
    const pair = outbound ? [guildId, input.otherGuildId] : [input.otherGuildId, guildId];
    const match = 'WHERE owner_guild_id = ? AND peer_guild_id = ?';
    const stopNetworkSocial = () => db.prepare(`UPDATE social_alert_rules SET network_enabled = 0
      WHERE network_owner_guild_id = ?1 AND network_enabled = 1
        AND (guild_id = ?2 OR network_source_rule_id IN (SELECT id FROM social_alert_rules WHERE guild_id = ?2))`).bind(...pair);
    if (input.action === 'accept' && !outbound) {
      query = db.prepare(`UPDATE server_network_peers SET state = 'active' ${match} AND state = 'pending'`).bind(...pair);
    } else if (input.action === 'pause') {
      const [paused] = await db.batch([
        db.prepare(`UPDATE server_network_peers SET state = 'paused', owner_directory = 0, peer_directory = 0, directory_label = NULL ${match} AND state = 'active'`).bind(...pair),
        db.prepare(`DELETE FROM network_role_mappings ${match} AND EXISTS (
          SELECT 1 FROM server_network_peers WHERE owner_guild_id = ? AND peer_guild_id = ? AND state = 'paused')`).bind(...pair, ...pair),
        db.prepare(`UPDATE network_event_log_settings
          SET link_suspended = 1, next_attempt_at = ?, revision = ?
          WHERE link_owner_id = ? AND link_peer_id = ? AND link_suspended = 0
          AND EXISTS (SELECT 1 FROM server_network_peers WHERE owner_guild_id = ? AND peer_guild_id = ? AND state = 'paused')`)
          .bind(Number.MAX_SAFE_INTEGER, crypto.randomUUID(), ...pair, ...pair),
        stopNetworkSocial(),
      ]);
      return paused.meta.changes > 0;
    } else if (input.action === 'resume' && outbound) {
      query = db.prepare(`UPDATE server_network_peers SET state = 'pending' ${match} AND state = 'paused'`).bind(...pair);
    } else if (input.action === 'disconnect') {
      const [disconnected] = await db.batch([
        db.prepare(`DELETE FROM server_network_peers ${match}`).bind(...pair),
        stopNetworkSocial(),
      ]);
      return disconnected.meta.changes > 0;
    } else if (input.action === 'directory') {
      const set = outbound ? 'owner_directory = ?' : 'peer_directory = ?, directory_label = ?';
      const values = outbound ? [Number(input.enabled)] : [Number(input.enabled), input.enabled ? actorGuildName : null];
      query = db.prepare(`UPDATE server_network_peers SET ${set} ${match} AND state = 'active'`).bind(...values, ...pair);
    } else {
      return false;
    }
  }
  return (await query.run()).meta.changes > 0;
}
