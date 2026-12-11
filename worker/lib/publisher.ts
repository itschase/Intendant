import { buildSocialAlertDraft, withYouTubeAlertThumbnail } from '../../shared/social-alert-message';
import { DISCORD_LIMITS, validateAndRenderEmbedDraft, type EmbedValidationResult } from '../../shared/embed-validation';
import type {
  DestinationChannelOption,
  EmbedMessageMode,
  EmbedMessageDraft,
  EmbedPublicationRecord,
  EmbedPublicationStatus,
  PublishSenderMode,
  SocialAlertMessage,
  TemplateSampleVariables,
} from '../../shared/types';
import { insertAuditEventIdempotent } from './db';
import {
  type BinaryUploadAttachment,
  computeBotChannelCapabilities,
  createDiscordBotMessage,
  deleteDiscordBotMessage,
  deleteDiscordWebhookMessage,
  type DiscordSendResult,
  editDiscordBotMessage,
  editDiscordWebhookMessage,
  executeDiscordWebhook,
  fetchDiscordGuildLiveContext,
  fetchGuildActiveThreads,
  inspectBotInstallation,
  type FetchLike,
  verifyDiscordWebhookToken,
} from './discord-api';
import {
  getGuildMediaBinaryRecords,
  getGuildTemplateAndRevision,
  getGuildWebhookWithToken,
  listGuildMediaAssets,
  listSenderProfiles,
  mapPublicationRow,
} from './embeds-store';
import { isConfiguredValue, isValidSnowflake } from './http';
import { canViewerSeeChannel, parseRawBits } from './roles';
import type { DiscordChannel, DiscordGuild, DiscordMember, DiscordPartialGuild, Env } from '../types';

export function resolveWorkerAppOrigin(requestUrlOrOrigin: string, env: Env): string {
  if (isConfiguredValue(env.APP_ORIGIN)) {
    try {
      return new URL(env.APP_ORIGIN).origin;
    } catch {
      // Fallback
    }
  }
  try {
    return new URL(requestUrlOrOrigin).origin;
  } catch {
    return 'https://intendant.local';
  }
}

export function buildDestinationChannelsForViewer(params: {
  guild: DiscordGuild;
  botMember: DiscordMember | null;
  channels: DiscordChannel[];
  threads: DiscordChannel[];
  viewerUserId: string;
  viewerGuild: DiscordPartialGuild;
  viewerMember: DiscordMember | null;
}): DestinationChannelOption[] {
  const viewerBits = parseRawBits(params.viewerGuild.permissions);
  const channelsById = new Map(params.channels.map((ch) => [ch.id, ch]));
  const categoriesById = new Map(
    params.channels
      .filter((ch) => ch.type === 4 && ch.name)
      .map((ch) => [ch.id, ch.name as string]),
  );
  const out: DestinationChannelOption[] = [];

  for (const ch of params.channels) {
    if (ch.type !== 0 && ch.type !== 5) continue;
    const visible = canViewerSeeChannel({
      channel: ch,
      guild: params.guild,
      viewerUserId: params.viewerUserId,
      viewerMember: params.viewerMember,
      viewerIsOwnerFromOAuth: params.viewerGuild.owner,
      viewerGuildPermsFromOAuth: viewerBits,
    });
    if (!visible) continue;
    const caps = computeBotChannelCapabilities({
      guild: params.guild,
      botMember: params.botMember,
      channel: ch,
    });
    out.push({
      id: ch.id,
      name: ch.name ?? `channel-${ch.id}`,
      type: ch.type,
      parentId: ch.parent_id ?? null,
      categoryName: ch.parent_id ? (categoriesById.get(ch.parent_id) ?? null) : null,
      isThread: false,
      botCanSend: caps.canSend,
      botCanEmbed: caps.canEmbed,
      botCanAttach: caps.canAttach,
      botCanManageWebhooks: caps.canManageWebhooks,
    });
  }

  for (const th of params.threads) {
    if (th.type !== 10 && th.type !== 11 && th.type !== 12) continue;
    const parent = th.parent_id ? channelsById.get(th.parent_id) : undefined;
    if (!parent) continue;
    const parentVisible = canViewerSeeChannel({
      channel: parent,
      guild: params.guild,
      viewerUserId: params.viewerUserId,
      viewerMember: params.viewerMember,
      viewerIsOwnerFromOAuth: params.viewerGuild.owner,
      viewerGuildPermsFromOAuth: viewerBits,
    });
    if (!parentVisible) continue;
    const caps = computeBotChannelCapabilities({
      guild: params.guild,
      botMember: params.botMember,
      channel: th,
      parentChannel: parent,
    });
    out.push({
      id: th.id,
      name: `${parent.name ?? 'channel'} / ${th.name ?? 'thread'}`,
      type: th.type,
      parentId: parent.id,
      categoryName: parent.parent_id ? (categoriesById.get(parent.parent_id) ?? null) : null,
      isThread: true,
      botCanSend: caps.canSend,
      botCanEmbed: caps.canEmbed,
      botCanAttach: caps.canAttach,
      botCanManageWebhooks: caps.canManageWebhooks,
    });
  }

  return out;
}

