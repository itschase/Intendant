import type {
  AuditOutcome,
  AuditRecord,
  DiagnosticOverallStatus,
} from '../../shared/types';

export interface StoredGuildRow {
  id: string;
  name: string;
  icon_hash: string | null;
  banner_hash: string | null;
  splash_hash: string | null;
  installed_at: string | null;
  last_diagnostic_at: string | null;
  last_successful_diagnostic_at: string | null;
  last_diagnostic_status: DiagnosticOverallStatus;
  last_diagnostic_summary: string | null;
  bot_has_administrator: number;
  diagnostics_enabled: number | null;
}

export async function getGuildSummariesForAuthorizedIds(
  db: D1Database,
  guildIds: string[],
): Promise<Map<string, StoredGuildRow>> {
  const map = new Map<string, StoredGuildRow>();
  if (guildIds.length === 0) return map;

  const placeholders = guildIds.map(() => '?').join(', ');
  const stmt = db
    .prepare(
      `SELECT g.id, g.name, g.icon_hash, g.banner_hash, g.splash_hash,
              g.installed_at, g.last_diagnostic_at,
              g.last_successful_diagnostic_at, g.last_diagnostic_status,
              g.last_diagnostic_summary, g.bot_has_administrator,
              s.diagnostics_enabled
       FROM guilds g
       LEFT JOIN guild_settings s ON s.guild_id = g.id
       WHERE g.id IN (${placeholders})`,
    )
    .bind(...guildIds);

  const result = await stmt.all<StoredGuildRow>();
  for (const row of result.results) {
    map.set(row.id, row);
  }
  return map;
}

export async function getAuthorizedGuildRecord(
  db: D1Database,
  guildId: string,
): Promise<StoredGuildRow | null> {
  const row = await db
    .prepare(
      `SELECT g.id, g.name, g.icon_hash, g.banner_hash, g.splash_hash,
              g.installed_at, g.last_diagnostic_at,
              g.last_successful_diagnostic_at, g.last_diagnostic_status,
              g.last_diagnostic_summary, g.bot_has_administrator,
              s.diagnostics_enabled
       FROM guilds g
       LEFT JOIN guild_settings s ON s.guild_id = g.id
       WHERE g.id = ?`,
    )
    .bind(guildId)
    .first<StoredGuildRow>();
  return row ?? null;
}

export async function upsertGuildDiagnostic(
  db: D1Database,
  params: {
    guildId: string;
    name: string;
    iconHash: string | null;
    bannerHash?: string | null;
    splashHash?: string | null;
    installed: boolean;
    isSuccessfulCheck: boolean;
    diagnosticStatus: DiagnosticOverallStatus;
    summary: string;
    hasAdministrator: boolean;
    checkedAt: string;
  },
): Promise<void> {
  const installedAt = params.installed ? params.checkedAt : null;
  const lastSuccessfulAt = params.isSuccessfulCheck ? params.checkedAt : null;
  await db
    .prepare(
      `INSERT INTO guilds (
         id, name, icon_hash, banner_hash, splash_hash,
         installed_at, last_diagnostic_at, last_successful_diagnostic_at,
         last_diagnostic_status, last_diagnostic_summary, bot_has_administrator,
         created_at, updated_at
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         icon_hash = excluded.icon_hash,
         banner_hash = COALESCE(excluded.banner_hash, guilds.banner_hash),
         splash_hash = COALESCE(excluded.splash_hash, guilds.splash_hash),
         installed_at = COALESCE(guilds.installed_at, excluded.installed_at),
         last_diagnostic_at = excluded.last_diagnostic_at,
         last_successful_diagnostic_at = COALESCE(excluded.last_successful_diagnostic_at, guilds.last_successful_diagnostic_at),
         last_diagnostic_status = excluded.last_diagnostic_status,
         last_diagnostic_summary = excluded.last_diagnostic_summary,
         bot_has_administrator = excluded.bot_has_administrator,
         updated_at = excluded.updated_at`,
    )
    .bind(
      params.guildId,
      params.name,
      params.iconHash,
      params.bannerHash ?? null,
      params.splashHash ?? null,
      installedAt,
      params.checkedAt,
      lastSuccessfulAt,
      params.diagnosticStatus,
      params.summary,
      params.hasAdministrator ? 1 : 0,
      params.checkedAt,
      params.checkedAt,
    )
    .run();

  await db
    .prepare(
      `INSERT INTO guild_settings (guild_id, diagnostics_enabled, updated_by_user_id, updated_at)
       VALUES (?, 1, NULL, ?)
       ON CONFLICT(guild_id) DO NOTHING`,
    )
    .bind(params.guildId, params.checkedAt)
    .run();
}

export async function isGuildDiagnosticsEnabled(
  db: D1Database,
  guildId: string,
): Promise<boolean> {
  const row = await db
    .prepare('SELECT diagnostics_enabled FROM guild_settings WHERE guild_id = ?')
    .bind(guildId)
    .first<{ diagnostics_enabled: number }>();
  return row ? row.diagnostics_enabled === 1 : true;
}

