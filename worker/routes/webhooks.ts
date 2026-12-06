import type { GuildMediaAssetKind } from '../../shared/types';
import { insertAuditEventIdempotent } from '../lib/db';
import {
  buildDiscordWebhookAvatarCdnUrl,
  computeBotChannelCapabilities,
  createDiscordManagedWebhook,
  deleteDiscordWebhookEndpoint,
  fetchDiscordGuildLiveContext,
  inspectBotInstallation,
  parseDiscordWebhookUrl,
  patchDiscordWebhookConfig,
  verifyDiscordWebhookToken,
  type FetchLike,
} from '../lib/discord-api';
import {
  encryptWebhookToken,
  ensureGuildParentRow,
  getGuildWebhookWithToken,
  listGuildMediaAssets,
  listGuildWebhooks,
  listSenderProfiles,
  mapMediaRowToPublic,
} from '../lib/embeds-store';
import {
  errorResponse,
  isValidSnowflake,
  jsonResponse,
  verifyCsrfHeader,
  verifySameOrigin,
} from '../lib/http';
import {
  base64ToUint8Array,
  inspectUploadedImageData,
  validateOutboundUrl,
} from '../lib/media-safety';
import { resolveWorkerAppOrigin } from '../lib/publisher';
import { canViewerSeeChannel, parseRawBits } from '../lib/roles';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

const VALID_MEDIA_KINDS = new Set<GuildMediaAssetKind>([
  'logo',
  'avatar',
  'banner',
  'thumbnail',
  'attachment',
  'branded_card',
]);

export async function handleCreateManagedWebhook(
  request: Request,
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  if (!verifySameOrigin(request, env)) return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
  if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  let body: { channelId?: unknown; name?: unknown; avatarDataUri?: unknown; avatarAssetId?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');
  }

  const channelId = typeof body.channelId === 'string' ? body.channelId.trim() : '';
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : 'Intendant Announcements';
  if (!isValidSnowflake(channelId) || !name) {
    return errorResponse(400, 'Provide a valid destination channel and webhook name.', 'INVALID_WEBHOOK_INPUT');
  }

  const [botAccess, context] = await Promise.all([
    inspectBotInstallation(env, guildId, fetcher),
    fetchDiscordGuildLiveContext(env, guildId, auth.session.user_id, authz.guild, fetcher),
  ]);
  if (botAccess.installationStatus !== 'installed' || botAccess.hasAdministratorGrant !== true) {
    return errorResponse(
      409,
      'Verified Administrator is required before Intendant can create a managed webhook.',
      'BOT_ADMINISTRATOR_REQUIRED',
    );
  }
  if (context.status !== 'ok' || !context.guild || !context.channels) {
    return errorResponse(503, 'Could not verify Discord channels right now.', 'DISCORD_API_UNAVAILABLE');
  }
  const channel = context.channels.find((c) => c.id === channelId && (c.type === 0 || c.type === 5));
  if (!channel) {
    return errorResponse(403, 'Selected channel does not belong to this server.', 'CHANNEL_ACCESS_DENIED');
  }
  const viewerVisible = canViewerSeeChannel({
    channel,
    guild: context.guild,
    viewerUserId: auth.session.user_id,
    viewerMember: context.viewerMember,
    viewerIsOwnerFromOAuth: authz.guild.owner,
    viewerGuildPermsFromOAuth: parseRawBits(authz.guild.permissions),
  });
  const caps = computeBotChannelCapabilities({ guild: context.guild, botMember: context.botMember, channel });
  if (!viewerVisible || !caps.canManageWebhooks) {
    return errorResponse(
      403,
      'Manage Webhooks permission and channel access are required to create a webhook here.',
      'MISSING_WEBHOOK_PERMISSIONS',
    );
  }

  let avatarDataUri: string | null = null;
  if (typeof body.avatarDataUri === 'string' && body.avatarDataUri.trim()) {
    const inspected = inspectUploadedImageData(body.avatarDataUri);
    if (!inspected.ok) return errorResponse(400, inspected.error, 'INVALID_MEDIA');
    avatarDataUri = inspected.image.dataUri;
  }

  const created = await createDiscordManagedWebhook(env, { channelId, name, avatarDataUri }, fetcher);
  if (!created.ok) {
    return errorResponse(created.status >= 400 ? created.status : 502, created.error, 'DISCORD_WEBHOOK_CREATE_FAILED');
  }

  let encryptedToken: string;
  try {
    encryptedToken = await encryptWebhookToken(created.token, env.TOKEN_ENCRYPTION_KEY);
  } catch (err) {
    return errorResponse(503, err instanceof Error ? err.message : 'Encryption key unconfigured.', 'ENCRYPTION_UNCONFIGURED');
  }

  const nowIso = new Date().toISOString();
  await ensureGuildParentRow(env.DB, guildId, authz.guild.name, authz.guild.icon, nowIso);
  const id = `wh_${crypto.randomUUID()}`;
  const avatarUrl = buildDiscordWebhookAvatarCdnUrl(created.webhook.id, created.webhook.avatarHash);

  await env.DB.prepare(
    `INSERT INTO guild_webhooks (
       id, guild_id, channel_id, channel_name, discord_webhook_id, name,
       avatar_url, managed_by_intendant, encrypted_token, status,
       created_by_user_id, verified_at, rotated_at, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, 'active', ?, ?, NULL, ?, ?)`,
  )
    .bind(
      id,
      guildId,
      channel.id,
      channel.name ?? channel.id,
      created.webhook.id,
      created.webhook.name,
      avatarUrl,
      encryptedToken,
      auth.session.user_id,
      nowIso,
      nowIso,
      nowIso,
    )
    .run();

  const actorLabel = auth.session.global_name ?? auth.session.username;
  await insertAuditEventIdempotent(env.DB, {
    id: crypto.randomUUID(),
    guildId,
    interactionId: null,
    source: 'dashboard',
    action: 'webhook.create_managed',
    actorUserId: auth.session.user_id,
    actorLabel,
    outcome: 'ok',
    summary: `Created Intendant-managed webhook "${created.webhook.name}" in #${channel.name ?? channel.id}.`,
    detail: { webhookId: id, discordWebhookId: created.webhook.id, channelId: channel.id },
    createdAt: nowIso,
  });

  const webhooks = await listGuildWebhooks(env.DB, guildId);
  return jsonResponse({ webhook: webhooks.find((w) => w.id === id), webhooks }, { status: 201 });
}