interface PublishMessageParams {
  env: Env;
  fetcher: FetchLike;
  appOrigin: string;
  guildId: string;
  guildName: string;
  actorUserId: string;
  actorLabel: string;
  viewerGuild?: DiscordPartialGuild | null; // Present for manager UI requests; omitted for background/webhook events
  channelId: string;
  threadId?: string | null;
  senderMode: PublishSenderMode;
  webhookId?: string | null;
  senderProfileId?: string | null;
  senderNameOverride?: string | null;
  senderAvatarOverride?: string | null;
  allowedRoleIds?: string[];
  verifyDestination?: () => Promise<boolean>;
  variables?: TemplateSampleVariables;
  isTest?: boolean;
  idempotencyKey?: string | null;
  reconcileAction?: 'retry_after_reconcile' | null;
  auditAction?: string;
  youtubeThumbnailUrl?: string;
}

export type PublishRevisionParams = PublishMessageParams & (
  | { templateId: string; revisionId?: string | null; compose?: never }
  | { templateId?: never; revisionId?: never; compose: { payload: EmbedMessageDraft; messageMode: EmbedMessageMode; key: string } }
);

export type PublishOutcome =
  | { ok: true; deduplicated?: boolean; publication: EmbedPublicationRecord }
  | {
      ok: false;
      status: number;
      code: string;
      error: string;
      publication?: EmbedPublicationRecord;
    };

function withSocialRolePreamble(rendered: EmbedValidationResult, mode: EmbedMessageMode, roles: string[]) {
  if (!roles.length) return rendered.discordPayload;
  const preamble = roles.map((id) => '<@&' + id + '>').join(' ');
  if (mode === 'components_v2') {
    if (rendered.stats.componentCount >= DISCORD_LIMITS.V2_TOTAL_COMPONENTS_MAX ||
        rendered.stats.v2TextLength + preamble.length > 4000) return null;
    const components = rendered.discordPayload.components as unknown[];
    const afterOpeningText = rendered.rendered.componentsV2[0]?.id === 'social-intro' ? 1 : 0;
    return {
      ...rendered.discordPayload,
      components: [...components.slice(0, afterOpeningText), { type: 10, content: preamble }, ...components.slice(afterOpeningText)],
    };
  }
  const content = [preamble, rendered.rendered.content].filter(Boolean).join('\n');
  return content.length <= 2000 ? { ...rendered.discordPayload, content } : null;
}

