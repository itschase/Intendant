import { buildStarterTemplates } from '../../shared/embed-validation';
import type {
  EmbedMessageDraft,
  EmbedMessageMode,
  EmbedPublicationRecord,
  EmbedPublicationStatus,
  EmbedTemplateCategory,
  EmbedTemplateRecord,
  EmbedTemplateRevision,
  GuildMediaAsset,
  GuildMediaAssetKind,
  GuildWebhookRecord,
  PublishSenderMode,
  ScheduledPublicationRecord,
  SenderProfileRecord,
  TemplateSampleVariables,
} from '../../shared/types';
import { decryptString, encryptString } from './crypto';
import { base64ToUint8Array } from './media-safety';

interface RawTemplateRow {
  id: string;
  guild_id: string;
  name: string;
  description: string | null;
  category: EmbedTemplateCategory;
  message_mode: EmbedMessageMode;
  draft_payload_json: string;
  draft_sample_vars_json: string;
  published_revision_id: string | null;
  published_version: number;
  archived_at: string | null;
  created_by_user_id: string;
  updated_by_user_id: string;
  created_at: string;
  updated_at: string;
}

interface RawRevisionRow {
  id: string;
  guild_id: string;
  template_id: string;
  version: number;
  message_mode: EmbedMessageMode;
  payload_json: string;
  sample_vars_json: string;
  change_note: string | null;
  created_by_user_id: string;
  created_at: string;
}

interface RawMediaRow {
  id: string;
  guild_id: string;
  name: string;
  kind: GuildMediaAssetKind;
  source_type: 'external_url' | 'uploaded' | 'generated_card';
  external_url: string | null;
  content_type: string | null;
  byte_size: number | null;
  width: number | null;
  height: number | null;
  data_base64: string | null;
  public_token: string | null;
  card_config_json: string | null;
  created_by_user_id: string;
  created_at: string;
}

interface RawWebhookRow {
  id: string;
  guild_id: string;
  channel_id: string;
  channel_name: string;
  discord_webhook_id: string;
  name: string;
  avatar_url: string | null;
  managed_by_intendant: number;
  encrypted_token: string;
  status: 'active' | 'disabled' | 'revoked' | 'invalid';
  created_by_user_id: string;
  verified_at: string | null;
  rotated_at: string | null;
  created_at: string;
  updated_at: string;
}

interface RawSenderProfileRow {
  id: string;
  guild_id: string;
  name: string;
  avatar_url: string | null;
  default_webhook_id: string | null;
  updated_at: string;
}

interface RawPublicationRow {
  id: string;
  guild_id: string;
  template_id: string;
  revision_id: string;
  revision_version: number;
  message_mode: EmbedMessageMode;
  is_test: number;
  channel_id: string;
  channel_name: string;
  thread_id: string | null;
  thread_name: string | null;
  sender_mode: PublishSenderMode;
  webhook_id: string | null;
  sender_profile_id: string | null;
  sender_name_snapshot: string;
  sender_avatar_url: string | null;
  allowed_role_ids_json: string;
  idempotency_key: string | null;
  status: EmbedPublicationStatus;
  discord_message_id: string | null;
  discord_message_url: string | null;
  error_code: string | null;
  error_message: string | null;
  actionable_hint: string | null;
  rendered_summary: string;
  payload_snapshot_json: string;
  actor_user_id: string;
  actor_label: string;
  created_at: string;
  updated_at: string;
}

interface RawScheduledRow {
  id: string;
  guild_id: string;
  template_id: string;
  revision_id: string;
  channel_id: string;
  channel_name: string;
  thread_id: string | null;
  sender_mode: PublishSenderMode;
  webhook_id: string | null;
  sender_profile_id: string | null;
  allowed_role_ids_json: string;
  timezone: string;
  next_run_at: string;
  recurrence: 'once' | 'daily' | 'weekly';
  status: 'scheduled' | 'paused' | 'completed' | 'failed' | 'cancelled';
  last_run_at: string | null;
  last_publication_id: string | null;
  last_error: string | null;
  actor_user_id: string;
  created_at: string;
  updated_at: string;
}