export async function handleVerifyExistingWebhook(
  request: Request,
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  if (!verifySameOrigin(request, env)) return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
  if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  let body: { webhookUrl?: unknown; label?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');
  }

  const rawUrl = typeof body.webhookUrl === 'string' ? body.webhookUrl.trim() : '';
  const parsed = parseDiscordWebhookUrl(rawUrl);
  if (!parsed) {
    return errorResponse(
      400,
      'Enter a valid Discord webhook URL (https://discord.com/api/webhooks/{id}/{token}). Arbitrary endpoints are rejected.',
      'INVALID_WEBHOOK_URL',
    );
  }

  const verified = await verifyDiscordWebhookToken(parsed.webhookId, parsed.token, fetcher);
  if (!verified.ok) {
    return errorResponse(verified.status, verified.error, 'WEBHOOK_VERIFICATION_FAILED');
  }
  if (verified.webhook.guildId && verified.webhook.guildId !== guildId) {
    return errorResponse(
      403,
      'This webhook belongs to a different Discord server and cannot be added here.',
      'WEBHOOK_GUILD_MISMATCH',
    );
  }

  const context = await fetchDiscordGuildLiveContext(env, guildId, auth.session.user_id, authz.guild, fetcher);
  if (context.status !== 'ok' || !context.guild || !context.channels) {
    return errorResponse(503, 'Could not verify webhook channel ownership with Discord right now.', 'DISCORD_API_UNAVAILABLE');
  }
  const channel = context.channels.find((c) => c.id === verified.webhook.channelId);
  if (!channel) {
    return errorResponse(
      403,
      'Discord webhook channel does not exist on this server.',
      'WEBHOOK_GUILD_MISMATCH',
    );
  }
  const viewerVisible = canViewerSeeChannel({
    channel,
    guild: context.guild,
    viewerUserId: auth.session.user_id,
    viewerMember: context.viewerMember,
    viewerIsOwnerFromOAuth: authz.guild.owner,
    viewerGuildPermsFromOAuth: parseRawBits(authz.guild.permissions),
  });
  if (!viewerVisible) {
    return errorResponse(
      403,
      'You do not have view access to the channel targeted by this webhook.',
      'CHANNEL_ACCESS_DENIED',
    );
  }

  let encryptedToken: string;
  try {
    encryptedToken = await encryptWebhookToken(parsed.token, env.TOKEN_ENCRYPTION_KEY);
  } catch (err) {
    return errorResponse(503, err instanceof Error ? err.message : 'Encryption key unconfigured.', 'ENCRYPTION_UNCONFIGURED');
  }

  const nowIso = new Date().toISOString();
  await ensureGuildParentRow(env.DB, guildId, authz.guild.name, authz.guild.icon, nowIso);
  const displayName =
    typeof body.label === 'string' && body.label.trim()
      ? body.label.trim().slice(0, 80)
      : verified.webhook.name;
  const avatarUrl = buildDiscordWebhookAvatarCdnUrl(verified.webhook.id, verified.webhook.avatarHash);
  const id = `wh_${crypto.randomUUID()}`;

  await env.DB.prepare(
    `INSERT INTO guild_webhooks (
       id, guild_id, channel_id, channel_name, discord_webhook_id, name,
       avatar_url, managed_by_intendant, encrypted_token, status,
       created_by_user_id, verified_at, rotated_at, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 'active', ?, ?, NULL, ?, ?)
     ON CONFLICT(guild_id, discord_webhook_id) DO UPDATE SET
       channel_id = excluded.channel_id,
       channel_name = excluded.channel_name,
       name = excluded.name,
       avatar_url = excluded.avatar_url,
       encrypted_token = excluded.encrypted_token,
       status = 'active',
       verified_at = excluded.verified_at,
       rotated_at = excluded.verified_at,
       updated_at = excluded.updated_at`,
  )
    .bind(
      id,
      guildId,
      channel.id,
      channel.name ?? channel.id,
      verified.webhook.id,
      displayName,
      avatarUrl,
      encryptedToken,
      auth.session.user_id,
      nowIso,
      nowIso,
      nowIso,
    )
    .run();

  const actorLabel = auth.session.global_name ?? auth.session.username;
  await insertAuditEventIdempotent(env.DB, {
    id: crypto.randomUUID(),
    guildId,
    interactionId: null,
    source: 'dashboard',
    action: 'webhook.verify_existing',
    actorUserId: auth.session.user_id,
    actorLabel,
    outcome: 'ok',
    summary: `Verified existing webhook "${displayName}" (${verified.webhook.id}) for #${channel.name ?? channel.id}.`,
    detail: { discordWebhookId: verified.webhook.id, channelId: channel.id },
    createdAt: nowIso,
  });

  const webhooks = await listGuildWebhooks(env.DB, guildId);
  const saved = webhooks.find((w) => w.discordWebhookId === verified.webhook.id);
  return jsonResponse({ webhook: saved, webhooks }, { status: 201 });
}

