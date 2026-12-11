import { exceedsRolePanelLimit, lacksRolePanelOptionPrerequisite, parseRolePanelSettings, planRolePanelSelection, rolePanelControlPrefix,
  rolePanelOptionPrerequisites, rolePanelSnowflake, type RolePanel } from '../../shared/role-panels';
import type { DiscordMember, Env } from '../types';
import { evaluateCommunityRoleChange } from './community-role-policy';
import { fetchDiscordGuildLiveContext, type FetchLike } from './discord-api';
import { isConfiguredValue, jsonResponse } from './http';

export const newPanelKey = () => crypto.randomUUID().replaceAll('-', '');

export type RolePanelRow = {
  id: string; channel_id: string; message_id: string | null; revision: string;
  settings_json: string; enabled: number; publishing_until: number;
};

export function panelFromRow(row: RolePanelRow): RolePanel | null {
  try {
    const settings = parseRolePanelSettings(JSON.parse(row.settings_json));
    if (settings && settings.channelId === row.channel_id) {
      return { ...settings, id: row.id, revision: row.revision, messageId: row.message_id, enabled: row.enabled === 1 };
    }
  } catch { /* Malformed persisted state cannot authorize changes. */ }
  return null;
}

export function readPanel(db: D1Database, guildId: string, id: string) {
  return db.prepare('SELECT id,channel_id,message_id,revision,settings_json,enabled,publishing_until FROM self_serve_role_panels WHERE guild_id=? AND id=?')
    .bind(guildId, id).first<RolePanelRow>();
}

export function panelDiscordFetch(env: Env, fetcher: FetchLike, path: string, init: RequestInit = {}) {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) return Promise.resolve(null);
  const headers = new Headers(init.headers);
  headers.set('Authorization', 'Bot ' + env.DISCORD_BOT_TOKEN);
  return fetcher('https://discord.com/api/v10' + path, { ...init, headers, redirect: 'manual', signal: AbortSignal.timeout(3000) })
    .catch(() => null);
}

type ComponentPayload = {
  id?: unknown; application_id?: unknown; token?: unknown; guild_id?: unknown;
  channel?: { id?: unknown }; channel_id?: unknown;
  message?: { id?: unknown; channel_id?: unknown; author?: { id?: unknown }; webhook_id?: unknown };
  member?: { user?: { id?: unknown; bot?: unknown } };
  data?: { custom_id?: unknown; component_type?: unknown; values?: unknown };
};

export function parsePanelClick(payload: ComponentPayload, applicationId: string | undefined) {
  const { id, application_id: appId, token, guild_id: guildId, message, member, data } = payload;
  const channelId = payload.channel?.id ?? payload.channel_id;
  const memberId = member?.user?.id;
  const customId = typeof data?.custom_id === 'string' ? /^(irp[23]?):([a-f0-9]{32}):([a-f0-9]{32}):([0-4s])$/.exec(data.custom_id) : null;
  if (!customId || !rolePanelSnowflake(appId) || appId !== applicationId || !rolePanelSnowflake(id) ||
    !rolePanelSnowflake(guildId) || !rolePanelSnowflake(channelId) || !rolePanelSnowflake(memberId) ||
    member?.user?.bot === true || !rolePanelSnowflake(message?.id) || message?.channel_id !== channelId ||
    message.author?.id !== appId || message.webhook_id != null ||
    typeof token !== 'string' || !/^[A-Za-z0-9_.-]{1,1024}$/.test(token) ||
    data?.component_type !== (customId[4] === 's' ? 3 : 2)) return null;
  return { id, appId, token, guildId, channelId, memberId, messageId: message.id, prefix: customId[1], panelId: customId[2],
    revision: customId[3], choice: customId[4], values: data?.values };
}
type PanelClick = NonNullable<ReturnType<typeof parsePanelClick>>;

type Grant = { role_id: string; grant_reason: string };
export function auditConfirmsGrant(entries: unknown, grant: Grant, memberId: string, botId: string, joinedAt: number) {
  if (!Array.isArray(entries) || !Number.isFinite(joinedAt)) return false;
  for (const entry of entries) {
    if (entry?.target_id !== memberId) continue;
    if (entry.action_type !== 25 || !Array.isArray(entry.changes) || entry.changes.length === 0) return false;
    for (const change of entry.changes) {
      if (!['$add', '$remove'].includes(change?.key) || !Array.isArray(change.new_value)) return false;
      if (change.new_value.some((value: { id?: unknown } | null) => value?.id === grant.role_id)) {
        return rolePanelSnowflake(entry.id) && Number((BigInt(entry.id) >> 22n) + 1_420_070_400_000n) >= joinedAt &&
          change.key === '$add' && entry.user_id === botId && entry.reason === grant.grant_reason;
      }
    }
  }
  return false;
}

