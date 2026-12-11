import {
  parseNetworkRoleRuleDraft, rehearseNetworkRoleRules, type NetworkRoleRehearsalRule, type NetworkRoleRuleDraft, type RoleObservation,
} from '../../shared/network-role-rehearsal';
import { readRoleOperationJson } from './discord-role-operation';
import { errorResponse, jsonResponse } from './http';

type Pair = { ownerGuildId: string; peerGuildId: string };
type RoleDraftRow = { rules_json: string; revision: string; updated_at: number };
type ClassicMappingRow = { id: string; source_guild_id: string; source_role_id: string; target_guild_id: string; target_role_id: string };

const activeLink = `EXISTS (SELECT 1 FROM server_network_peers WHERE owner_guild_id = ?2 AND peer_guild_id = ?3 AND state = 'active')`;
const sameDraft = 'source_guild_id = ?1 AND owner_guild_id = ?2 AND peer_guild_id = ?3';

export async function networkRoleRuleDraft(request: Request, db: D1Database, source: string, pair: Pair, catalog: RoleObservation) {
  const { ownerGuildId, peerGuildId } = pair;
  const target = source === ownerGuildId ? peerGuildId : ownerGuildId;
  const key = [source, ownerGuildId, peerGuildId] as const;
  const empty: NetworkRoleRuleDraft = { revision: null, rules: [], updatedAt: null };
  if (request.method === 'GET') {
    const row = await db.prepare(`SELECT rules_json, revision, updated_at FROM network_role_rule_drafts
      WHERE ${sameDraft} AND ${activeLink}`).bind(...key).first<RoleDraftRow>();
    if (!row) return jsonResponse(empty);
    const rules = parseNetworkRoleRuleDraft(JSON.parse(row.rules_json), source, target);
    if (!rules) return errorResponse(409, 'The saved rule draft could not be read.', 'ROLE_RULE_DRAFT_INVALID');
    return jsonResponse({ revision: row.revision, rules, updatedAt: row.updated_at } satisfies NetworkRoleRuleDraft);
  }

  const invalid = () => errorResponse(400, 'Check the rules and the selected server roles.', 'ROLE_RULE_DRAFT_INVALID');
  let body: Record<string, unknown>;
  try {
    const raw = await readRoleOperationJson(request, 12 * 1024);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid();
    body = raw as Record<string, unknown>;
  } catch (error) {
    return error instanceof RangeError ? errorResponse(413, 'The role draft is too large.', 'BODY_TOO_LARGE') : invalid();
  }
  const expected = body.revision;
  if (expected !== null && (typeof expected !== 'string' || !/^[a-f0-9-]{36}$/.test(expected))) return invalid();
  const rules = parseNetworkRoleRuleDraft(body.rules, source, target);
  if (!rules) return invalid();
  if (rules.length) {
    const mapped = await db.prepare(`SELECT id, source_guild_id, source_role_id, target_guild_id, target_role_id
      FROM network_role_mappings WHERE owner_guild_id = ? AND peer_guild_id = ? AND target_owner_id IS NOT NULL LIMIT 5`)
      .bind(ownerGuildId, peerGuildId).all<ClassicMappingRow>();
    const classic = mapped.results.filter(row => catalog.get(row.source_guild_id)?.has(row.source_role_id) &&
      catalog.get(row.target_guild_id)?.has(row.target_role_id)).map((row): NetworkRoleRehearsalRule => ({
      version: 1, name: 'Classic mapping', id: row.id, enabled: true, priority: 0,
      conditions: [{ guildId: row.source_guild_id, roleIds: [row.source_role_id], predicate: 'all', count: 1 }],
      actions: [{ guildId: row.target_guild_id, roleId: row.target_role_id, operation: 'add' }],
    }));
    const result = rehearseNetworkRoleRules([...rules, ...classic], catalog, new Map());
    if (!result.ok) {
      const message = result.error === 'cycle' ? 'The draft and approved mappings contain a role cycle.'
        : result.error === 'conflicting_actions' ? 'A rule cannot add and remove the same role.'
          : 'A rule contains settings or roles that could not be verified.';
      return errorResponse(409, message, 'ROLE_RULE_DRAFT_UNVERIFIED');
    }
  }
  if (!rules.length && expected === null) return jsonResponse(empty);
  const revision = crypto.randomUUID();
  const now = Date.now();
  const saved = !rules.length
    ? await db.prepare(`DELETE FROM network_role_rule_drafts WHERE ${sameDraft} AND revision = ?4 AND ${activeLink}`)
      .bind(...key, expected).run()
    : expected === null
      ? await db.prepare(`INSERT INTO network_role_rule_drafts
        (source_guild_id, owner_guild_id, peer_guild_id, revision, rules_json, updated_at)
        SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE ${activeLink}
          AND (SELECT COUNT(*) FROM network_role_rule_drafts WHERE source_guild_id = ?1) < 40
        ON CONFLICT DO NOTHING`).bind(...key, revision, JSON.stringify(rules), now).run()
      : await db.prepare(`UPDATE network_role_rule_drafts SET revision = ?4, rules_json = ?5, updated_at = ?6
        WHERE ${sameDraft} AND revision = ?7 AND ${activeLink}`)
        .bind(...key, revision, JSON.stringify(rules), now, expected).run();
  if (saved.meta.changes !== 1) {
    return errorResponse(409, 'The connection or draft changed, or this server reached its draft limit. Reload before saving.', 'ROLE_RULE_DRAFT_CONFLICT');
  }
  return jsonResponse(rules.length ? { revision, rules, updatedAt: now } satisfies NetworkRoleRuleDraft : empty);
}