export async function publishTemplateRevisionToDiscord(
  params: PublishRevisionParams,
): Promise<PublishOutcome> {
  const { env, fetcher, guildId } = params;
  const nowIso = new Date().toISOString();

  // Check duplicate / ambiguous idempotency key first
  const idempotencyKey = params.compose
    ? `compose:${params.actorUserId}:${params.compose.key}`
    : params.idempotencyKey;
  if (idempotencyKey) {
    const existingRow = await env.DB.prepare(
      `SELECT id, guild_id, template_id, revision_id, revision_version, message_mode,
              is_test, channel_id, channel_name, thread_id, thread_name,
              sender_mode, webhook_id, sender_profile_id, sender_name_snapshot,
              sender_avatar_url, allowed_role_ids_json, idempotency_key,
              status, discord_message_id, discord_message_url, error_code,
              error_message, actionable_hint, rendered_summary,
              payload_snapshot_json, actor_user_id, actor_label, created_at, updated_at
       FROM embed_publications
       WHERE guild_id = ? AND idempotency_key = ?`,
    )
      .bind(guildId, idempotencyKey)
      .first<Parameters<typeof mapPublicationRow>[0]>();

    if (existingRow) {
      const mapped = mapPublicationRow(existingRow);
      if (mapped.status === 'sent' || mapped.status === 'edited' ||
          (mapped.status === 'deleted' && idempotencyKey.startsWith('social:'))) {
        return { ok: true, deduplicated: true, publication: mapped };
      }
      if (mapped.status === 'pending') {
        return { ok: false, status: 409, code: 'DELIVERY_IN_PROGRESS', error: 'This message is already being sent. Check delivery history before retrying.', publication: mapped };
      }
      if (mapped.status === 'ambiguous' && (params.compose || params.reconcileAction !== 'retry_after_reconcile')) {
        return {
          ok: false,
          status: 409,
          code: 'DELIVERY_RECONCILIATION_REQUIRED',
          error:
            'A previous delivery attempt with this key had an ambiguous outcome. Inspect the Discord channel and reconcile before retrying.',
          publication: mapped,
        };
      }
      if (params.compose) {
        return {
          ok: false, status: mapped.status === 'rate_limited' ? 429 : 409,
          code: mapped.errorCode ?? 'DELIVERY_ATTEMPT_EXISTS',
          error: mapped.errorMessage ?? 'This send already has a receipt. Start a new send to post another message.',
          publication: mapped,
        };
      }
    }
  }

  const composeId = params.compose ? `compose_${crypto.randomUUID()}` : null;
  // Direct sends are represented by publication snapshots, not editable template rows.
  const tplBundle = params.compose && composeId ? {
    template: { id: composeId, name: 'Standalone message' },
    revision: {
      id: composeId, version: 0, messageMode: params.compose.messageMode,
      payload: params.compose.payload, sampleVars: {},
    },
  } : await getGuildTemplateAndRevision(
    env.DB,
    guildId,
    params.templateId ?? '',
    params.revisionId,
    params.auditAction === 'social.test_send' || params.auditAction === 'social.deliver',
  );
  if (!tplBundle || !tplBundle.revision) {
    return {
      ok: false,
      status: 404,
      code: 'REVISION_NOT_FOUND',
      error: 'Publish a template revision before sending to Discord.',
    };
  }
  const { template, revision } = tplBundle;

  // Enforce safe role mentions (reject @everyone / guildId)
  const rawRoles = params.allowedRoleIds ?? [];
  if (rawRoles.includes(guildId)) {
    return {
      ok: false,
      status: 400,
      code: 'UNSAFE_MENTIONS_BLOCKED',
      error: 'Broad @everyone mentions are blocked. Select specific roles only.',
    };
  }

  // Load media assets & sender profiles for this guild only
  const [mediaAssets, senderProfiles] = await Promise.all([
    listGuildMediaAssets(env.DB, guildId, params.appOrigin),
    listSenderProfiles(env.DB, guildId),
  ]);

  const mergedVariables: TemplateSampleVariables = {
    'server.id': guildId,
    'server.name': params.guildName,
    ...revision.sampleVars,
    ...(params.variables ?? {}),
  };

  let renderedResult: EmbedValidationResult;
  try {
    renderedResult = validateAndRenderEmbedDraft({
      messageMode: revision.messageMode,
      draft: revision.messageMode === 'components_v2' && params.youtubeThumbnailUrl
        ? withYouTubeAlertThumbnail(revision.payload, params.youtubeThumbnailUrl)
        : revision.payload,
      variables: mergedVariables,
      senderMode: params.senderMode,
      mediaAssets,
      nowIso,
    });
  } catch (error) {
    if (!params.compose || !(error instanceof TypeError || error instanceof RangeError)) throw error;
    return { ok: false, status: 400, code: 'INVALID_COMPOSE_DRAFT', error: 'The message has an invalid block or field.' };
  }

  if (!renderedResult.valid) {
    return {
      ok: false,
      status: 400,
      code: 'EMBED_VALIDATION_FAILED',
      error: renderedResult.errors.map((e) => e.message).join(' '),
    };
  }

  // Verify bot / guild / channel ownership & permissions live with Discord
  const botAccess = await inspectBotInstallation(env, guildId, fetcher);
  if (botAccess.installationStatus !== 'installed') {
    return {
      ok: false,
      status: 409,
      code: 'BOT_NOT_INSTALLED',
      error: 'Intendant must be installed on this Discord server before publishing.',
    };
  }
  if (botAccess.hasAdministratorGrant !== true && params.senderMode === 'bot') {
    return {
      ok: false,
      status: 409,
      code: 'BOT_ADMINISTRATOR_REQUIRED',
      error: 'Discord must verify Administrator before Intendant can post as the bot.',
    };
  }

  // Verify channel & (if manager-initiated) viewer visibility
  let targetChannelName: string;
  let targetThreadName: string | null = null;
  let resolvedAllowedRoles: string[];

  {
    const [context, threads] = await Promise.all([
      fetchDiscordGuildLiveContext(env, guildId, params.viewerGuild ? params.actorUserId : null, params.viewerGuild ?? null, fetcher),
      params.threadId ? fetchGuildActiveThreads(env, guildId, fetcher) : Promise.resolve([]),
    ]);
    if (context.status !== 'ok' || !context.guild || !context.channels) {
      return {
        ok: false,
        status: 503,
        code: 'DISCORD_API_UNAVAILABLE',
        error: 'Could not verify destination channel details with Discord right now.',
      };
    }

    const ch = context.channels.find((c) => c.id === params.channelId);
    if (!ch || (ch.type !== 0 && ch.type !== 5)) {
      return {
        ok: false,
        status: 403,
        code: 'CHANNEL_ACCESS_DENIED',
        error: 'Destination text channel was not found on this server.',
      };
    }
    const viewerVisible = !params.viewerGuild || canViewerSeeChannel({
      channel: ch,
      guild: context.guild,
      viewerUserId: params.actorUserId,
      viewerMember: context.viewerMember,
      viewerIsOwnerFromOAuth: params.viewerGuild.owner,
      viewerGuildPermsFromOAuth: parseRawBits(params.viewerGuild.permissions),
    });
    if (!viewerVisible) {
      return {
        ok: false,
        status: 403,
        code: 'CHANNEL_ACCESS_DENIED',
        error: 'Your Discord account does not have view access to the selected channel.',
      };
    }
    targetChannelName = `#${ch.name ?? ch.id}`;

    if (params.threadId) {
      const th = threads.find((t) => t.id === params.threadId && t.parent_id === ch.id);
      if (!th) {
        return {
          ok: false,
          status: 400,
          code: 'THREAD_NOT_FOUND',
          error: 'Selected thread does not belong to the verified destination channel or is no longer active.',
        };
      }
      targetThreadName = th.name ?? `thread-${th.id}`;
    }

    if (params.senderMode === 'bot') {
      const caps = computeBotChannelCapabilities({
        guild: context.guild,
        botMember: context.botMember,
        channel: ch,
      });
      if (!caps.canSend) {
        return {
          ok: false,
          status: 403,
          code: 'MISSING_CHANNEL_PERMISSIONS',
          error: 'Intendant lacks permission to post in the selected Discord channel.',
        };
      }
    }

    const validGuildRoleIds = new Set(context.guild.roles.map((r) => r.id));
    resolvedAllowedRoles = params.isTest ? [] : [...new Set(rawRoles.filter(
      (id) => isValidSnowflake(id) && id !== guildId && validGuildRoleIds.has(id),
    ))].slice(0, 10);
  }

  // Verify webhook if webhook mode is selected
  let webhookData: Awaited<ReturnType<typeof getGuildWebhookWithToken>> = null;
  let senderNameSnapshot = 'Intendant';
  let senderAvatarUrl: string | null = null;

  if (params.senderMode === 'managed_webhook' || params.senderMode === 'existing_webhook') {
    if (!params.webhookId) {
      return {
        ok: false,
        status: 400,
        code: 'WEBHOOK_REQUIRED',
        error: 'Select a verified guild webhook for webhook delivery.',
      };
    }
    webhookData = await getGuildWebhookWithToken(
      env.DB,
      guildId,
      params.webhookId,
      env.TOKEN_ENCRYPTION_KEY,
    );
    if (!webhookData) {
      return {
        ok: false,
        status: 404,
        code: 'WEBHOOK_NOT_FOUND',
        error: 'Selected webhook was not found for this server.',
      };
    }
    if (webhookData.record.status !== 'active') {
      return {
        ok: false,
        status: 409,
        code: 'WEBHOOK_INACTIVE',
        error: `Webhook "${webhookData.record.name}" is marked ${webhookData.record.status}. Rotate or re-verify it before sending.`,
      };
    }
    if (webhookData.record.channelId !== params.channelId) {
      return {
        ok: false,
        status: 400,
        code: 'WEBHOOK_CHANNEL_MISMATCH',
        error: `Webhook "${webhookData.record.name}" belongs to #${webhookData.record.channelName}, not the selected channel. Intendant never silently switches transports.`,
      };
    }
    if (params.senderMode === 'managed_webhook' && !webhookData.record.managedByIntendant) {
      return {
        ok: false,
        status: 400,
        code: 'WEBHOOK_MODE_MISMATCH',
        error: 'Selected webhook is an external webhook, not Intendant-managed.',
      };
    }
    const verifiedWebhook = await verifyDiscordWebhookToken(
      webhookData.record.discordWebhookId, webhookData.decryptedToken, fetcher,
    );
    if (!verifiedWebhook.ok) {
      return { ok: false, status: verifiedWebhook.status, code: 'WEBHOOK_VERIFICATION_FAILED', error: verifiedWebhook.error };
    }
    if (verifiedWebhook.webhook.guildId !== guildId || verifiedWebhook.webhook.channelId !== params.channelId) {
      return { ok: false, status: 409, code: 'WEBHOOK_DESTINATION_CHANGED', error: 'The webhook has moved. Re-verify its current Discord channel before publishing.' };
    }
    targetChannelName = `#${webhookData.record.channelName}`;
    senderNameSnapshot = webhookData.record.name;
    senderAvatarUrl = webhookData.record.avatarUrl;

    if (params.senderProfileId) {
      const profile = senderProfiles.find((p) => p.id === params.senderProfileId);
      if (profile) {
        senderNameSnapshot = profile.name;
        senderAvatarUrl = profile.avatarUrl;
      }
    }
    if (params.senderNameOverride && params.senderNameOverride.trim()) {
      senderNameSnapshot = params.senderNameOverride.trim().slice(0, 80);
    }
    if (params.senderAvatarOverride && params.senderAvatarOverride.trim()) {
      senderAvatarUrl = params.senderAvatarOverride.trim();
    }
  }

  // Load binary attachments if template specifies guild media attachments
  const attachSpecs = renderedResult.rendered.attachments ?? [];
  const binaryRecords = await getGuildMediaBinaryRecords(
    env.DB,
    guildId,
    attachSpecs.map((a) => a.mediaAssetId),
  );
  const uploadAttachments: BinaryUploadAttachment[] = [];
  for (const spec of attachSpecs) {
    const match = binaryRecords.find((r) => r.id === spec.mediaAssetId);
    if (match) {
      uploadAttachments.push({
        filename: spec.filename,
        contentType: match.contentType,
        bytes: match.bytes,
      });
    }
  }

  if (params.compose && uploadAttachments.length !== attachSpecs.length) {
    return { ok: false, status: 400, code: 'INVALID_COMPOSE_DRAFT', error: 'A selected attachment is no longer available on this server.' };
  }

  const publicationId = `pub_${crypto.randomUUID()}`;
  const targetChannelOrThread = params.threadId ?? params.channelId;
  const renderedSummary =
    renderedResult.rendered.embeds[0]?.title ||
    renderedResult.rendered.content.slice(0, 120) ||
    (params.compose ? template.name : `${template.name} (v${revision.version})`);

  const discordPayload = params.auditAction === 'social.deliver'
    ? withSocialRolePreamble(renderedResult, revision.messageMode, resolvedAllowedRoles)
    : renderedResult.discordPayload;
  if (!discordPayload) return { ok: false, status: 400, code: 'ALERT_MENTION_LIMIT', error: 'Shorten the alert to leave room for the role ping above it.' };
  const payloadSnapshotJson = JSON.stringify({
    discordPayload,
    senderMode: params.senderMode,
    messageMode: revision.messageMode,
  });

  const claimStatement = env.DB.prepare(
    `INSERT INTO embed_publications (
       id, guild_id, template_id, revision_id, revision_version, message_mode,
       is_test, channel_id, channel_name, thread_id, thread_name,
       sender_mode, webhook_id, sender_profile_id, sender_name_snapshot,
       sender_avatar_url, allowed_role_ids_json, idempotency_key,
       status, discord_message_id, discord_message_url, error_code,
       error_message, actionable_hint, rendered_summary, payload_snapshot_json,
       actor_user_id, actor_label, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, NULL, NULL, NULL, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(guild_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO UPDATE SET
       status = 'pending',
       updated_at = excluded.updated_at
     WHERE embed_publications.status NOT IN ('pending', 'sent', 'edited')
       AND embed_publications.template_id NOT GLOB 'compose_*'
       AND (embed_publications.status <> 'deleted' OR embed_publications.idempotency_key NOT LIKE 'social:%')
       AND (embed_publications.status <> 'ambiguous' OR ? = 1)`,
  )
    .bind(
      publicationId,
      guildId,
      template.id,
      revision.id,
      revision.version,
      revision.messageMode,
      params.isTest ? 1 : 0,
      params.channelId,
      targetChannelName.replace(/^#/, ''),
      params.threadId ?? null,
      targetThreadName,
      params.senderMode,
      params.webhookId ?? null,
      params.senderProfileId ?? null,
      senderNameSnapshot,
      senderAvatarUrl,
      JSON.stringify(resolvedAllowedRoles),
      idempotencyKey ?? null,
      renderedSummary.slice(0, 200),
      payloadSnapshotJson,
      params.actorUserId,
      params.actorLabel,
      nowIso,
      nowIso,
      params.reconcileAction === 'retry_after_reconcile' ? 1 : 0,
    );
  const claim = params.compose
    ? (await env.DB.batch([
      // A direct send does not require visiting Templates to create a guild parent.
      env.DB.prepare('INSERT OR IGNORE INTO guilds (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
        .bind(guildId, params.guildName, nowIso, nowIso),
      claimStatement,
    ]))[1]
    : await claimStatement.run();

  if (claim.meta.changes === 0) {
    return { ok: false, status: 409, code: 'DELIVERY_IN_PROGRESS', error: 'A send with this key already exists. Check delivery history.' };
  }

  let sendResult: DiscordSendResult;
  if (params.verifyDestination && !await params.verifyDestination().catch(() => false)) {
    sendResult = {
      ok: false, kind: 'blocked_permissions', statusCode: 409, errorCode: 'NETWORK_DESTINATION_CHANGED',
      error: 'Could not verify that the network destination is still enabled and current.',
      hint: 'Check the saved destination and network connection before sending again.',
    };
  } else if (params.senderMode === 'bot') {
    sendResult = await createDiscordBotMessage(
      env,
      {
        targetChannelOrThreadId: targetChannelOrThread,
        payload: discordPayload,
        allowedRoleIds: resolvedAllowedRoles,
        attachments: uploadAttachments,
      },
      fetcher,
    );
  } else {
    sendResult = await executeDiscordWebhook(
      {
        discordWebhookId: webhookData!.record.discordWebhookId,
        decryptedToken: webhookData!.decryptedToken,
        threadId: params.threadId,
        payload: discordPayload,
        username: senderNameSnapshot,
        avatarUrl: senderAvatarUrl,
        allowedRoleIds: resolvedAllowedRoles,
        attachments: uploadAttachments,
      },
      fetcher,
    );
  }

  const finalStatus: EmbedPublicationStatus = sendResult.ok
    ? 'sent'
    : sendResult.kind === 'ambiguous'
      ? 'ambiguous'
      : sendResult.kind === 'rate_limited'
        ? 'rate_limited'
        : sendResult.kind === 'blocked_permissions'
          ? 'blocked_permissions'
          : 'failed';

  const messageUrl = sendResult.ok
    ? `https://discord.com/channels/${guildId}/${targetChannelOrThread}/${sendResult.messageId}`
    : null;
  const updatedAt = new Date().toISOString();

  await env.DB.prepare(
    `UPDATE embed_publications
     SET status = ?,
         discord_message_id = ?,
         discord_message_url = ?,
         error_code = ?,
         error_message = ?,
         actionable_hint = ?,
         updated_at = ?
     WHERE guild_id = ? AND (id = ? OR idempotency_key = ?)`,
  )
    .bind(
      finalStatus,
      sendResult.ok ? sendResult.messageId : null,
      messageUrl,
      sendResult.ok ? null : sendResult.errorCode,
      sendResult.ok ? null : sendResult.error,
      sendResult.ok ? null : sendResult.hint,
      updatedAt,
      guildId,
      publicationId,
      idempotencyKey ?? '__no_idemp__',
    )
    .run();

  const messageLabel = params.compose ? 'standalone message' : `"${template.name}" v${revision.version}`;
  await insertAuditEventIdempotent(env.DB, {
    id: crypto.randomUUID(),
    guildId,
    interactionId: null,
    source: 'dashboard',
    action: params.auditAction ?? (params.isTest ? 'embed.test_send' : 'embed.publish'),
    actorUserId: params.actorUserId,
    actorLabel: params.actorLabel,
    outcome: sendResult.ok
      ? 'ok'
      : finalStatus === 'blocked_permissions'
        ? 'missing_permissions'
        : 'unavailable',
    summary: sendResult.ok
      ? `${params.isTest ? 'Test sent' : 'Published'} ${messageLabel} to ${targetChannelName} via ${params.senderMode === 'bot' ? 'Intendant' : senderNameSnapshot}.`
      : `Failed publishing ${messageLabel} to ${targetChannelName}: ${sendResult.error}`,
    detail: {
      templateId: template.id,
      revisionId: revision.id,
      revisionVersion: revision.version,
      channelId: params.channelId,
      threadId: params.threadId ?? null,
      senderMode: params.senderMode,
      webhookId: params.webhookId ?? null,
      status: finalStatus,
      discordMessageId: sendResult.ok ? sendResult.messageId : null,
    },
    createdAt: updatedAt,
  });

  const savedRow = await env.DB.prepare(
    `SELECT id, guild_id, template_id, revision_id, revision_version, message_mode,
            is_test, channel_id, channel_name, thread_id, thread_name,
            sender_mode, webhook_id, sender_profile_id, sender_name_snapshot,
            sender_avatar_url, allowed_role_ids_json, idempotency_key,
            status, discord_message_id, discord_message_url, error_code,
            error_message, actionable_hint, rendered_summary,
            payload_snapshot_json, actor_user_id, actor_label, created_at, updated_at
     FROM embed_publications
     WHERE guild_id = ? AND (id = ? OR idempotency_key = ?)
     ORDER BY updated_at DESC LIMIT 1`,
  )
    .bind(guildId, publicationId, idempotencyKey ?? '__no_idemp__')
    .first<Parameters<typeof mapPublicationRow>[0]>();

  const publication = mapPublicationRow(savedRow!);

  if (!sendResult.ok) {
    return {
      ok: false,
      status: sendResult.statusCode >= 500 ? 502 : sendResult.statusCode,
      code: sendResult.errorCode,
      error: sendResult.error,
      publication,
    };
  }

  return { ok: true, publication };
}

export async function editPublishedDiscordMessage(params: {
  env: Env;
  fetcher: FetchLike;
  appOrigin: string;
  guildId: string;
  guildName: string;
  publicationId: string;
  revisionId?: string | null;
  verifyDestination?: () => Promise<boolean>;
  variables?: TemplateSampleVariables;
  /** Only the authorized Social Alert delivery route supplies this publication-local draft. */
  socialOverride?: { message: SocialAlertMessage; youtubeThumbnailUrl?: string };
  actorUserId: string;
  actorLabel: string;
}): Promise<PublishOutcome> {
  const { env, fetcher, guildId, publicationId } = params;
  const pubRow = await env.DB.prepare(
    `SELECT id, guild_id, template_id, revision_id, revision_version, message_mode,
            is_test, channel_id, channel_name, thread_id, thread_name,
            sender_mode, webhook_id, sender_profile_id, sender_name_snapshot,
            sender_avatar_url, allowed_role_ids_json, idempotency_key,
            status, discord_message_id, discord_message_url, error_code,
            error_message, actionable_hint, rendered_summary,
            payload_snapshot_json, actor_user_id, actor_label, created_at, updated_at
     FROM embed_publications
     WHERE guild_id = ? AND id = ?`,
  )
    .bind(guildId, publicationId)
    .first<Parameters<typeof mapPublicationRow>[0]>();

  if (!pubRow) {
    return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Publication record not found.' };
  }
  const existing = mapPublicationRow(pubRow);
  const socialEdit = existing.actorUserId === 'system_social';
  const socialOverride = params.socialOverride;
  if (socialOverride && (!socialEdit || existing.messageMode !== 'components_v2' ||
      !['sent', 'edited'].includes(existing.status) || params.revisionId)) {
    return { ok: false, status: 409, code: 'MESSAGE_NOT_EDITABLE', error: 'This alert does not support an in-place edit.' };
  }
  if (socialEdit && params.actorUserId !== 'system_social' && !socialOverride) {
    return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Manual publication not found.' };
  }
  if (!existing.discordMessageId || existing.status === 'deleted') {
    return {
      ok: false,
      status: 409,
      code: 'MESSAGE_NOT_EDITABLE',
      error: 'Only confirmed sent messages that have not been deleted can be edited in place.',
    };
  }

  if (existing.templateId.startsWith('compose_')) {
    return { ok: false, status: 409, code: 'MESSAGE_NOT_EDITABLE', error: 'This standalone message is not linked to an editable template.' };
  }

  const targetRevisionId = params.revisionId ?? existing.revisionId;
  const tplBundle = await getGuildTemplateAndRevision(
    env.DB,
    guildId,
    existing.templateId,
    targetRevisionId,
    socialEdit,
  );
  if (!tplBundle || !tplBundle.revision) {
    return {
      ok: false,
      status: 404,
      code: 'REVISION_NOT_FOUND',
      error: 'Target template revision was not found for this server.',
    };
  }
  const { template, revision } = tplBundle;

  // Enforce Discord IS_COMPONENTS_V2 immutability rule!
  if (revision.messageMode !== existing.messageMode) {
    return {
      ok: false,
      status: 409,
      code: 'COMPONENTS_V2_MODE_IMMUTABLE',
      error: `Cannot edit a ${existing.messageMode} Discord message in place using a ${revision.messageMode} revision (Discord does not allow toggling IS_COMPONENTS_V2 on an existing message). Delete and replace or publish as a new message.`,
    };
  }

  const mediaAssets = await listGuildMediaAssets(env.DB, guildId, params.appOrigin);
  const nowIso = new Date().toISOString();
  const socialDraft = socialOverride && buildSocialAlertDraft(socialOverride.message);
  const draft = socialDraft && socialOverride?.youtubeThumbnailUrl
    ? withYouTubeAlertThumbnail(socialDraft, socialOverride.youtubeThumbnailUrl)
    : socialDraft || revision.payload;
  const rendered = validateAndRenderEmbedDraft({
    messageMode: revision.messageMode,
    draft,
    variables: {
      'server.id': guildId,
      'server.name': params.guildName,
      ...revision.sampleVars,
      ...(params.variables ?? {}),
    },
    senderMode: existing.senderMode,
    mediaAssets,
    nowIso,
  });
  if (!rendered.valid) {
    return {
      ok: false,
      status: 400,
      code: 'EMBED_VALIDATION_FAILED',
      error: rendered.errors.map((e) => e.message).join(' '),
    };
  }

  const editPayload = socialEdit
    ? withSocialRolePreamble(rendered, revision.messageMode, existing.allowedRoleIds.filter((id) => isValidSnowflake(id) && id !== guildId).slice(0, 10))
    : rendered.discordPayload;
  if (!editPayload) return { ok: false, status: 400, code: 'ALERT_MENTION_LIMIT', error: 'The edited alert has no room for its role preamble.' };
  let editResult: DiscordSendResult;
  if (existing.senderMode === 'bot') {
    const botAccess = await inspectBotInstallation(env, guildId, fetcher);
    if (botAccess.installationStatus !== 'installed' || botAccess.hasAdministratorGrant !== true) {
      return {
        ok: false,
        status: 409,
        code: 'BOT_ADMINISTRATOR_REQUIRED',
        error: 'Verified Administrator is required before Intendant can edit messages in Discord.',
      };
    }
    if (params.verifyDestination && !await params.verifyDestination().catch(() => false)) {
      return { ok: false, status: 409, code: 'NETWORK_DESTINATION_CHANGED',
        error: 'Could not verify that the network destination and its original message receipt are still current.' };
    }
    editResult = await editDiscordBotMessage(
      env,
      {
        targetChannelOrThreadId: existing.threadId ?? existing.channelId,
        messageId: existing.discordMessageId,
        payload: editPayload,
        allowedRoleIds: socialEdit ? [] : existing.allowedRoleIds,
      },
      fetcher,
    );
  } else {
    if (!existing.webhookId) {
      return { ok: false, status: 409, code: 'WEBHOOK_NOT_FOUND', error: 'Webhook reference missing on publication.' };
    }
    const wh = await getGuildWebhookWithToken(
      env.DB,
      guildId,
      existing.webhookId,
      env.TOKEN_ENCRYPTION_KEY,
    );
    if (!wh || wh.record.status !== 'active') {
      return {
        ok: false,
        status: 409,
        code: 'WEBHOOK_INACTIVE',
        error: 'The webhook that originally sent this message is missing or inactive.',
      };
    }
    editResult = await editDiscordWebhookMessage(
      {
        discordWebhookId: wh.record.discordWebhookId,
        decryptedToken: wh.decryptedToken,
        threadId: existing.threadId,
        messageId: existing.discordMessageId,
        payload: editPayload,
        allowedRoleIds: socialEdit ? [] : existing.allowedRoleIds,
      },
      fetcher,
    );
  }

  const updatedAt = new Date().toISOString();
  const nextStatus: EmbedPublicationStatus = editResult.ok
    ? 'edited'
    : editResult.kind === 'ambiguous'
      ? 'ambiguous'
      : existing.status;

  if (socialOverride && editResult.ok) {
    // Keep the rule revision, history row, and automatic dedupe key intact. This text belongs only to this message.
    const snapshot = JSON.stringify({
      discordPayload: editPayload, senderMode: existing.senderMode, messageMode: existing.messageMode,
      socialMessage: socialOverride.message,
    });
    const changed = await env.DB.prepare(
      "UPDATE embed_publications SET status = 'edited', error_code = NULL, error_message = NULL, " +
      "actionable_hint = NULL, rendered_summary = ?, payload_snapshot_json = ?, updated_at = ? " +
      "WHERE guild_id = ? AND id = ? AND status IN ('sent','edited')",
    ).bind(socialOverride.message.title.slice(0, 200), snapshot, updatedAt, guildId, publicationId).run();
    if ((changed.meta.changes ?? 0) !== 1) {
      return { ok: false, status: 409, code: 'MESSAGE_NOT_EDITABLE', error: 'This alert changed or was removed while you were editing.' };
    }
  } else if (!socialOverride) await env.DB.prepare(
    `UPDATE embed_publications
     SET revision_id = ?,
         revision_version = ?,
         status = ?,
         error_code = ?,
         error_message = ?,
         actionable_hint = ?,
         rendered_summary = ?,
         updated_at = ?
     WHERE guild_id = ? AND id = ?`,
  )
    .bind(
      revision.id,
      revision.version,
      nextStatus,
      editResult.ok ? null : editResult.errorCode,
      editResult.ok ? null : editResult.error,
      editResult.ok ? null : editResult.hint,
      (rendered.rendered.embeds[0]?.title || rendered.rendered.content || template.name).slice(0, 200),
      updatedAt,
      guildId,
      publicationId,
    )
    .run();

  await insertAuditEventIdempotent(env.DB, {
    id: crypto.randomUUID(),
    guildId,
    interactionId: null,
    source: 'dashboard',
    action: socialOverride ? 'social.delivery.edit' : 'embed.edit',
    actorUserId: params.actorUserId,
    actorLabel: params.actorLabel,
    outcome: editResult.ok ? 'ok' : 'unavailable',
    summary: editResult.ok
      ? socialOverride ? 'Edited one published social alert in #' + existing.channelName + '.'
        : `Edited published message ${existing.discordMessageId} in #${existing.channelName} using "${template.name}" v${revision.version}.`
      : `Failed editing published message ${existing.discordMessageId}: ${editResult.error}`,
    detail: {
      publicationId,
      discordMessageId: existing.discordMessageId,
      revisionId: revision.id,
      revisionVersion: revision.version,
    },
    createdAt: updatedAt,
  });

  const updatedRow = await env.DB.prepare(
    `SELECT id, guild_id, template_id, revision_id, revision_version, message_mode,
            is_test, channel_id, channel_name, thread_id, thread_name,
            sender_mode, webhook_id, sender_profile_id, sender_name_snapshot,
            sender_avatar_url, allowed_role_ids_json, idempotency_key,
            status, discord_message_id, discord_message_url, error_code,
            error_message, actionable_hint, rendered_summary,
            payload_snapshot_json, actor_user_id, actor_label, created_at, updated_at
     FROM embed_publications WHERE guild_id = ? AND id = ?`,
  )
    .bind(guildId, publicationId)
    .first<Parameters<typeof mapPublicationRow>[0]>();

  const publication = mapPublicationRow(updatedRow!);
  if (!editResult.ok) {
    return {
      ok: false,
      status: editResult.statusCode >= 500 ? 502 : editResult.statusCode,
      code: editResult.errorCode,
      error: editResult.error,
      publication,
    };
  }
  return { ok: true, publication };
}

export async function deletePublishedDiscordMessage(params: {
  env: Env;
  fetcher: FetchLike;
  guildId: string;
  publicationId: string;
  actorUserId: string;
  actorLabel: string;
  botAdministratorVerified?: true;
}): Promise<{ ok: true; publication: EmbedPublicationRecord } | { ok: false; status: number; code: string; error: string }> {
  const { env, fetcher, guildId, publicationId } = params;
  const pubRow = await env.DB.prepare(
    `SELECT id, guild_id, template_id, revision_id, revision_version, message_mode,
            is_test, channel_id, channel_name, thread_id, thread_name,
            sender_mode, webhook_id, sender_profile_id, sender_name_snapshot,
            sender_avatar_url, allowed_role_ids_json, idempotency_key,
            status, discord_message_id, discord_message_url, error_code,
            error_message, actionable_hint, rendered_summary,
            payload_snapshot_json, actor_user_id, actor_label, created_at, updated_at
     FROM embed_publications WHERE guild_id = ? AND id = ?`,
  )
    .bind(guildId, publicationId)
    .first<Parameters<typeof mapPublicationRow>[0]>();

  if (!pubRow) {
    return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Publication record not found.' };
  }
  const existing = mapPublicationRow(pubRow);
  if (!existing.discordMessageId) {
    return { ok: false, status: 409, code: 'NO_DISCORD_MESSAGE', error: 'No Discord message ID recorded for this publication.' };
  }

  let delRes: { ok: true; alreadyMissing?: true } | { ok: false; status: number; error: string };
  if (existing.senderMode === 'bot') {
    if (!params.botAdministratorVerified) {
      const botAccess = await inspectBotInstallation(env, guildId, fetcher);
      if (botAccess.installationStatus !== 'installed' || botAccess.hasAdministratorGrant !== true) {
        return {
          ok: false,
          status: 409,
          code: 'BOT_ADMINISTRATOR_REQUIRED',
          error: 'Verified Administrator is required before deleting bot messages.',
        };
      }
    }
    delRes = await deleteDiscordBotMessage(
      env,
      {
        targetChannelOrThreadId: existing.threadId ?? existing.channelId,
        messageId: existing.discordMessageId,
      },
      fetcher,
    );
  } else {
    const wh = existing.webhookId
      ? await getGuildWebhookWithToken(env.DB, guildId, existing.webhookId, env.TOKEN_ENCRYPTION_KEY)
      : null;
    if (!wh) {
      return { ok: false, status: 409, code: 'WEBHOOK_NOT_FOUND', error: 'Original webhook is no longer stored.' };
    }
    delRes = await deleteDiscordWebhookMessage(
      {
        discordWebhookId: wh.record.discordWebhookId,
        decryptedToken: wh.decryptedToken,
        threadId: existing.threadId,
        messageId: existing.discordMessageId,
      },
      fetcher,
    );
  }

  if (!delRes.ok) {
    return { ok: false, status: delRes.status, code: 'DISCORD_DELETE_FAILED', error: delRes.error };
  }

  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE embed_publications SET status = 'deleted', updated_at = ? WHERE guild_id = ? AND id = ?`,
  )
    .bind(nowIso, guildId, publicationId)
    .run();

  await insertAuditEventIdempotent(env.DB, {
    id: crypto.randomUUID(),
    guildId,
    interactionId: null,
    source: 'dashboard',
    action: 'embed.delete',
    actorUserId: params.actorUserId,
    actorLabel: params.actorLabel,
    outcome: 'ok',
    summary: delRes.alreadyMissing
      ? `Discord message ${existing.discordMessageId} in #${existing.channelName} was already gone.`
      : `Deleted Discord message ${existing.discordMessageId} in #${existing.channelName}.`,
    detail: { publicationId, discordMessageId: existing.discordMessageId, channelId: existing.channelId, alreadyMissing: delRes.alreadyMissing === true },
    createdAt: nowIso,
  });

  const updated = { ...existing, status: 'deleted' as const, updatedAt: nowIso };
  return { ok: true, publication: updated };
}
