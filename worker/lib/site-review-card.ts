import {
  buildDefaultReviewCardTemplate,
  buildReviewCustomId,
  type SiteAccessApplicationRecord,
  type SiteNotificationConfig,
  type SiteReviewCardTemplate,
} from '../../shared/site-access';
import { DISCORD_IS_COMPONENTS_V2_FLAG } from '../../shared/embed-validation';
import type { FetchLike } from './discord-api';
import { isConfiguredValue } from './http';
import {
  applicationRecordFromRow,
  deliveryRecordFromRow,
  type SiteAccessApplicationRow,
  type SiteAccessEventRow,
  type SiteAccessNotificationDeliveryRow,
} from './site-access';
import type { Env } from '../types';

export interface SiteNotificationConfigRow {
  id: string;
  guild_id: string | null;
  guild_name: string | null;
  channel_id: string | null;
  channel_name: string | null;
  privacy_verified: number;
  privacy_acknowledged: number;
  privacy_note: string | null;
  template_json: string;
  updated_by_user_id: string | null;
  updated_at: string;
}

export function escapeDiscordMarkdown(raw: string): string {
  return raw
    .replaceAll('@everyone', '@\u200beveryone')
    .replaceAll('@here', '@\u200bhere')
    .replace(/<@([!&]?\d+)>/g, '<@\u200b$1>')
    .replace(/([*_~`|>\\])/g, '\\$1');
}

export function parseReviewCardTemplate(raw: string | null | undefined): SiteReviewCardTemplate {
  const fallback = buildDefaultReviewCardTemplate();
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<SiteReviewCardTemplate>;
    if (!parsed || typeof parsed !== 'object') return fallback;
    const order = Array.isArray(parsed.sectionOrder)
      ? parsed.sectionOrder.filter(
          (s): s is SiteReviewCardTemplate['sectionOrder'][number] =>
            s === 'identity' || s === 'answers' || s === 'guilds' || s === 'status',
        )
      : fallback.sectionOrder;
    const dedupedOrder = Array.from(new Set([...order, ...fallback.sectionOrder]));
    return {
      title:
        typeof parsed.title === 'string' && parsed.title.trim()
          ? parsed.title.trim().slice(0, 80)
          : fallback.title,
      helperCopy:
        typeof parsed.helperCopy === 'string' && parsed.helperCopy.trim()
          ? parsed.helperCopy.trim().slice(0, 220)
          : fallback.helperCopy,
      accentColorHex:
        typeof parsed.accentColorHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.accentColorHex.trim())
          ? parsed.accentColorHex.trim().toLowerCase()
          : fallback.accentColorHex,
      showAvatar: typeof parsed.showAvatar === 'boolean' ? parsed.showAvatar : fallback.showAvatar,
      showGuildSummary:
        typeof parsed.showGuildSummary === 'boolean' ? parsed.showGuildSummary : fallback.showGuildSummary,
      showSelectedGuild:
        typeof parsed.showSelectedGuild === 'boolean' ? parsed.showSelectedGuild : fallback.showSelectedGuild,
      sectionOrder: dedupedOrder,
    };
  } catch {
    return fallback;
  }
}

export async function readNotificationConfig(db: D1Database): Promise<SiteNotificationConfig> {
  const row = await db
    .prepare(
      `SELECT id, guild_id, guild_name, channel_id, channel_name,
              privacy_verified, privacy_acknowledged, privacy_note, template_json, updated_at
       FROM site_access_notification_config WHERE id = 'default'`,
    )
    .first<SiteNotificationConfigRow>();

  if (!row) {
    return {
      guildId: null,
      guildName: null,
      channelId: null,
      channelName: null,
      privacyVerified: false,
      privacyAcknowledged: false,
      privacyNote: null,
      template: buildDefaultReviewCardTemplate(),
      updatedAt: null,
    };
  }

  return {
    guildId: row.guild_id,
    guildName: row.guild_name,
    channelId: row.channel_id,
    channelName: row.channel_name,
    privacyVerified: row.privacy_verified === 1,
    privacyAcknowledged: row.privacy_acknowledged === 1,
    privacyNote: row.privacy_note,
    template: parseReviewCardTemplate(row.template_json),
    updatedAt: row.updated_at,
  };
}

function parseHexToInt(hex: string): number {
  const clean = hex.replace('#', '');
  const n = Number.parseInt(clean, 16);
  return Number.isFinite(n) ? n : 0x52525b;
}

function statusAccentInt(status: SiteAccessApplicationRecord['status'], templateHex: string): number {
  if (status === 'approved') return 0x10b981;
  if (status === 'revoked') return 0xf43f5e;
  if (status === 'denied') return 0x71717a;
  return parseHexToInt(templateHex);
}

function formatDiscordTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Unknown time';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return escapeDiscordMarkdown(iso);
  const unix = Math.floor(ms / 1000);
  return `<t:${unix}:f> (<t:${unix}:R>)`;
}

export function buildReviewCardV2Payload(params: {
  application: SiteAccessApplicationRecord;
  template: SiteReviewCardTemplate;
  appOrigin: string;
  syntheticTest?: boolean;
}): Record<string, unknown> {
  const { application, template, appOrigin, syntheticTest = false } = params;
  const safeOrigin = appOrigin.replace(/\/+$/, '');
  const applicationUrl = `${safeOrigin}/admin/access/applications?app=${encodeURIComponent(application.id)}`;
  const avatarUrl =
    template.showAvatar && application.avatarHash
      ? `https://cdn.discordapp.com/avatars/${application.userId}/${application.avatarHash}.png?size=128`
      : null;

  const statusLabel =
    application.status === 'pending'
      ? 'Pending review'
      : application.status === 'approved'
        ? 'Approved'
        : application.status === 'denied'
          ? 'Denied'
          : 'Revoked';

  const containerBlocks: Array<Record<string, unknown>> = [];
  const headerTitle = syntheticTest
    ? `**[SYNTHETIC TEST] ${escapeDiscordMarkdown(template.title)}**`
    : `**${escapeDiscordMarkdown(template.title)}**`;
  const helper = syntheticTest
    ? `${escapeDiscordMarkdown(template.helperCopy)}\n*Synthetic preview card. Interactive actions are disabled and cannot grant access.*`
    : escapeDiscordMarkdown(template.helperCopy);

  containerBlocks.push({
    type: 10,
    content: `${headerTitle}\n${helper}`,
  });

  for (const sectionName of template.sectionOrder) {
    if (sectionName === 'identity') {
      const displayName = escapeDiscordMarkdown(application.globalName || application.username);
      const handle = escapeDiscordMarkdown(application.username);
      const identityText =
        `**Applicant:** ${displayName} (@${handle})\n` +
        `**Discord ID:** \`${application.userId}\`\n` +
        `**Submitted:** ${formatDiscordTimestamp(application.submittedAt)}`;
      if (avatarUrl) {
        containerBlocks.push({
          type: 9,
          components: [{ type: 10, content: identityText }],
          accessory: {
            type: 11,
            media: { url: avatarUrl },
            description: `${application.username} avatar`,
          },
        });
      } else {
        containerBlocks.push({ type: 10, content: identityText });
      }
    } else if (sectionName === 'answers') {
      const lines = [
        `**Intended use:** ${escapeDiscordMarkdown(application.purpose.slice(0, 600))}`,
      ];
      if (template.showSelectedGuild && application.selectedGuildName) {
        lines.push(
          `**Selected server context:** ${escapeDiscordMarkdown(application.selectedGuildName)} (\`${application.selectedGuildId ?? ''}\`)`,
        );
      }
      if (application.notes) {
        lines.push(`**Notes:** ${escapeDiscordMarkdown(application.notes.slice(0, 400))}`);
      }
      containerBlocks.push({ type: 10, content: lines.join('\n') });
    } else if (sectionName === 'guilds' && template.showGuildSummary) {
      const owners = application.guildSnapshot.filter((g) => g.authority === 'owner').length;
      const admins = application.guildSnapshot.filter((g) => g.authority === 'administrator').length;
      const managers = application.guildSnapshot.filter((g) => g.authority === 'manage_guild').length;
      const members = application.guildSnapshot.filter((g) => g.authority === 'member').length;
      const partialNote = application.guildSnapshotPartial ? ' (snapshot capped)' : '';
      containerBlocks.push({
        type: 10,
        content:
          `**Authorized server snapshot:** ${application.guildSnapshot.length} server(s)${partialNote} ` +
          `(${owners} Owner, ${admins} Admin, ${managers} Manage Server, ${members} Member)`,
      });
    } else if (sectionName === 'status') {
      const statusLines = [
        `**Status:** ${statusLabel} · Revision ${application.revision}`,
      ];
      if (application.decidedAt) {
        statusLines.push(
          `**Decision recorded:** ${formatDiscordTimestamp(application.decidedAt)} via ${application.decidedSource ?? 'web'}`,
        );
      }
      if (application.publicReason) {
        statusLines.push(`**Applicant reason:** ${escapeDiscordMarkdown(application.publicReason.slice(0, 300))}`);
      }
      containerBlocks.push({ type: 10, content: statusLines.join('\n') });
    }
  }

  containerBlocks.push({ type: 14, divider: true, spacing: 1 });

  const buttons: Array<Record<string, unknown>> = [];
  if (application.status === 'pending') {
    buttons.push(
      {
        type: 2,
        style: 3,
        label: 'Approve',
        custom_id: buildReviewCustomId('approve', application.id, application.revision),
        disabled: syntheticTest,
      },
      {
        type: 2,
        style: 4,
        label: 'Deny',
        custom_id: buildReviewCustomId('deny', application.id, application.revision),
        disabled: syntheticTest,
      },
      {
        type: 2,
        style: 2,
        label: 'Deny with note',
        custom_id: buildReviewCustomId('deny_note', application.id, application.revision),
        disabled: syntheticTest,
      },
    );
  } else if (application.status === 'approved') {
    buttons.push({
      type: 2,
      style: 4,
      label: 'Revoke access',
      custom_id: buildReviewCustomId('revoke', application.id, application.revision),
      disabled: syntheticTest,
    });
  }

  buttons.push({
    type: 2,
    style: 5,
    label: 'Open application',
    url: applicationUrl,
  });

  containerBlocks.push({
    type: 1,
    components: buttons,
  });

  return {
    flags: DISCORD_IS_COMPONENTS_V2_FLAG,
    allowed_mentions: { parse: [] },
    components: [
      {
        type: 17,
        accent_color: statusAccentInt(application.status, template.accentColorHex),
        spoiler: false,
        components: containerBlocks,
      },
    ],
  };
}

export async function loadApplicationFull(
  db: D1Database,
  applicationId: string,
): Promise<SiteAccessApplicationRecord | null> {
  const row = await db
    .prepare('SELECT * FROM site_access_applications WHERE id = ?')
    .bind(applicationId)
    .first<SiteAccessApplicationRow>();
  if (!row) return null;

  const [deliveryRow, eventsResult] = await Promise.all([
    db
      .prepare(
        `SELECT * FROM site_access_notification_deliveries
         WHERE application_id = ? AND is_synthetic_test = 0
         LIMIT 1`,
      )
      .bind(applicationId)
      .first<SiteAccessNotificationDeliveryRow>(),
    db
      .prepare(
        `SELECT * FROM site_access_events
         WHERE application_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT 50`,
      )
      .bind(applicationId)
      .all<SiteAccessEventRow>(),
  ]);

  return applicationRecordFromRow(row, deliveryRow ?? null, eventsResult.results);
}

export async function dispatchOrUpdateApplicationReviewCard(params: {
  env: Env;
  applicationId: string;
  appOrigin: string;
  fetcher: FetchLike;
  allowRetryAmbiguous?: boolean;
}): Promise<{
  ok: boolean;
  status: SiteAccessNotificationDeliveryRow['status'];
  messageId: string | null;
  error: string | null;
}> {
  const { env, applicationId, appOrigin, fetcher, allowRetryAmbiguous = false } = params;
  const nowIso = new Date().toISOString();
  const [config, application] = await Promise.all([
    readNotificationConfig(env.DB),
    loadApplicationFull(env.DB, applicationId),
  ]);

  if (!application) {
    return { ok: false, status: 'failed', messageId: null, error: 'Application not found.' };
  }

  if (!config.guildId || !config.channelId || (!config.privacyVerified && !config.privacyAcknowledged)) {
    return {
      ok: false,
      status: 'queued',
      messageId: null,
      error: 'Review channel is not configured or privacy check is pending.',
    };
  }

  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    return {
      ok: false,
      status: 'failed',
      messageId: null,
      error: 'DISCORD_BOT_TOKEN is not configured.',
    };
  }

  const existingDelivery = await env.DB
    .prepare(
      `SELECT * FROM site_access_notification_deliveries
       WHERE application_id = ? AND is_synthetic_test = 0`,
    )
    .bind(applicationId)
    .first<SiteAccessNotificationDeliveryRow>();

  if (existingDelivery?.status === 'queued' && !existingDelivery.discord_message_id &&
      Date.parse(existingDelivery.updated_at) <= Date.now() - 90000) {
    await env.DB.prepare(`UPDATE site_access_notification_deliveries SET status = 'ambiguous', error_message = ?, updated_at = ?
      WHERE id = ? AND status = 'queued' AND updated_at = ? AND discord_message_id IS NULL`)
      .bind('The prior send did not complete. Check Discord before reconciling.', nowIso, existingDelivery.id, existingDelivery.updated_at).run();
    return { ok: false, status: 'ambiguous', messageId: null, error: 'The prior send did not complete. Check Discord before reconciling.' };
  }

  // Conservative handling of ambiguous prior sends: do not silently repost without explicit admin retry
  if (existingDelivery?.status === 'ambiguous' && !existingDelivery.discord_message_id && !allowRetryAmbiguous) {
    return {
      ok: false,
      status: 'ambiguous',
      messageId: null,
      error: existingDelivery.error_message ?? 'Previous Discord send had an ambiguous outcome. Retry manually after checking the review channel.',
    };
  }

  const targetChannelId = existingDelivery?.discord_message_id
    ? existingDelivery.channel_id
    : config.channelId;
  const targetGuildId = existingDelivery?.discord_message_id
    ? existingDelivery.guild_id
    : config.guildId;

  const deliveryId = existingDelivery?.id ?? `san_${crypto.randomUUID()}`;
  if (!existingDelivery) {
    const inserted = await env.DB.prepare(
      `INSERT OR IGNORE INTO site_access_notification_deliveries (
         id, application_id, guild_id, channel_id, discord_message_id, discord_message_url,
         is_synthetic_test, status, synced_status, error_message, attempt_count, last_attempt_at, created_at, updated_at
       ) SELECT ?, ?, ?, ?, NULL, NULL, 0, 'queued', NULL, NULL, 0, NULL, ?, ?
         WHERE EXISTS (SELECT 1 FROM site_access_applications WHERE id = ?)
           AND NOT EXISTS (SELECT 1 FROM site_access_application_deletion_claims WHERE application_id = ?)`,
    )
      .bind(deliveryId, applicationId, targetGuildId, targetChannelId, nowIso, nowIso, applicationId, applicationId)
      .run();
    if (inserted.meta.changes !== 1) return { ok: false, status: 'queued', messageId: null, error: 'Review card delivery is already in progress or the application was removed.' };
  } else if (!existingDelivery.discord_message_id) {
    const reserved = await env.DB.prepare(`UPDATE site_access_notification_deliveries SET status = 'queued', updated_at = ?
      WHERE id = ? AND status <> 'queued' AND discord_message_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM site_access_application_deletion_claims WHERE application_id = ?)`)
      .bind(nowIso, deliveryId, applicationId).run();
    if (reserved.meta.changes !== 1) return { ok: false, status: 'queued', messageId: null, error: 'Review card delivery is already in progress or the application was removed.' };
  }

  const payload = buildReviewCardV2Payload({
    application,
    template: config.template,
    appOrigin,
    syntheticTest: false,
  });

  const existingMsgId = existingDelivery?.discord_message_id ?? null;
  const endpoint = existingMsgId
    ? `https://discord.com/api/v10/channels/${targetChannelId}/messages/${existingMsgId}`
    : `https://discord.com/api/v10/channels/${targetChannelId}/messages`;
  const method = existingMsgId ? 'PATCH' : 'POST';

  try {
    const resp = await fetcher(endpoint, {
      method,
      headers: {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      redirect: 'manual',
      signal: AbortSignal.timeout(4500),
    });

    if (resp.ok) {
      const json = (await resp.json().catch(() => null)) as { id?: string } | null;
      const msgId = json?.id ?? existingMsgId;
      const acceptedStatus = msgId ? 'sent' : 'ambiguous';
      const warning = msgId ? null : 'Discord accepted the request without a message reference. Verify the review channel before retrying.';
      const msgUrl = msgId
        ? `https://discord.com/channels/${targetGuildId}/${targetChannelId}/${msgId}`
        : existingDelivery?.discord_message_url ?? null;
      const attemptNow = new Date().toISOString();
      await env.DB.prepare(
        `UPDATE site_access_notification_deliveries
         SET status = ?, discord_message_id = ?, discord_message_url = ?,
             synced_status = ?, error_message = ?,
             attempt_count = attempt_count + 1, last_attempt_at = ?, updated_at = ?
         WHERE id = ?`,
      )
        .bind(acceptedStatus, msgId, msgUrl, application.status, warning, attemptNow, attemptNow, deliveryId)
        .run();
      return { ok: Boolean(msgId), status: acceptedStatus, messageId: msgId ?? null, error: warning };
    }

    const errJson = (await resp.json().catch(() => null)) as { code?: number; message?: string } | null;
    const isUnknownMsgOrChannel = resp.status === 404 || errJson?.code === 10008 || errJson?.code === 10003;
    const isPermsBlocked = resp.status === 403 || errJson?.code === 50001 || errJson?.code === 50013;
    const nextStatus: SiteAccessNotificationDeliveryRow['status'] =
      existingMsgId && isUnknownMsgOrChannel
        ? 'deleted'
        : isPermsBlocked
          ? 'blocked_permissions'
          : 'failed';
    const errorMsg = errJson?.message
      ? `Discord API (${resp.status}): ${errJson.message}`
      : `Discord API returned HTTP ${resp.status}.`;
    const failNow = new Date().toISOString();
    await env.DB.prepare(
      `UPDATE site_access_notification_deliveries
       SET status = ?, error_message = ?, attempt_count = attempt_count + 1,
           last_attempt_at = ?, updated_at = ?
       WHERE id = ?`,
    )
      .bind(nextStatus, errorMsg, failNow, failNow, deliveryId)
      .run();
    return { ok: false, status: nextStatus, messageId: existingMsgId, error: errorMsg };
  } catch (err) {
    const isTimeoutOrNetwork = true;
    const nextStatus: SiteAccessNotificationDeliveryRow['status'] =
      existingMsgId || !isTimeoutOrNetwork ? 'failed' : 'ambiguous';
    const errorMsg = err instanceof Error ? err.message : 'Discord notification request timed out or failed.';
    const failNow = new Date().toISOString();
    await env.DB.prepare(
      `UPDATE site_access_notification_deliveries
       SET status = ?, error_message = ?, attempt_count = attempt_count + 1,
           last_attempt_at = ?, updated_at = ?
       WHERE id = ?`,
    )
      .bind(nextStatus, errorMsg, failNow, failNow, deliveryId)
      .run();
    return { ok: false, status: nextStatus, messageId: existingMsgId, error: errorMsg };
  }
}

export function deliveryFromRowSafe(row: SiteAccessNotificationDeliveryRow | null) {
  return row ? deliveryRecordFromRow(row) : null;
}