export async function handleUpdateOrDeleteWebhook(
  request: Request,
  env: Env,
  guildId: string,
  webhookId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  if (!verifySameOrigin(request, env)) return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
  if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  const existing = await getGuildWebhookWithToken(env.DB, guildId, webhookId, env.TOKEN_ENCRYPTION_KEY);
  if (!existing) {
    return errorResponse(404, 'Webhook not found for this server.', 'NOT_FOUND');
  }

  const nowIso = new Date().toISOString();
  const actorLabel = auth.session.global_name ?? auth.session.username;

  if (request.method === 'DELETE') {
    await deleteDiscordWebhookEndpoint(
      env,
      {
        discordWebhookId: existing.record.discordWebhookId,
        managedByIntendant: existing.record.managedByIntendant,
        decryptedToken: existing.decryptedToken,
      },
      fetcher,
    );
    await env.DB.prepare('DELETE FROM guild_webhooks WHERE guild_id = ? AND id = ?')
      .bind(guildId, webhookId)
      .run();
    await insertAuditEventIdempotent(env.DB, {
      id: crypto.randomUUID(),
      guildId,
      interactionId: null,
      source: 'dashboard',
      action: 'webhook.revoke',
      actorUserId: auth.session.user_id,
      actorLabel,
      outcome: 'ok',
      summary: `Removed webhook "${existing.record.name}" (${existing.record.discordWebhookId}) from #${existing.record.channelName}.`,
      detail: { webhookId, discordWebhookId: existing.record.discordWebhookId },
      createdAt: nowIso,
    });
    return jsonResponse({ ok: true, webhooks: await listGuildWebhooks(env.DB, guildId) });
  }

  let body: { name?: unknown; status?: unknown; rotateTokenUrl?: unknown; avatarDataUri?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');
  }

  let nextName = existing.record.name;
  let nextAvatarUrl = existing.record.avatarUrl;
  let nextStatus = existing.record.status;
  let nextEncryptedToken: string | null = null;
  let rotatedAt = existing.record.rotatedAt;

  if (typeof body.name === 'string' && body.name.trim()) {
    const patchRes = await patchDiscordWebhookConfig(
      env,
      {
        discordWebhookId: existing.record.discordWebhookId,
        managedByIntendant: existing.record.managedByIntendant,
        decryptedToken: existing.decryptedToken,
        name: body.name.trim(),
        avatarDataUri: typeof body.avatarDataUri === 'string' ? body.avatarDataUri : undefined,
      },
      fetcher,
    );
    if (!patchRes.ok) return errorResponse(patchRes.status, patchRes.error, 'DISCORD_WEBHOOK_UPDATE_FAILED');
    nextName = patchRes.name;
    if (patchRes.avatarHash) {
      nextAvatarUrl = buildDiscordWebhookAvatarCdnUrl(existing.record.discordWebhookId, patchRes.avatarHash);
    }
  }

  if (body.status === 'active' || body.status === 'disabled') {
    nextStatus = body.status;
  }

  if (typeof body.rotateTokenUrl === 'string' && body.rotateTokenUrl.trim()) {
    const parsed = parseDiscordWebhookUrl(body.rotateTokenUrl);
    if (!parsed || parsed.webhookId !== existing.record.discordWebhookId) {
      return errorResponse(400, 'Replacement token URL must match the same Discord webhook ID.', 'WEBHOOK_ROTATE_MISMATCH');
    }
    const verified = await verifyDiscordWebhookToken(parsed.webhookId, parsed.token, fetcher);
    if (!verified.ok) return errorResponse(verified.status, verified.error, 'WEBHOOK_VERIFICATION_FAILED');
    nextEncryptedToken = await encryptWebhookToken(parsed.token, env.TOKEN_ENCRYPTION_KEY);
    rotatedAt = nowIso;
    nextStatus = 'active';
  }

  await env.DB.prepare(
    `UPDATE guild_webhooks
     SET name = ?,
         avatar_url = ?,
         status = ?,
         encrypted_token = COALESCE(?, encrypted_token),
         rotated_at = ?,
         updated_at = ?
     WHERE guild_id = ? AND id = ?`,
  )
    .bind(nextName, nextAvatarUrl, nextStatus, nextEncryptedToken, rotatedAt, nowIso, guildId, webhookId)
    .run();

  await insertAuditEventIdempotent(env.DB, {
    id: crypto.randomUUID(),
    guildId,
    interactionId: null,
    source: 'dashboard',
    action: 'webhook.update',
    actorUserId: auth.session.user_id,
    actorLabel,
    outcome: 'ok',
    summary: `Updated webhook "${nextName}" (status: ${nextStatus}${nextEncryptedToken ? ', token rotated' : ''}).`,
    detail: { webhookId, discordWebhookId: existing.record.discordWebhookId, status: nextStatus },
    createdAt: nowIso,
  });

  const webhooks = await listGuildWebhooks(env.DB, guildId);
  return jsonResponse({ webhook: webhooks.find((w) => w.id === webhookId), webhooks });
}