export async function setGuildDiagnosticsEnabled(
  db: D1Database,
  params: {
    guildId: string;
    guildName: string;
    iconHash: string | null;
    enabled: boolean;
    actorUserId: string;
    nowIso: string;
  },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO guilds (id, name, icon_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         icon_hash = excluded.icon_hash,
         updated_at = excluded.updated_at`,
    )
    .bind(params.guildId, params.guildName, params.iconHash, params.nowIso, params.nowIso)
    .run();

  await db
    .prepare(
      `INSERT INTO guild_settings (guild_id, diagnostics_enabled, updated_by_user_id, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(guild_id) DO UPDATE SET
         diagnostics_enabled = excluded.diagnostics_enabled,
         updated_by_user_id = excluded.updated_by_user_id,
         updated_at = excluded.updated_at`,
    )
    .bind(
      params.guildId,
      params.enabled ? 1 : 0,
      params.actorUserId,
      params.nowIso,
    )
    .run();
}

interface RawAuditRow {
  id: string;
  guild_id: string;
  interaction_id: string | null;
  source: 'interaction' | 'dashboard';
  action: string;
  actor_user_id: string;
  actor_label: string;
  outcome: AuditOutcome;
  summary: string;
  detail_json: string | null;
  created_at: string;
}

function mapAuditRow(r: RawAuditRow): AuditRecord {
  return {
    id: r.id,
    guildId: r.guild_id,
    interactionId: r.interaction_id,
    source: r.source,
    action: r.action,
    actorUserId: r.actor_user_id,
    actorLabel: r.actor_label,
    outcome: r.outcome,
    summary: r.summary,
    detail: r.detail_json ? (JSON.parse(r.detail_json) as Record<string, unknown>) : null,
    createdAt: r.created_at,
  };
}

export async function listGuildAuditEvents(
  db: D1Database,
  guildId: string,
  limit = 50,
): Promise<AuditRecord[]> {
  const rows = await db
    .prepare(
      `SELECT id, guild_id, interaction_id, source, action, actor_user_id,
              actor_label, outcome, summary, detail_json, created_at
       FROM guild_audit_events
       WHERE guild_id = ?
       ORDER BY created_at DESC
       LIMIT ?`,
    )
    .bind(guildId, limit)
    .all<RawAuditRow>();

  return rows.results.map(mapAuditRow);
}

export async function getAuditEventById(
  db: D1Database,
  guildId: string,
  auditId: string,
): Promise<AuditRecord | null> {
  const r = await db
    .prepare(
      `SELECT id, guild_id, interaction_id, source, action, actor_user_id,
              actor_label, outcome, summary, detail_json, created_at
       FROM guild_audit_events
       WHERE guild_id = ? AND id = ?`,
    )
    .bind(guildId, auditId)
    .first<RawAuditRow>();

  return r ? mapAuditRow(r) : null;
}

export async function getAuditEventByInteraction(
  db: D1Database,
  guildId: string,
  interactionId: string,
): Promise<AuditRecord | null> {
  const r = await db
    .prepare(
      `SELECT id, guild_id, interaction_id, source, action, actor_user_id,
              actor_label, outcome, summary, detail_json, created_at
       FROM guild_audit_events
       WHERE guild_id = ? AND interaction_id = ?`,
    )
    .bind(guildId, interactionId)
    .first<RawAuditRow>();

  return r ? mapAuditRow(r) : null;
}

export async function insertAuditEventIdempotent(
  db: D1Database,
  event: {
    id: string;
    guildId: string;
    interactionId: string | null;
    source: 'interaction' | 'dashboard';
    action: string;
    actorUserId: string;
    actorLabel: string;
    outcome: AuditOutcome;
    summary: string;
    detail?: Record<string, unknown> | null;
    createdAt: string;
  },
): Promise<{ inserted: boolean; record: AuditRecord }> {
  const detailJson = event.detail ? JSON.stringify(event.detail) : null;

  if (event.interactionId) {
    const result = await db
      .prepare(
        `INSERT OR IGNORE INTO guild_audit_events (
           id, guild_id, interaction_id, source, action, actor_user_id,
           actor_label, outcome, summary, detail_json, created_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        event.id,
        event.guildId,
        event.interactionId,
        event.source,
        event.action,
        event.actorUserId,
        event.actorLabel,
        event.outcome,
        event.summary,
        detailJson,
        event.createdAt,
      )
      .run();

    const changes = result.meta?.changes ?? 0;
    if (changes === 0) {
      const existing = await getAuditEventByInteraction(
        db,
        event.guildId,
        event.interactionId,
      );
      if (existing) {
        return { inserted: false, record: existing };
      }
      throw new Error('Interaction ID already recorded in another context');
    }
  } else {
    await db
      .prepare(
        `INSERT INTO guild_audit_events (
           id, guild_id, interaction_id, source, action, actor_user_id,
           actor_label, outcome, summary, detail_json, created_at
         )
         VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        event.id,
        event.guildId,
        event.source,
        event.action,
        event.actorUserId,
        event.actorLabel,
        event.outcome,
        event.summary,
        detailJson,
        event.createdAt,
      )
      .run();
  }

  return {
    inserted: true,
    record: {
      id: event.id,
      guildId: event.guildId,
      interactionId: event.interactionId,
      source: event.source,
      action: event.action,
      actorUserId: event.actorUserId,
      actorLabel: event.actorLabel,
      outcome: event.outcome,
      summary: event.summary,
      detail: event.detail ?? null,
      createdAt: event.createdAt,
    },
  };
}
