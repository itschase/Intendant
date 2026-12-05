import type { YouTubeUploadSendInput } from '../../shared/types';
import { eventForPastYouTubeUpload, getYouTubeRecentUploads } from '../lib/youtube-uploads';
import { readSocialAlertMessage, socialMessagePreset } from '../../shared/social-alert-message';
import { prepareSocialAlertMessage, saveSocialMessageSnapshot } from '../lib/social-message-store';
import type {
  PublishSenderMode,
  SocialProviderId,
  SocialWorkspaceResponse,
} from '../../shared/types';
import { getAuthorizedGuildRecord, insertAuditEventIdempotent } from '../lib/db';
import {
  fetchDiscordGuildLiveContext,
  fetchGuildActiveThreads,
  inspectBotInstallation,
  type FetchLike,
} from '../lib/discord-api';
import {
  ensureGuildParentRow,
  getGuildTemplateAndRevision,
  listGuildWebhooks,
  listSenderProfiles,
} from '../lib/embeds-store';
import {
  errorResponse,
  isConfiguredValue,
  isValidSnowflake,
  jsonResponse,
  verifyCsrfHeader,
  verifySameOrigin,
} from '../lib/http';
import {
  buildDestinationChannelsForViewer,
  deletePublishedDiscordMessage,
  resolveWorkerAppOrigin,
} from '../lib/publisher';
import { canViewerSeeChannel, parseRawBits } from '../lib/roles';
import {
  dispatchNormalizedSocialEvent,
  getSocialProviderCapabilities,
  listGuildSocialDeliveries,
  listGuildSocialRules,
  type NormalizedSocialEvent,
  parseYouTubeAtomNotification,
  pollSocialSourceNow,
  type RawSocialSourceRow,
  resolveSocialSourceInput,
  verifyTwitchEventSubRequest,
  verifyYouTubeHubSignature,
} from '../lib/social-providers';
import type { DiscordPartialGuild, Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

const VALID_PROVIDERS = new Set<SocialProviderId>([
  'twitch',
  'youtube',
  'rss',
  'kick',
  'github',
  'bluesky',
]);
const VALID_SENDER_MODES = new Set<PublishSenderMode>(['bot', 'managed_webhook', 'existing_webhook']);

async function checkSocialDestination(
  env: Env,
  guildId: string,
  viewerUserId: string,
  viewerGuild: DiscordPartialGuild,
  channelId: string,
  fetcher: FetchLike,
): Promise<Response | null> {
  const context = await fetchDiscordGuildLiveContext(env, guildId, viewerUserId, viewerGuild, fetcher);
  if (!context.guild || !context.channels) {
    return errorResponse(503, 'Could not verify the destination with Discord.', 'DISCORD_API_UNAVAILABLE');
  }
  const channel = context.channels.find((entry) => entry.id === channelId && (entry.type === 0 || entry.type === 5));
  if (!channel || !canViewerSeeChannel({
    channel,
    guild: context.guild,
    viewerUserId,
    viewerMember: context.viewerMember,
    viewerIsOwnerFromOAuth: viewerGuild.owner,
    viewerGuildPermsFromOAuth: parseRawBits(viewerGuild.permissions),
  })) {
    return errorResponse(403, 'Choose a Discord channel you can view on this server.', 'CHANNEL_ACCESS_DENIED');
  }
  return null;
}

async function buildSocialWorkspace(params: {
  request: Request;
  env: Env;
  guildId: string;
  viewerUserId: string;
  viewerGuild: import('../types').DiscordPartialGuild;
  authorityReason: import('../../shared/types').UserAuthorityReason;
  fetcher: FetchLike;
}): Promise<SocialWorkspaceResponse> {
  const { env, guildId, viewerUserId, viewerGuild, fetcher } = params;
  const [
    storedGuild,
    botAccess,
    context,
    threads,
    rules,
    deliveries,
    webhooks,
    senderProfiles,
  ] = await Promise.all([
    getAuthorizedGuildRecord(env.DB, guildId),
    inspectBotInstallation(env, guildId, fetcher),
    fetchDiscordGuildLiveContext(env, guildId, viewerUserId, viewerGuild, fetcher),
    fetchGuildActiveThreads(env, guildId, fetcher),
    listGuildSocialRules(env.DB, guildId),
    listGuildSocialDeliveries(env.DB, guildId),
    listGuildWebhooks(env.DB, guildId),
    listSenderProfiles(env.DB, guildId),
  ]);

  let availableChannels: SocialWorkspaceResponse['availableChannels'] = [];
  let channelsStatus: SocialWorkspaceResponse['channelsStatus'] = 'unavailable';
  let channelsNote = context.statusMessage;
  const roles: SocialWorkspaceResponse['roles'] = [];

  if (context.status === 'not_installed') {
    channelsStatus = 'not_installed';
    channelsNote = 'Intendant is not installed on this server yet.';
  } else if (context.status === 'ok' && context.guild && context.channels) {
    availableChannels = buildDestinationChannelsForViewer({
      guild: context.guild,
      botMember: context.botMember,
      channels: context.channels,
      threads,
      viewerUserId,
      viewerGuild,
      viewerMember: context.viewerMember,
    });
    channelsStatus = 'available';
    channelsNote = `Showing ${availableChannels.length} channels & active threads visible to your Discord account.`;
    for (const r of context.guild.roles) {
      if (r.id === guildId) continue;
      roles.push({
        id: r.id,
        name: r.name,
        colorHex: r.color ? `#${r.color.toString(16).padStart(6, '0')}` : null,
        position: r.position,
      });
    }
    roles.sort((a, b) => b.position - a.position);
  }

  return {
    guild: {
      id: guildId,
      name: context.guild?.name ?? storedGuild?.name ?? viewerGuild.name,
      iconHash: context.guild?.icon ?? storedGuild?.icon_hash ?? viewerGuild.icon,
      bannerHash: context.guild?.banner ?? storedGuild?.banner_hash ?? viewerGuild.banner ?? null,
      splashHash: context.guild?.splash ?? storedGuild?.splash_hash ?? viewerGuild.splash ?? null,
      authorityReason: params.authorityReason,
      installationStatus: botAccess.installationStatus,
      diagnosticStatus: botAccess.diagnosticStatus,
      diagnosticsEnabled: storedGuild?.diagnostics_enabled !== 0,
      lastDiagnosticAt: storedGuild?.last_diagnostic_at ?? null,
      lastSuccessfulCheckAt: storedGuild?.last_successful_diagnostic_at ?? null,
    },
    capabilities: getSocialProviderCapabilities(env),
    rules,
    deliveries,
    templates: [],
    webhooks,
    senderProfiles,
    availableChannels,
    channelsStatus,
    channelsNote,
    roles,
  };
}

export async function handleGetSocialWorkspace(
  request: Request,
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  const workspace = await buildSocialWorkspace({
    request,
    env,
    guildId,
    viewerUserId: auth.session.user_id,
    viewerGuild: authz.guild,
    authorityReason: authz.reason,
    fetcher,
  });
  return jsonResponse(workspace);
}

export async function handleCreateSocialRule(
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

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');
  }

  const provider =
    typeof body.provider === 'string' && VALID_PROVIDERS.has(body.provider as SocialProviderId)
      ? (body.provider as SocialProviderId)
      : null;
  if (!provider) return errorResponse(400, 'Unsupported social provider.', 'INVALID_PROVIDER');

  const sourceInput = typeof body.sourceInput === 'string' ? body.sourceInput : '';
  const resolved = await resolveSocialSourceInput(provider, sourceInput, fetcher);
  if (!resolved.ok) return errorResponse(resolved.retryable ? 503 : 400, resolved.error, resolved.retryable ? 'SOCIAL_LOOKUP_UNAVAILABLE' : 'INVALID_SOCIAL_SOURCE');

  const channelId = typeof body.channelId === 'string' ? body.channelId.trim() : '';
  const channelName = typeof body.channelName === 'string' ? body.channelName.trim().slice(0, 64) : channelId;
  const templateId = typeof body.templateId === 'string' ? body.templateId.trim() : '';
  const senderMode =
    typeof body.senderMode === 'string' && VALID_SENDER_MODES.has(body.senderMode as PublishSenderMode)
      ? (body.senderMode as PublishSenderMode)
      : 'bot';
  if (!isValidSnowflake(channelId)) {
    return errorResponse(400, 'Select a valid destination channel.', 'INVALID_RULE_CONFIG');
  }
  const destinationError = await checkSocialDestination(env, guildId, auth.session.user_id, authz.guild, channelId, fetcher);
  if (destinationError) return destinationError;

  // Older clients can copy a manual revision, but the rule never follows it.
  const legacy = templateId && body.message === undefined
    ? (await getGuildTemplateAndRevision(env.DB, guildId, templateId,
        typeof body.revisionId === 'string' ? body.revisionId : null))?.revision
    : undefined;
  if (templateId && body.message === undefined && !legacy) {
    return errorResponse(400, 'That message revision is not available.', 'REVISION_NOT_FOUND');
  }
  const message = body.message === undefined ? socialMessagePreset(provider) : readSocialAlertMessage(body.message);
  if (!message) return errorResponse(400, 'Enter an alert title and a valid accent color.', 'INVALID_ALERT_MESSAGE');
  const prepared = prepareSocialAlertMessage(message, provider);
  if (!legacy && prepared.error) return errorResponse(400, prepared.error, 'INVALID_ALERT_MESSAGE');

  const rawRoles = Array.isArray(body.allowRoleMentions)
    ? body.allowRoleMentions.filter((r): r is string => typeof r === 'string')
    : [];
  if (rawRoles.includes(guildId)) {
    return errorResponse(400, 'Broad @everyone mentions are blocked on social alerts.', 'UNSAFE_MENTIONS_BLOCKED');
  }
  const safeRoles = rawRoles.filter((id) => isValidSnowflake(id) && id !== guildId);

  const capabilities = getSocialProviderCapabilities(env);
  const cap = capabilities.find((c) => c.provider === provider)!;
  const initialSourceStatus = cap.ready ? 'pending' : 'setup_required';
  const nowIso = new Date().toISOString();

  await ensureGuildParentRow(env.DB, guildId, authz.guild.name, authz.guild.icon, nowIso);

  const sourceId = `src_${crypto.randomUUID()}`;
  await env.DB.prepare(
    `INSERT INTO social_sources (
       id, provider, external_id, handle, display_name, canonical_url,
       subscription_status, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(provider, external_id) DO UPDATE SET
       handle = CASE WHEN excluded.provider = 'youtube' AND excluded.handle <> excluded.external_id THEN excluded.handle ELSE social_sources.handle END,
       display_name = CASE WHEN excluded.provider = 'youtube' AND excluded.display_name <> excluded.external_id THEN excluded.display_name ELSE social_sources.display_name END,
       updated_at = excluded.updated_at`,
  )
    .bind(
      sourceId,
      provider,
      resolved.externalId,
      resolved.handle,
      resolved.displayName,
      resolved.canonicalUrl,
      initialSourceStatus,
      nowIso,
      nowIso,
    )
    .run();

  const savedSource = await env.DB.prepare(
    `SELECT * FROM social_sources WHERE provider = ? AND external_id = ?`,
  )
    .bind(provider, resolved.externalId)
    .first<RawSocialSourceRow>();

  const ruleId = `srule_${crypto.randomUUID()}`;
  const snapshot = await saveSocialMessageSnapshot(env.DB, {
    guildId, ruleId, draft: legacy?.payload ?? prepared.draft, vars: legacy?.sampleVars ?? prepared.vars,
    mode: legacy?.messageMode ?? 'components_v2', actorId: auth.session.user_id, now: nowIso,
  });
  const name =
    typeof body.name === 'string' && body.name.trim()
      ? body.name.trim().slice(0, 80)
      : `${cap.label}: ${resolved.displayName}`;
  const eventTypes = Array.isArray(body.eventTypes)
    ? body.eventTypes.filter((t): t is string => typeof t === 'string')
    : [cap.eventTypes[0]?.id ?? 'post'];
  const keywords = Array.isArray(body.keywordFilters)
    ? body.keywordFilters.filter((k): k is string => typeof k === 'string' && k.trim().length > 0).slice(0, 12)
    : [];
  const cooldownSeconds =
    typeof body.cooldownSeconds === 'number' && Number.isFinite(body.cooldownSeconds)
      ? Math.min(Math.max(Math.round(body.cooldownSeconds), 0), 86400)
      : 300;

  await env.DB.prepare(
    `INSERT INTO social_alert_rules (
       id, guild_id, source_id, provider, name, enabled, event_types_json,
       channel_id, channel_name, thread_id, template_id, revision_id,
       sender_mode, webhook_id, sender_profile_id, sender_name_override,
       sender_avatar_override, allow_role_mentions_json, author_filter,
       keyword_filters_json, cooldown_seconds, offline_edit_enabled,
       created_by_user_id, updated_by_user_id, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      ruleId,
      guildId,
      savedSource!.id,
      provider,
      name,
      JSON.stringify(eventTypes),
      channelId,
      channelName.replace(/^#/, ''),
      typeof body.threadId === 'string' && isValidSnowflake(body.threadId) ? body.threadId : null,
      snapshot.templateId,
      snapshot.revisionId,
      senderMode,
      typeof body.webhookId === 'string' ? body.webhookId : null,
      typeof body.senderProfileId === 'string' ? body.senderProfileId : null,
      typeof body.senderNameOverride === 'string' && body.senderNameOverride.trim()
        ? body.senderNameOverride.trim().slice(0, 80)
        : null,
      typeof body.senderAvatarOverride === 'string' && body.senderAvatarOverride.trim()
        ? body.senderAvatarOverride.trim()
        : null,
      JSON.stringify(safeRoles),
      typeof body.authorFilter === 'string' && body.authorFilter.trim()
        ? body.authorFilter.trim().slice(0, 80)
        : null,
      JSON.stringify(keywords),
      cooldownSeconds,
      body.offlineEditEnabled === true ? 1 : 0,
      auth.session.user_id,
      auth.session.user_id,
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
    action: 'social.rule_create',
    actorUserId: auth.session.user_id,
    actorLabel,
    outcome: 'ok',
    summary: `Connected ${cap.label} source "${resolved.displayName}" to #${channelName.replace(/^#/, '')}.`,
    detail: { ruleId, provider, sourceId: savedSource!.id, channelId },
    createdAt: nowIso,
  });

  const rules = await listGuildSocialRules(env.DB, guildId);
  return jsonResponse({ rule: rules.find((r) => r.id === ruleId), rules }, { status: 201 });
}