export async function handleSenderProfiles(
  request: Request,
  env: Env,
  guildId: string,
  profileId: string | null,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  if (!verifySameOrigin(request, env)) return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
  if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  if (request.method === 'DELETE' && profileId) {
    await env.DB.prepare('DELETE FROM sender_profiles WHERE guild_id = ? AND id = ?')
      .bind(guildId, profileId)
      .run();
    return jsonResponse({ ok: true, senderProfiles: await listSenderProfiles(env.DB, guildId) });
  }

  let body: { id?: unknown; name?: unknown; avatarUrl?: unknown; defaultWebhookId?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) return errorResponse(400, 'Invalid sender profile.', 'INVALID_SENDER_PROFILE');
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
  if (!name) return errorResponse(400, 'Sender display name is required.', 'INVALID_SENDER_NAME');

  let avatarUrl: string | null = null;
  if (typeof body.avatarUrl === 'string' && body.avatarUrl.trim()) {
    const urlCheck = validateOutboundUrl(body.avatarUrl, { allowHttp: false, blockSvg: true });
    if (!urlCheck.ok) return errorResponse(400, urlCheck.error, 'INVALID_ASSET_URL');
    avatarUrl = urlCheck.url.toString();
  }

  const defaultWebhook = body.defaultWebhookId;
  if (defaultWebhook != null && (typeof defaultWebhook !== 'string' || !defaultWebhook.trim() || defaultWebhook.length > 120)) {
    return errorResponse(400, 'Choose a webhook in this server or leave it unset.', 'INVALID_DEFAULT_WEBHOOK');
  }
  const defaultWebhookId = typeof defaultWebhook === 'string' ? defaultWebhook.trim() : null;
  const nowIso = new Date().toISOString();
  await ensureGuildParentRow(env.DB, guildId, authz.guild.name, authz.guild.icon, nowIso);
  const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : `sp_${crypto.randomUUID()}`;

  // Check webhook ownership in the write, so deletion or a tenant mismatch
  // cannot leave a newly saved sender with an unusable default.
  const saved = await env.DB.prepare(
    `INSERT INTO sender_profiles (
       id, guild_id, name, avatar_url, default_webhook_id,
       created_by_user_id, updated_by_user_id, created_at, updated_at
     )
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
     WHERE ? IS NULL OR EXISTS (SELECT 1 FROM guild_webhooks WHERE guild_id = ? AND id = ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       avatar_url = excluded.avatar_url,
       default_webhook_id = excluded.default_webhook_id,
       updated_by_user_id = excluded.updated_by_user_id,
       updated_at = excluded.updated_at
     WHERE sender_profiles.guild_id = excluded.guild_id`,
  )
    .bind(id, guildId, name, avatarUrl, defaultWebhookId, auth.session.user_id,
      auth.session.user_id, nowIso, nowIso, defaultWebhookId, guildId, defaultWebhookId)
    .run();
  if (saved.meta.changes !== 1) {
    return errorResponse(409, 'Refresh sender identities and choose a webhook in this server.', 'SENDER_PROFILE_NOT_SAVED');
  }

  const profiles = await listSenderProfiles(env.DB, guildId);
  return jsonResponse({ profile: profiles.find((p) => p.id === id), senderProfiles: profiles }, { status: 201 });
}