export async function ensureGuildParentRow(
  db: D1Database,
  guildId: string,
  guildName: string,
  iconHash: string | null,
  nowIso: string,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO guilds (id, name, icon_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at`,
    )
    .bind(guildId, guildName, iconHash, nowIso, nowIso)
    .run();
}

export async function ensureStarterTemplatesForGuild(
  db: D1Database,
  params: {
    guildId: string;
    guildName: string;
    iconHash: string | null;
    actorUserId: string;
  },
): Promise<void> {
  const existing = await db
    .prepare("SELECT id FROM embed_templates WHERE guild_id = ? AND id NOT GLOB 'alert_tpl_*' LIMIT 1")
    .bind(params.guildId)
    .first<{ id: string }>();

  if (existing) return;

  const nowIso = new Date().toISOString();
  await ensureGuildParentRow(
    db,
    params.guildId,
    params.guildName,
    params.iconHash,
    nowIso,
  );

  const starters = buildStarterTemplates(params.guildId, params.guildName, nowIso);
  for (const starter of starters) {
    const templateId = `tpl_${params.guildId}_${starter.idSuffix}`;
    const revisionId = `rev_${params.guildId}_${starter.idSuffix}_v1`;
    const payloadJson = JSON.stringify(starter.payload);
    const varsJson = JSON.stringify(starter.sampleVars);

    await db
      .prepare(
        `INSERT OR IGNORE INTO embed_templates (
           id, guild_id, name, description, category, message_mode,
           draft_payload_json, draft_sample_vars_json,
           published_revision_id, published_version, archived_at,
           created_by_user_id, updated_by_user_id, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?, ?, ?)`,
      )
      .bind(
        templateId,
        params.guildId,
        starter.name,
        starter.description,
        starter.category,
        starter.messageMode,
        payloadJson,
        varsJson,
        revisionId,
        params.actorUserId,
        params.actorUserId,
        nowIso,
        nowIso,
      )
      .run();

    await db
      .prepare(
        `INSERT OR IGNORE INTO embed_template_revisions (
           id, guild_id, template_id, version, message_mode,
           payload_json, sample_vars_json, change_note, created_by_user_id, created_at
         ) VALUES (?, ?, ?, 1, ?, ?, ?, 'Starter template', ?, ?)`,
      )
      .bind(
        revisionId,
        params.guildId,
        templateId,
        starter.messageMode,
        payloadJson,
        varsJson,
        params.actorUserId,
        nowIso,
      )
      .run();
  }
}

function mapRevisionRow(row: RawRevisionRow): EmbedTemplateRevision {
  return {
    id: row.id,
    guildId: row.guild_id,
    templateId: row.template_id,
    version: row.version,
    messageMode: row.message_mode,
    payload: JSON.parse(row.payload_json) as EmbedMessageDraft,
    sampleVars: JSON.parse(row.sample_vars_json) as TemplateSampleVariables,
    changeNote: row.change_note,
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at,
  };
}

export async function listGuildTemplates(
  db: D1Database,
  guildId: string,
): Promise<EmbedTemplateRecord[]> {
  const [tplRows, revRows] = await Promise.all([
    db
      .prepare(
        `SELECT id, guild_id, name, description, category, message_mode,
                draft_payload_json, draft_sample_vars_json, published_revision_id,
                published_version, archived_at, created_by_user_id, updated_by_user_id,
                created_at, updated_at
         FROM embed_templates
         WHERE guild_id = ? AND id NOT GLOB 'alert_tpl_*'
         ORDER BY (archived_at IS NOT NULL) ASC, updated_at DESC`,
      )
      .bind(guildId)
      .all<RawTemplateRow>(),
    db
      .prepare(
        `SELECT id, guild_id, template_id, version, message_mode, payload_json,
                sample_vars_json, change_note, created_by_user_id, created_at
         FROM embed_template_revisions
         WHERE guild_id = ? AND template_id NOT GLOB 'alert_tpl_*'
         ORDER BY version DESC`,
      )
      .bind(guildId)
      .all<RawRevisionRow>(),
  ]);

  const revsByTpl = new Map<string, EmbedTemplateRevision[]>();
  for (const rev of revRows.results) {
    const mapped = mapRevisionRow(rev);
    const list = revsByTpl.get(rev.template_id) ?? [];
    list.push(mapped);
    revsByTpl.set(rev.template_id, list);
  }

  return tplRows.results.map((r) => ({
    id: r.id,
    guildId: r.guild_id,
    name: r.name,
    description: r.description,
    category: r.category,
    messageMode: r.message_mode,
    draftPayload: JSON.parse(r.draft_payload_json) as EmbedMessageDraft,
    draftSampleVars: JSON.parse(r.draft_sample_vars_json) as TemplateSampleVariables,
    publishedRevisionId: r.published_revision_id,
    publishedVersion: r.published_version,
    archivedAt: r.archived_at,
    createdByUserId: r.created_by_user_id,
    updatedByUserId: r.updated_by_user_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    revisions: revsByTpl.get(r.id) ?? [],
  }));
}

export async function getGuildTemplateAndRevision(
  db: D1Database,
  guildId: string,
  templateId: string,
  revisionId?: string | null,
  allowAlertSnapshot = false,
): Promise<{
  template: EmbedTemplateRecord;
  revision: EmbedTemplateRevision | null;
} | null> {
  if (!allowAlertSnapshot && templateId.startsWith('alert_tpl_')) return null;
  const tplRow = await db
    .prepare(
      `SELECT id, guild_id, name, description, category, message_mode,
              draft_payload_json, draft_sample_vars_json, published_revision_id,
              published_version, archived_at, created_by_user_id, updated_by_user_id,
              created_at, updated_at
       FROM embed_templates
       WHERE guild_id = ? AND id = ?`,
    )
    .bind(guildId, templateId)
    .first<RawTemplateRow>();

  if (!tplRow) return null;

  const revRows = await db
    .prepare(
      `SELECT id, guild_id, template_id, version, message_mode, payload_json,
              sample_vars_json, change_note, created_by_user_id, created_at
       FROM embed_template_revisions
       WHERE guild_id = ? AND template_id = ?
       ORDER BY version DESC`,
    )
    .bind(guildId, templateId)
    .all<RawRevisionRow>();

  const revisions = revRows.results.map(mapRevisionRow);
  const targetRevId = revisionId ?? tplRow.published_revision_id;
  const revision = targetRevId
    ? (revisions.find((r) => r.id === targetRevId) ?? null)
    : null;

  return {
    template: {
      id: tplRow.id,
      guildId: tplRow.guild_id,
      name: tplRow.name,
      description: tplRow.description,
      category: tplRow.category,
      messageMode: tplRow.message_mode,
      draftPayload: JSON.parse(tplRow.draft_payload_json) as EmbedMessageDraft,
      draftSampleVars: JSON.parse(tplRow.draft_sample_vars_json) as TemplateSampleVariables,
      publishedRevisionId: tplRow.published_revision_id,
      publishedVersion: tplRow.published_version,
      archivedAt: tplRow.archived_at,
      createdByUserId: tplRow.created_by_user_id,
      updatedByUserId: tplRow.updated_by_user_id,
      createdAt: tplRow.created_at,
      updatedAt: tplRow.updated_at,
      revisions,
    },
    revision,
  };
}

export function mapMediaRowToPublic(
  row: RawMediaRow,
  appOrigin: string,
): GuildMediaAsset {
  const cleanOrigin = appOrigin.replace(/\/$/, '');
  const previewUrl =
    row.source_type === 'external_url' && row.external_url
      ? row.external_url
      : `${cleanOrigin}/api/guilds/${encodeURIComponent(row.guild_id)}/media/${encodeURIComponent(row.id)}/content`;
  const discordFetchUrl =
    row.source_type === 'external_url' && row.external_url
      ? row.external_url
      : row.public_token
        ? `${cleanOrigin}/api/media/public/${encodeURIComponent(row.id)}/${encodeURIComponent(row.public_token)}`
        : previewUrl;

  return {
    id: row.id,
    guildId: row.guild_id,
    name: row.name,
    kind: row.kind,
    sourceType: row.source_type,
    previewUrl,
    discordFetchUrl,
    contentType: row.content_type,
    byteSize: row.byte_size,
    width: row.width,
    height: row.height,
    cardConfig: row.card_config_json ? (JSON.parse(row.card_config_json) as Record<string, unknown>) : null,
    createdAt: row.created_at,
  };
}

export async function listGuildMediaAssets(
  db: D1Database,
  guildId: string,
  appOrigin: string,
): Promise<GuildMediaAsset[]> {
  const rows = await db
    .prepare(
      `SELECT id, guild_id, name, kind, source_type, external_url, content_type,
              byte_size, width, height, NULL AS data_base64, public_token,
              card_config_json, created_by_user_id, created_at
       FROM guild_media_assets
       WHERE guild_id = ? AND id NOT GLOB 'creatormedia_*' AND id NOT GLOB 'creatoravatar_*'
       ORDER BY created_at DESC`,
    )
    .bind(guildId)
    .all<RawMediaRow>();

  return rows.results.map((r) => mapMediaRowToPublic(r, appOrigin));
}

export async function getGuildMediaBinaryRecords(
  db: D1Database,
  guildId: string,
  assetIds: string[],
): Promise<
  Array<{
    id: string;
    name: string;
    contentType: string;
    bytes: Uint8Array;
  }>
> {
  if (assetIds.length === 0) return [];
  const placeholders = assetIds.map(() => '?').join(', ');
  const rows = await db
    .prepare(
      `SELECT id, name, content_type, data_base64
       FROM guild_media_assets
       WHERE guild_id = ? AND id IN (${placeholders}) AND data_base64 IS NOT NULL`,
    )
    .bind(guildId, ...assetIds)
    .all<{ id: string; name: string; content_type: string | null; data_base64: string | null }>();

  const out: Array<{ id: string; name: string; contentType: string; bytes: Uint8Array }> = [];
  for (const r of rows.results) {
    if (!r.data_base64) continue;
    out.push({
      id: r.id,
      name: r.name,
      contentType: r.content_type ?? 'image/png',
      bytes: base64ToUint8Array(r.data_base64),
    });
  }
  return out;
}

export function mapWebhookRowRedacted(row: RawWebhookRow): GuildWebhookRecord {
  return {
    id: row.id,
    guildId: row.guild_id,
    channelId: row.channel_id,
    channelName: row.channel_name,
    discordWebhookId: row.discord_webhook_id,
    name: row.name,
    avatarUrl: row.avatar_url,
    managedByIntendant: row.managed_by_intendant === 1,
    status: row.status,
    verifiedAt: row.verified_at,
    rotatedAt: row.rotated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listGuildWebhooks(
  db: D1Database,
  guildId: string,
): Promise<GuildWebhookRecord[]> {
  const rows = await db
    .prepare(
      `SELECT id, guild_id, channel_id, channel_name, discord_webhook_id, name,
              avatar_url, managed_by_intendant, '' AS encrypted_token, status,
              created_by_user_id, verified_at, rotated_at, created_at, updated_at
       FROM guild_webhooks
       WHERE guild_id = ?
       ORDER BY updated_at DESC`,
    )
    .bind(guildId)
    .all<RawWebhookRow>();

  return rows.results.map(mapWebhookRowRedacted);
}

export async function getGuildWebhookWithToken(
  db: D1Database,
  guildId: string,
  webhookId: string,
  encryptionKey: string | undefined,
): Promise<
  | { record: GuildWebhookRecord; decryptedToken: string }
  | null
> {
  if (!encryptionKey) return null;
  const row = await db
    .prepare(
      `SELECT id, guild_id, channel_id, channel_name, discord_webhook_id, name,
              avatar_url, managed_by_intendant, encrypted_token, status,
              created_by_user_id, verified_at, rotated_at, created_at, updated_at
       FROM guild_webhooks
       WHERE guild_id = ? AND id = ?`,
    )
    .bind(guildId, webhookId)
    .first<RawWebhookRow>();

  if (!row || !row.encrypted_token) return null;
  const decryptedToken = await decryptString(row.encrypted_token, encryptionKey);
  return {
    record: mapWebhookRowRedacted(row),
    decryptedToken,
  };
}

export async function encryptWebhookToken(
  token: string,
  encryptionKey: string | undefined,
): Promise<string> {
  if (!encryptionKey) {
    throw new Error('TOKEN_ENCRYPTION_KEY must be configured before storing webhook credentials.');
  }
  return encryptString(token, encryptionKey);
}

export async function listSenderProfiles(
  db: D1Database,
  guildId: string,
): Promise<SenderProfileRecord[]> {
  const rows = await db
    .prepare(
      `SELECT id, guild_id, name, avatar_url, default_webhook_id, updated_at
       FROM sender_profiles
       WHERE guild_id = ?
       ORDER BY updated_at DESC`,
    )
    .bind(guildId)
    .all<RawSenderProfileRow>();

  return rows.results.map((r) => ({
    id: r.id,
    guildId: r.guild_id,
    name: r.name,
    avatarUrl: r.avatar_url,
    defaultWebhookId: r.default_webhook_id,
    updatedAt: r.updated_at,
  }));
}

export function mapPublicationRow(row: RawPublicationRow): EmbedPublicationRecord {
  return {
    id: row.id,
    guildId: row.guild_id,
    templateId: row.template_id,
    revisionId: row.revision_id,
    revisionVersion: row.revision_version,
    messageMode: row.message_mode,
    isTest: row.is_test === 1,
    channelId: row.channel_id,
    channelName: row.channel_name,
    threadId: row.thread_id,
    threadName: row.thread_name,
    senderMode: row.sender_mode,
    webhookId: row.webhook_id,
    senderProfileId: row.sender_profile_id,
    senderNameSnapshot: row.sender_name_snapshot,
    senderAvatarUrl: row.sender_avatar_url,
    allowedRoleIds: JSON.parse(row.allowed_role_ids_json) as string[],
    status: row.status,
    discordMessageId: row.discord_message_id,
    discordMessageUrl: row.discord_message_url,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    actionableHint: row.actionable_hint,
    renderedSummary: row.rendered_summary,
    actorUserId: row.actor_user_id,
    actorLabel: row.actor_label,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listGuildPublications(
  db: D1Database,
  guildId: string,
  limit = 40,
): Promise<EmbedPublicationRecord[]> {
  const rows = await db
    .prepare(
      `SELECT id, guild_id, template_id, revision_id, revision_version, message_mode,
              is_test, channel_id, channel_name, thread_id, thread_name,
              sender_mode, webhook_id, sender_profile_id, sender_name_snapshot,
              sender_avatar_url, allowed_role_ids_json, idempotency_key,
              status, discord_message_id, discord_message_url, error_code,
              error_message, actionable_hint, rendered_summary,
              payload_snapshot_json, actor_user_id, actor_label, created_at, updated_at
       FROM embed_publications
       WHERE guild_id = ? AND template_id NOT GLOB 'alert_tpl_*' AND actor_user_id <> 'system_social'
       ORDER BY created_at DESC
       LIMIT ?`,
    )
    .bind(guildId, limit)
    .all<RawPublicationRow>();

  return rows.results.map(mapPublicationRow);
}

export async function listGuildScheduledPublications(
  db: D1Database,
  guildId: string,
): Promise<ScheduledPublicationRecord[]> {
  const rows = await db
    .prepare(
      `SELECT id, guild_id, template_id, revision_id, channel_id, channel_name,
              thread_id, sender_mode, webhook_id, sender_profile_id,
              allowed_role_ids_json, timezone, next_run_at, recurrence,
              status, last_run_at, last_publication_id, last_error,
              actor_user_id, created_at, updated_at
       FROM scheduled_publications
       WHERE guild_id = ?
       ORDER BY next_run_at ASC`,
    )
    .bind(guildId)
    .all<RawScheduledRow>();

  return rows.results.map((r) => ({
    id: r.id,
    guildId: r.guild_id,
    templateId: r.template_id,
    revisionId: r.revision_id,
    channelId: r.channel_id,
    channelName: r.channel_name,
    threadId: r.thread_id,
    senderMode: r.sender_mode,
    webhookId: r.webhook_id,
    senderProfileId: r.sender_profile_id,
    allowedRoleIds: JSON.parse(r.allowed_role_ids_json) as string[],
    timezone: r.timezone,
    nextRunAt: r.next_run_at,
    recurrence: r.recurrence,
    status: r.status,
    lastRunAt: r.last_run_at,
    lastPublicationId: r.last_publication_id,
    lastError: r.last_error,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}