export async function handleUpdateOrDeleteSocialRule(
  request: Request,
  env: Env,
  guildId: string,
  ruleId: string,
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

  const existing = await env.DB.prepare(
    `SELECT * FROM social_alert_rules WHERE guild_id = ? AND id = ?`,
  )
    .bind(guildId, ruleId)
    .first<{
      id: string;
      provider: SocialProviderId;
      name: string;
      enabled: number;
      channel_id: string;
      channel_name: string;
      thread_id: string | null;
      template_id: string;
      revision_id: string;
      sender_mode: PublishSenderMode;
      webhook_id: string | null;
      sender_profile_id: string | null;
      cooldown_seconds: number;
      offline_edit_enabled: number;
      author_filter: string | null;
      keyword_filters_json: string;
      allow_role_mentions_json: string;
    }>();
  if (!existing) return errorResponse(404, 'Social alert rule not found.', 'NOT_FOUND');

  const nowIso = new Date().toISOString();
  const actorLabel = auth.session.global_name ?? auth.session.username;

  if (request.method === 'DELETE') {
    await env.DB.prepare('DELETE FROM social_alert_rules WHERE guild_id = ? AND id = ?')
      .bind(guildId, ruleId)
      .run();
    await insertAuditEventIdempotent(env.DB, {
      id: crypto.randomUUID(),
      guildId,
      interactionId: null,
      source: 'dashboard',
      action: 'social.rule_delete',
      actorUserId: auth.session.user_id,
      actorLabel,
      outcome: 'ok',
      summary: `Deleted social alert rule "${existing.name}".`,
      detail: { ruleId },
      createdAt: nowIso,
    });
    return jsonResponse({ ok: true, rules: await listGuildSocialRules(env.DB, guildId) });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');
  }

  const nextEnabled = typeof body.enabled === 'boolean' ? (body.enabled ? 1 : 0) : existing.enabled;
  const nextName = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : existing.name;
  if (body.channelId !== undefined && (typeof body.channelId !== 'string' || !isValidSnowflake(body.channelId))) {
    return errorResponse(400, 'Choose a valid destination channel.', 'INVALID_RULE_CONFIG');
  }
  const nextChannelId = typeof body.channelId === 'string' && isValidSnowflake(body.channelId) ? body.channelId : existing.channel_id;
  if (nextChannelId !== existing.channel_id || (nextEnabled && !existing.enabled)) {
    const destinationError = await checkSocialDestination(env, guildId, auth.session.user_id, authz.guild, nextChannelId, fetcher);
    if (destinationError) return destinationError;
  }
  const nextChannelName = typeof body.channelName === 'string' && body.channelName.trim() ? body.channelName.trim().slice(0, 64).replace(/^#/, '') : existing.channel_name;
  let nextTemplateId = existing.template_id;
  let nextRevisionId = existing.revision_id;
  if (body.message !== undefined) {
    const message = readSocialAlertMessage(body.message);
    if (!message) return errorResponse(400, 'Enter an alert title and a valid accent color.', 'INVALID_ALERT_MESSAGE');
    const prepared = prepareSocialAlertMessage(message, existing.provider);
    if (prepared.error) return errorResponse(400, prepared.error, 'INVALID_ALERT_MESSAGE');
    const snapshot = await saveSocialMessageSnapshot(env.DB, {
      guildId, ruleId, draft: prepared.draft, vars: prepared.vars, mode: 'components_v2',
      actorId: auth.session.user_id, now: nowIso,
    });
    nextTemplateId = snapshot.templateId;
    nextRevisionId = snapshot.revisionId;
  }
  const nextSenderMode =
    typeof body.senderMode === 'string' && VALID_SENDER_MODES.has(body.senderMode as PublishSenderMode)
      ? (body.senderMode as PublishSenderMode)
      : existing.sender_mode;
  const channelChanged = nextChannelId !== existing.channel_id;
  const nextWebhookId = body.webhookId === undefined ? existing.webhook_id : typeof body.webhookId === 'string' ? body.webhookId : null;
  if (nextSenderMode !== 'bot' && (channelChanged || nextWebhookId !== existing.webhook_id || nextSenderMode !== existing.sender_mode)) {
    const hooks = await listGuildWebhooks(env.DB, guildId);
    if (!hooks.some((hook) => hook.id === nextWebhookId && hook.status === 'active' &&
      hook.channelId === nextChannelId && hook.managedByIntendant === (nextSenderMode === 'managed_webhook'))) {
      return errorResponse(400, 'Choose an active webhook for the new channel or send as Intendant.', 'INVALID_RULE_WEBHOOK');
    }
  }
  const nextCooldown =
    typeof body.cooldownSeconds === 'number' && Number.isFinite(body.cooldownSeconds)
      ? Math.min(Math.max(Math.round(body.cooldownSeconds), 0), 86400)
      : existing.cooldown_seconds;
  const nextOfflineEdit =
    typeof body.offlineEditEnabled === 'boolean'
      ? (body.offlineEditEnabled ? 1 : 0)
      : existing.offline_edit_enabled;

  await env.DB.prepare(
    `UPDATE social_alert_rules
     SET name = ?, enabled = ?, channel_id = ?, channel_name = ?,
         thread_id = CASE WHEN ? THEN NULL ELSE thread_id END,
         last_live_publication_id = CASE WHEN ? THEN NULL ELSE last_live_publication_id END,
         template_id = ?, revision_id = ?, sender_mode = ?,
         webhook_id = ?, sender_profile_id = ?, cooldown_seconds = ?,
         offline_edit_enabled = ?, author_filter = ?, keyword_filters_json = ?,
         allow_role_mentions_json = ?, updated_by_user_id = ?, updated_at = ?
     WHERE guild_id = ? AND id = ?`,
  )
    .bind(
      nextName,
      nextEnabled,
      nextChannelId,
      nextChannelName,
      channelChanged ? 1 : 0,
      channelChanged ? 1 : 0,
      nextTemplateId,
      nextRevisionId,
      nextSenderMode,
      nextSenderMode === 'bot' ? null : nextWebhookId,
      Object.prototype.hasOwnProperty.call(body, 'senderProfileId')
        ? (typeof body.senderProfileId === 'string' ? body.senderProfileId : null)
        : existing.sender_profile_id,
      nextCooldown,
      nextOfflineEdit,
      Object.prototype.hasOwnProperty.call(body, 'authorFilter')
        ? (typeof body.authorFilter === 'string' && body.authorFilter.trim() ? body.authorFilter.trim().slice(0, 80) : null)
        : existing.author_filter,
      Array.isArray(body.keywordFilters)
        ? JSON.stringify(body.keywordFilters.filter((k): k is string => typeof k === 'string' && k.trim().length > 0))
        : existing.keyword_filters_json,
      Array.isArray(body.allowRoleMentions)
        ? JSON.stringify(body.allowRoleMentions.filter((r): r is string => typeof r === 'string' && isValidSnowflake(r) && r !== guildId))
        : existing.allow_role_mentions_json,
      auth.session.user_id,
      nowIso,
      guildId,
      ruleId,
    )
    .run();

  const rules = await listGuildSocialRules(env.DB, guildId);
  return jsonResponse({ rule: rules.find((r) => r.id === ruleId), rules });
}

export async function handleTestOrCheckSocialRule(
  request: Request,
  env: Env,
  guildId: string,
  ruleId: string,
  mode: 'test' | 'check',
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

  const rules = await listGuildSocialRules(env.DB, guildId);
  const rule = rules.find((r) => r.id === ruleId);
  if (!rule) return errorResponse(404, 'Social alert rule not found.', 'NOT_FOUND');

  const appOrigin = resolveWorkerAppOrigin(request.url, env);
  if (mode === 'check') {
    const srcRow = await env.DB.prepare('SELECT * FROM social_sources WHERE id = ?')
      .bind(rule.sourceId)
      .first<RawSocialSourceRow>();
    if (!srcRow) return errorResponse(404, 'Source record not found.', 'NOT_FOUND');
    const pollOut = await pollSocialSourceNow({ env, source: srcRow, fetcher, appOrigin });
    return jsonResponse({
      ...pollOut,
      rules: await listGuildSocialRules(env.DB, guildId),
      deliveries: await listGuildSocialDeliveries(env.DB, guildId),
    });
  }

  const nowIso = new Date().toISOString();
  const latestUpload = rule.provider === 'youtube' ? (await getYouTubeRecentUploads(rule.source.externalId, fetcher))?.[0] : undefined;
  const syntheticEvent: NormalizedSocialEvent = latestUpload
    ? eventForPastYouTubeUpload(latestUpload, rule.source.externalId, rule.source.handle)
    : {
    provider: rule.provider,
    externalSourceId: rule.source.externalId,
    sourceHandle: rule.source.handle,
    externalEventId: `test_${Date.now()}`,
    dedupeKey: `test:${rule.id}:${Date.now()}`,
    eventType: rule.eventTypes[0] ?? 'post',
    title: `Test alert for ${rule.source.displayName}`,
    summary: `Sample ${rule.provider} event triggered by ${auth.session.global_name ?? auth.session.username}.`,
    category: rule.provider === 'twitch' ? 'Just Chatting' : 'Creator Activity',
    authorName: rule.source.displayName,
    authorAvatarUrl: '',
    url: rule.source.canonicalUrl,
    thumbnailUrl: '',
    imageUrl: '',
    occurredAt: nowIso,
  };

  const out = await dispatchNormalizedSocialEvent({
    env,
    fetcher,
    appOrigin,
    sourceId: rule.sourceId,
    event: syntheticEvent,
    isTest: true,
    targetRuleId: rule.id,
  });

  const first = out.results[0];
  return jsonResponse({
    ok: first?.status === 'sent',
    result: first ?? null,
    rules: await listGuildSocialRules(env.DB, guildId),
    deliveries: await listGuildSocialDeliveries(env.DB, guildId),
  });
}

export async function handleDeleteSocialDeliveryMessage(
  request: Request, env: Env, guildId: string, deliveryId: string, fetcher: FetchLike = fetch,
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
  const publication = await env.DB.prepare(
    "SELECT p.id, p.channel_id, p.status FROM social_alert_deliveries d " +
    "JOIN embed_publications p ON p.id = d.publication_id AND p.guild_id = d.guild_id " +
    "WHERE d.guild_id = ? AND d.id = ? AND p.discord_message_id IS NOT NULL AND p.status IN ('sent','edited','deleted')",
  ).bind(guildId, deliveryId).first<{ id: string; channel_id: string; status: string }>();
  if (!publication) return errorResponse(404, 'Social alert message not found.', 'NOT_FOUND');
  if (publication.status !== 'deleted') {
    const denied = await checkSocialDestination(env, guildId, auth.session.user_id, authz.guild, publication.channel_id, fetcher);
    if (denied) return denied;
    const result = await deletePublishedDiscordMessage({
      env, fetcher, guildId, publicationId: publication.id,
      actorUserId: auth.session.user_id, actorLabel: auth.session.global_name ?? auth.session.username,
    });
    if (!result.ok) return errorResponse(result.status, result.error, result.code);
  }
  return jsonResponse({ ok: true, deliveries: await listGuildSocialDeliveries(env.DB, guildId) });
}

export async function handleYouTubeUploads(
  request: Request, env: Env, guildId: string, ruleId: string, fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  if (request.method === 'POST') {
    if (!verifySameOrigin(request, env)) return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
    if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
      return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
    }
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;
  const rule = (await listGuildSocialRules(env.DB, guildId)).find((candidate) => candidate.id === ruleId);
  if (!rule || rule.provider !== 'youtube') return errorResponse(404, 'YouTube alert rule not found.', 'NOT_FOUND');

  let input: Partial<YouTubeUploadSendInput> | undefined;
  if (request.method === 'POST') {
    try { input = await request.json() as Partial<YouTubeUploadSendInput>; }
    catch { return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON'); }
    if (!input || !['test', 'post'].includes(input.mode ?? '') || typeof input.videoId !== 'string' ||
        !/^[A-Za-z0-9_-]{11}$/.test(input.videoId)) {
      return errorResponse(400, 'Choose a video and select test or post.', 'INVALID_UPLOAD_SELECTION');
    }
    if (input.resendId !== undefined && (input.mode !== 'post' || typeof input.resendId !== 'string' ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(input.resendId))) {
      return errorResponse(400, 'Invalid resend confirmation.', 'INVALID_RESEND');
    }
    if (input.expectedChannelId !== rule.channelId) {
      return errorResponse(409, 'The alert destination changed. Reopen recent uploads to review the new channel.', 'ALERT_DESTINATION_CHANGED');
    }
    const destinationDenied = await checkSocialDestination(env, guildId, auth.session.user_id, authz.guild, rule.channelId, fetcher);
    if (destinationDenied) return destinationDenied;
  }
  const videos = await getYouTubeRecentUploads(rule.source.externalId, fetcher);
  if (!videos) return errorResponse(503, 'YouTube’s public feed is unavailable right now. Try again shortly.', 'YOUTUBE_FEED_UNAVAILABLE');

  if (!input) {
    if (videos.length) {
      const keys = videos.map((video) => 'social:' + rule.id + ':youtube:upload:' + video.id);
      const posted = await env.DB.prepare(
        'SELECT idempotency_key FROM embed_publications WHERE guild_id = ? AND status IN (\'sent\', \'edited\', \'deleted\') AND idempotency_key IN (' +
        keys.map(() => '?').join(',') + ')',
      ).bind(guildId, ...keys).all<{ idempotency_key: string }>();
      const seen = new Set(posted.results.map((row) => row.idempotency_key));
      videos.forEach((video, i) => { video.alreadyPosted = seen.has(keys[i]); });
    }
    return jsonResponse({ videos, channelId: rule.channelId, channelName: rule.channelName, roleCount: rule.allowRoleMentions.length });
  }
  const video = videos.find((option) => option.id === input.videoId);
  if (!video) return errorResponse(404, 'That video is no longer in this channel’s recent public feed.', 'VIDEO_NOT_IN_FEED');
  const event = eventForPastYouTubeUpload(video, rule.source.externalId, rule.source.handle);
  if (input.resendId) {
    const priorPost = await env.DB.prepare(
      "SELECT id FROM embed_publications WHERE guild_id = ? AND idempotency_key = ? AND status IN ('sent','edited','deleted')",
    ).bind(guildId, 'social:' + rule.id + ':' + event.dedupeKey).first();
    if (!priorPost) return errorResponse(409, 'This video has not been posted yet. Use Post video first.', 'UPLOAD_NOT_PREVIOUSLY_POSTED');
  }
  const previous = input.replacePrevious === true && (input.mode === 'test' || input.resendId)
    ? await env.DB.prepare(
      "SELECT p.id FROM social_alert_deliveries d " +
      "JOIN embed_publications p ON p.id = d.publication_id AND p.guild_id = d.guild_id " +
      "JOIN social_provider_events e ON e.id = d.provider_event_id " +
      "WHERE d.guild_id = ? AND d.rule_id = ? AND e.source_id = ? AND e.external_event_id = ? " +
      "AND p.channel_id = ? AND p.thread_id IS ? AND p.is_test = ? AND p.discord_message_id IS NOT NULL " +
      "AND p.status IN ('sent','edited') ORDER BY d.created_at DESC, d.rowid DESC LIMIT 1",
    ).bind(guildId, rule.id, rule.sourceId, event.externalEventId, rule.channelId, rule.threadId, input.mode === 'test' ? 1 : 0)
      .first<{ id: string }>() : null;
  const result = await dispatchNormalizedSocialEvent({
    env, fetcher, appOrigin: resolveWorkerAppOrigin(request.url, env), sourceId: rule.sourceId,
    event,
    isTest: input.mode === 'test', targetRuleId: rule.id,
    manualPost: input.mode === 'post' ? { resendId: input.resendId, pingRoles: input.pingRoles === true, actorLabel: auth.session.global_name ?? auth.session.username } : undefined,
  });
  const first = result.results[0];
  if (first?.status !== 'sent' && first?.status !== 'edited') {
    return errorResponse(409, first?.error ?? 'The upload was not sent. Check the alert’s delivery history before trying again.', 'UPLOAD_NOT_SENT');
  }
  let cleanupNotice: string | undefined;
  if (previous && !first.deduplicated) {
    try {
      const removed = await deletePublishedDiscordMessage({
        env, fetcher, guildId, publicationId: previous.id,
        actorUserId: auth.session.user_id, actorLabel: auth.session.global_name ?? auth.session.username,
      });
      cleanupNotice = removed.ok ? 'Previous message removed.' : 'The new message was sent, but the previous one could not be removed: ' + removed.error;
    } catch {
      cleanupNotice = 'The new message was sent, but removal could not be confirmed. Check delivery history.';
    }
  }
  return jsonResponse({ ok: true, alreadyPosted: first.deduplicated === true, cleanupNotice, rules: await listGuildSocialRules(env.DB, guildId), deliveries: await listGuildSocialDeliveries(env.DB, guildId) });
}

// --- Public Signed Provider Webhook Handlers ---

export async function handleTwitchEventSubWebhook(
  request: Request,
  env: Env,
  fetcher: FetchLike = fetch,
  nowMs?: number,
): Promise<Response> {
  if (!isConfiguredValue(env.TWITCH_EVENTSUB_SECRET)) {
    return errorResponse(503, 'Twitch EventSub webhook secret is not configured.', 'TWITCH_UNCONFIGURED');
  }
  const rawBody = await request.text();
  const verified = await verifyTwitchEventSubRequest({
    headers: request.headers,
    rawBody,
    secret: env.TWITCH_EVENTSUB_SECRET,
    nowMs,
  });
  if (!verified.ok) {
    return errorResponse(verified.status, verified.error, verified.code);
  }

  const subscription = (verified.payload.subscription ?? {}) as {
    id?: string;
    type?: string;
    condition?: { broadcaster_user_id?: string };
  };
  const eventObj = (verified.payload.event ?? {}) as {
    id?: string;
    broadcaster_user_id?: string;
    broadcaster_user_login?: string;
    broadcaster_user_name?: string;
    title?: string;
    category_name?: string;
    started_at?: string;
  };
  const nowIso = new Date().toISOString();

  if (verified.messageType === 'webhook_callback_verification') {
    const challenge = typeof verified.payload.challenge === 'string' ? verified.payload.challenge : '';
    if (subscription.condition?.broadcaster_user_id) {
      await env.DB.prepare(
        `UPDATE social_sources SET subscription_id = ?, subscription_status = 'active', updated_at = ?
         WHERE provider = 'twitch' AND (external_id = ? OR subscription_id = ?)`,
      )
        .bind(subscription.id ?? null, nowIso, subscription.condition.broadcaster_user_id, subscription.id ?? '')
        .run();
    }
    return new Response(challenge, {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  if (verified.messageType === 'revocation') {
    await env.DB.prepare(
      `UPDATE social_sources
       SET subscription_status = 'revoked', last_error = 'Twitch revoked EventSub subscription.', updated_at = ?
       WHERE provider = 'twitch' AND (subscription_id = ? OR external_id = ?)`,
    )
      .bind(nowIso, subscription.id ?? '', subscription.condition?.broadcaster_user_id ?? '')
      .run();
    return new Response(null, { status: 204 });
  }

  const login = (eventObj.broadcaster_user_login ?? '').toLowerCase();
  const broadcasterId = eventObj.broadcaster_user_id ?? '';
  const source = await env.DB.prepare(
    `SELECT * FROM social_sources
     WHERE provider = 'twitch' AND (lower(handle) = ? OR external_id = ?)
     LIMIT 1`,
  )
    .bind(login, broadcasterId || login)
    .first<RawSocialSourceRow>();

  if (!source) {
    return new Response(null, { status: 204 });
  }

  const appOrigin = resolveWorkerAppOrigin(request.url, env);
  if (subscription.type === 'stream.offline') {
    const offlineEvt: NormalizedSocialEvent = {
      provider: 'twitch',
      externalSourceId: source.external_id,
      sourceHandle: source.handle,
      externalEventId: `${verified.messageId}:offline`,
      dedupeKey: `twitch:stream.offline:${verified.messageId}`,
      eventType: 'offline',
      title: `${eventObj.broadcaster_user_name || source.display_name} is now offline`,
      summary: 'Stream ended. Check channel VODs for the replay.',
      category: 'Offline',
      authorName: eventObj.broadcaster_user_name || source.display_name,
      authorAvatarUrl: '',
      url: source.canonical_url,
      thumbnailUrl: '',
      imageUrl: '',
      occurredAt: nowIso,
    };
    await dispatchNormalizedSocialEvent({ env, fetcher, appOrigin, sourceId: source.id, event: offlineEvt });
    return new Response(null, { status: 204 });
  }

  const streamEventId = eventObj.id ?? verified.messageId;
  const onlineEvt: NormalizedSocialEvent = {
    provider: 'twitch',
    externalSourceId: source.external_id,
    sourceHandle: source.handle,
    externalEventId: streamEventId,
    dedupeKey: `twitch:stream.online:${streamEventId}`,
    eventType: 'live',
    title: eventObj.title || `${eventObj.broadcaster_user_name || source.display_name} is live!`,
    summary: `Streaming ${eventObj.category_name || 'Live'} on Twitch.`,
    category: eventObj.category_name || 'Live',
    authorName: eventObj.broadcaster_user_name || source.display_name,
    authorAvatarUrl: '',
    url: `https://twitch.tv/${source.handle}`,
    thumbnailUrl: `https://static-cdn.jtvnw.net/previews-ttv/live_user_${encodeURIComponent(source.handle)}-1280x720.jpg`,
    imageUrl: '',
    occurredAt: eventObj.started_at || nowIso,
  };

  await dispatchNormalizedSocialEvent({ env, fetcher, appOrigin, sourceId: source.id, event: onlineEvt });
  return new Response(null, { status: 204 });
}

export async function handleYouTubePubSubWebhook(
  request: Request,
  env: Env,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const secret = env.YOUTUBE_PUBSUB_SECRET;
  if (!isConfiguredValue(secret)) {
    return errorResponse(503, 'YouTube push delivery requires a signing secret.', 'PROVIDER_NOT_CONFIGURED');
  }
  if (request.method === 'GET') {
    const mode = url.searchParams.get('hub.mode');
    const topic = url.searchParams.get('hub.topic') ?? '';
    const challenge = url.searchParams.get('hub.challenge') ?? '';

    if (!challenge || (mode !== 'subscribe' && mode !== 'unsubscribe')) {
      return errorResponse(400, 'Invalid PubSubHubbub verification query.', 'INVALID_PUBSUB_CHALLENGE');
    }

    const channelId = /^https:\/\/www\.youtube\.com\/xml\/feeds\/videos\.xml\?channel_id=(UC[A-Za-z0-9_-]+)$/.exec(topic)?.[1];
    const source = channelId && await env.DB.prepare(
      `SELECT id FROM social_sources WHERE provider = 'youtube' AND external_id = ?`,
    ).bind(channelId).first();
    if (!source) return errorResponse(404, 'YouTube topic is not registered.', 'UNKNOWN_PUBSUB_TOPIC');

    return new Response(challenge, {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  const rawBody = await request.text();
  const sig = request.headers.get('X-Hub-Signature');
  if (!(await verifyYouTubeHubSignature(rawBody, sig, secret))) {
    return errorResponse(403, 'Invalid YouTube X-Hub-Signature.', 'INVALID_SIGNATURE');
  }

  const parsed = parseYouTubeAtomNotification(rawBody);
  if (!parsed) {
    return new Response(null, { status: 204 });
  }

  // Distinguish metadata update vs genuine upload
  if (parsed.isMetadataUpdateOnly) {
    return new Response(null, { status: 204 });
  }

  const source = await env.DB.prepare(
    `SELECT * FROM social_sources WHERE provider = 'youtube' AND external_id = ? LIMIT 1`,
  )
    .bind(parsed.channelId)
    .first<RawSocialSourceRow>();

  if (!source) {
    return new Response(null, { status: 204 });
  }

  const appOrigin = resolveWorkerAppOrigin(request.url, env);
  const evt: NormalizedSocialEvent = {
    provider: 'youtube',
    externalSourceId: parsed.channelId,
    sourceHandle: source.handle,
    externalEventId: parsed.videoId,
    dedupeKey: `youtube:upload:${parsed.videoId}`,
    eventType: 'upload',
    title: parsed.title,
    summary: `New upload by ${parsed.authorName}`,
    category: 'YouTube Upload',
    authorName: parsed.authorName,
    authorAvatarUrl: '',
    url: parsed.url,
    thumbnailUrl: parsed.thumbnailUrl,
    imageUrl: '',
    occurredAt: parsed.publishedAt,
  };

  await dispatchNormalizedSocialEvent({ env, fetcher, appOrigin, sourceId: source.id, event: evt });
  return new Response(null, { status: 204 });
}