async function applyClick(env: Env, fetcher: FetchLike, click: PanelClick) {
  const { guildId, panelId, memberId, id } = click;
  const matches = (row: RolePanelRow | null) => row?.enabled === 1 && row.revision === click.revision &&
    row.channel_id === click.channelId && row.message_id === click.messageId;
  const row = await readPanel(env.DB, guildId, panelId);
  const panel = row ? panelFromRow(row) : null;
  if (!matches(row) || !panel || click.prefix !== rolePanelControlPrefix(panel)) return 'This role panel is no longer active. Use the current panel.';
  const now = Date.now();
  // Bounded opportunistic retention. No timer, cron, or Durable Object.
  if ((BigInt(id) >> 22n) % 32n === 0n) await env.DB.batch([
    env.DB.prepare(`DELETE FROM self_serve_role_claims WHERE rowid IN
      (SELECT rowid FROM self_serve_role_claims WHERE busy_until < ? ORDER BY busy_until LIMIT 128)`).bind(now - 600_000),
    env.DB.prepare(`DELETE FROM self_serve_role_grants WHERE rowid IN
      (SELECT rowid FROM self_serve_role_grants WHERE granted_at < ? ORDER BY granted_at LIMIT 128)`).bind(now - 45 * 86_400_000),
  ]);
  const claim = await env.DB.prepare(`INSERT INTO self_serve_role_claims(guild_id,panel_id,member_id,interaction_id,busy_until)
    VALUES (?,?,?,?,?) ON CONFLICT(guild_id,panel_id,member_id) DO UPDATE SET
    interaction_id=excluded.interaction_id,busy_until=excluded.busy_until
    WHERE self_serve_role_claims.busy_until <= ? AND
      (length(self_serve_role_claims.interaction_id),self_serve_role_claims.interaction_id) <
      (length(excluded.interaction_id),excluded.interaction_id)`)
    .bind(guildId, panelId, memberId, id, now + 90_000, now).run();
  if (!claim.meta.changes) return 'Another selection is already being processed. Try again.';
  const memberPath = `/guilds/${guildId}/members/${memberId}`;
  try {
    const [context, memberResponse] = await Promise.all([
      fetchDiscordGuildLiveContext(env, guildId, null, null, fetcher),
      panelDiscordFetch(env, fetcher, memberPath),
    ]);
    const member = memberResponse?.ok ? await memberResponse.json() as DiscordMember : null;
    const current = member?.roles;
    const guild = context.guild;
    if (guild?.id !== guildId || !context.channels?.some(c => c.id === click.channelId && [0, 5].includes(c.type)) ||
      context.botMember?.user?.id !== click.appId || member?.user?.id !== memberId || member?.user?.bot ||
      member.pending === true || !Array.isArray(current)) return 'Could not verify your server membership or the panel channel. No roles changed.';
    if (panel.prerequisiteRoleId && !current.includes(panel.prerequisiteRoleId)) return 'You do not have the required role.';
    const plan = planRolePanelSelection(panel, click.choice, click.values, current);
    if (!plan) return 'That selection is not valid for this panel.';
    const prerequisites = rolePanelOptionPrerequisites(panel);
    if (prerequisites.length && plan.add.length) {
      const livePrerequisites = prerequisites.filter(id => current.includes(id) && guild.roles.some(role => role.id === id));
      if (lacksRolePanelOptionPrerequisite(panel, plan.add, livePrerequisites)) {
        return 'You do not have the required role for one of your choices. No roles changed.';
      }
    }
    if (!plan.add.length && !plan.remove.length) return 'Your selected roles are already up to date.';
    const configured = new Set(panel.options.map(option => option.roleId));
    const protectedIds = new Set([...prerequisites, ...(panel.prerequisiteRoleId ? [panel.prerequisiteRoleId] : [])]);
    const grants = plan.remove.length ? (await env.DB.prepare(`SELECT role_id,grant_reason FROM self_serve_role_grants
      WHERE guild_id=? AND panel_id=? AND member_id=? AND role_id IN (${plan.remove.map(() => '?').join(',')})`)
      .bind(guildId, panelId, memberId, ...plan.remove).all<Grant>()).results : [];
    let confirmed: string[] = [];
    if (grants.length) {
      const audit = await panelDiscordFetch(env, fetcher, `/guilds/${guildId}/audit-logs?action_type=25&limit=100`);
      const entries = audit?.ok ? (await audit.json() as { audit_log_entries?: unknown }).audit_log_entries : null;
      confirmed = grants.filter(grant => auditConfirmsGrant(entries, grant, memberId, click.appId, Date.parse(member.joined_at ?? '')))
        .map(grant => grant.role_id);
    }
    const owned = new Set(confirmed);
    if (exceedsRolePanelLimit(panel, current, plan.add, confirmed)) {
      return 'Your selection would exceed this panel’s role limit. No roles changed.';
    }
    const preserved = plan.remove.length - confirmed.length;
    if (preserved && panel.mode === 'one' && plan.add.length) {
      return 'Your existing role was not verified as granted by this panel. Ask a server moderator to switch it.';
    }
    const isAllowed = (roleId: string, operation: 'add' | 'remove') =>
      evaluateCommunityRoleChange({ guild, channels: context.channels, bot: context.botMember, member,
        roleId, configuredRoleIds: configured, protectedRoleIds: protectedIds, ownedRoleIds: owned, operation }).ok;
    if (plan.add.some(role => !isAllowed(role, 'add')) || confirmed.some(role => !isAllowed(role, 'remove'))) {
      return 'A selected role cannot be managed safely. No roles changed.';
    }
    let added = 0, removed = 0;
    const operations = [...confirmed.map(role => ({ role, add: false })), ...plan.add.map(role => ({ role, add: true }))];
    for (const { role, add } of operations) {
      if (Date.now() - now > 22_000) return `The request took too long. Added ${added}, removed ${removed}; no further roles changed.`;
      if (!matches(await readPanel(env.DB, guildId, panelId))) return `The panel changed. Added ${added}, removed ${removed}; no further roles changed.`;
      const reason = 'Intendant role panel ' + panelId + ' / ' + id;
      const response = await panelDiscordFetch(env, fetcher, memberPath + '/roles/' + role,
        { method: add ? 'PUT' : 'DELETE', headers: { 'X-Audit-Log-Reason': encodeURIComponent(reason) } });
      if (!response?.ok) return `Discord could not confirm every change. Confirmed: ${added} added, ${removed} removed. Check your roles before retrying.`;
      if (add) {
        added++;
        await env.DB.prepare(`INSERT INTO self_serve_role_grants(guild_id,panel_id,member_id,role_id,grant_reason,granted_at) VALUES (?,?,?,?,?,?)
          ON CONFLICT(guild_id,panel_id,member_id,role_id) DO UPDATE SET grant_reason=excluded.grant_reason,granted_at=excluded.granted_at`)
          .bind(guildId, panelId, memberId, role, reason, Date.now()).run();
      } else {
        removed++;
        await env.DB.prepare('DELETE FROM self_serve_role_grants WHERE guild_id=? AND panel_id=? AND member_id=? AND role_id=?')
          .bind(guildId, panelId, memberId, role).run();
      }
    }
    return `Roles updated: ${added} added, ${removed} removed.` + (preserved ? ' Roles not verified as granted by this panel were kept.' : '');
  } finally {
    await env.DB.prepare(`UPDATE self_serve_role_claims SET busy_until=?
      WHERE guild_id=? AND panel_id=? AND member_id=? AND interaction_id=?`).bind(Date.now(), guildId, panelId, memberId, id).run();
  }
}

export function handleRolePanelComponent(payload: ComponentPayload, env: Env, fetcher: FetchLike, context?: Pick<ExecutionContext, 'waitUntil'>) {
  const click = parsePanelClick(payload, env.DISCORD_CLIENT_ID);
  if (!click || !context) return jsonResponse({ type: 4, data: { content: 'This role panel is unavailable.', flags: 64 } });
  context.waitUntil((async () => {
    const content = await applyClick(env, fetcher, click).catch(() => 'Could not confirm the result. Check your roles before retrying.');
    // Never log this URL: the continuation token is secret.
    await fetcher(`https://discord.com/api/v10/webhooks/${click.appId}/${click.token}/messages/@original`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
      redirect: 'manual', signal: AbortSignal.timeout(3000),
    }).catch(() => null);
  })());
  return jsonResponse({ type: 5, data: { flags: 64 } });
}