export async function handleGuildMediaUploadOrDelete(
  request: Request,
  env: Env,
  guildId: string,
  assetId: string | null,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  if (!verifySameOrigin(request, env)) return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
  if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  const appOrigin = resolveWorkerAppOrigin(request.url, env);
  if (request.method === 'DELETE' && assetId) {
    await env.DB.prepare('DELETE FROM guild_media_assets WHERE guild_id = ? AND id = ?')
      .bind(guildId, assetId)
      .run();
    return jsonResponse({ ok: true, mediaAssets: await listGuildMediaAssets(env.DB, guildId, appOrigin) });
  }

  let body: {
    name?: unknown;
    kind?: unknown;
    sourceType?: unknown;
    externalUrl?: unknown;
    dataUri?: unknown;
    cardConfig?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');
  }

  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
  const kind =
    typeof body.kind === 'string' && VALID_MEDIA_KINDS.has(body.kind as GuildMediaAssetKind)
      ? (body.kind as GuildMediaAssetKind)
      : 'attachment';
  const sourceType =
    body.sourceType === 'external_url' || body.sourceType === 'generated_card'
      ? body.sourceType
      : 'uploaded';

  if (!name) return errorResponse(400, 'Asset name is required.', 'INVALID_MEDIA_NAME');

  let externalUrl: string | null = null;
  let contentType: string | null = null;
  let byteSize: number | null = null;
  let width: number | null = null;
  let height: number | null = null;
  let dataBase64: string | null = null;
  let publicToken: string | null = null;

  if (sourceType === 'external_url') {
    const raw = typeof body.externalUrl === 'string' ? body.externalUrl.trim() : '';
    const check = validateOutboundUrl(raw, { allowHttp: false, blockSvg: true });
    if (!check.ok) return errorResponse(400, check.error, 'INVALID_ASSET_URL');
    externalUrl = check.url.toString();
  } else {
    const rawData = typeof body.dataUri === 'string' ? body.dataUri : '';
    const inspected = inspectUploadedImageData(rawData);
    if (!inspected.ok) return errorResponse(400, inspected.error, 'INVALID_MEDIA');
    contentType = inspected.image.contentType;
    byteSize = inspected.image.byteSize;
    width = inspected.image.width;
    height = inspected.image.height;
    dataBase64 = inspected.image.base64;
    publicToken = crypto.randomUUID().replace(/-/g, '');
  }

  const nowIso = new Date().toISOString();
  await ensureGuildParentRow(env.DB, guildId, authz.guild.name, authz.guild.icon, nowIso);
  const id = `med_${crypto.randomUUID()}`;
  const cardConfigJson = body.cardConfig ? JSON.stringify(body.cardConfig) : null;

  await env.DB.prepare(
    `INSERT INTO guild_media_assets (
       id, guild_id, name, kind, source_type, external_url,
       content_type, byte_size, width, height, data_base64,
       public_token, card_config_json, created_by_user_id, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      guildId,
      name,
      kind,
      sourceType,
      externalUrl,
      contentType,
      byteSize,
      width,
      height,
      dataBase64,
      publicToken,
      cardConfigJson,
      auth.session.user_id,
      nowIso,
    )
    .run();

  const createdAsset = mapMediaRowToPublic(
    {
      id,
      guild_id: guildId,
      name,
      kind,
      source_type: sourceType,
      external_url: externalUrl,
      content_type: contentType,
      byte_size: byteSize,
      width,
      height,
      data_base64: null,
      public_token: publicToken,
      card_config_json: cardConfigJson,
      created_by_user_id: auth.session.user_id,
      created_at: nowIso,
    },
    appOrigin,
  );

  return jsonResponse(
    { asset: createdAsset, mediaAssets: await listGuildMediaAssets(env.DB, guildId, appOrigin) },
    { status: 201 },
  );
}

export async function handleServeGuildMediaContent(
  request: Request,
  env: Env,
  params: { guildId?: string; assetId: string; publicToken?: string },
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (params.guildId) {
    if (!isValidSnowflake(params.guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
    const auth = await resolveAuthenticatedSession(request, env);
    if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
    const authz = await authorizeGuildLive(auth, env, params.guildId, fetcher);
    if (!authz.ok) return authz.response;

    const row = await env.DB.prepare(
      `SELECT content_type, data_base64 FROM guild_media_assets WHERE guild_id = ? AND id = ?`,
    )
      .bind(params.guildId, params.assetId)
      .first<{ content_type: string | null; data_base64: string | null }>();
    if (!row || !row.data_base64) return errorResponse(404, 'Media asset not found.', 'NOT_FOUND');
    const bytes = base64ToUint8Array(row.data_base64);
    return new Response(bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': row.content_type ?? 'image/png',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=3600',
      },
    });
  }

  if (!params.publicToken) {
    return errorResponse(403, 'Missing public media token.', 'FORBIDDEN');
  }
  const row = await env.DB.prepare(
    `SELECT content_type, data_base64 FROM guild_media_assets WHERE id = ? AND public_token = ?`,
  )
    .bind(params.assetId, params.publicToken)
    .first<{ content_type: string | null; data_base64: string | null }>();
  if (!row || !row.data_base64) return errorResponse(404, 'Media asset not found.', 'NOT_FOUND');

  const bytes = base64ToUint8Array(row.data_base64);
  return new Response(bytes as unknown as BodyInit, {
    status: 200,
    headers: {
      'Content-Type': row.content_type ?? 'image/png',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=86400',
    },
  });
}
