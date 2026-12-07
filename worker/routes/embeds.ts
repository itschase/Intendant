import { STUDIO_RECORD_ID, type StudioReceiptRecord } from '../../shared/studio-receipts';
import { isStudioScheduleDeliveryEnabled } from '../lib/studio-schedule-delivery';
import {
  detectDisallowedDiscordGeneratedFields,
  exportPortableTemplate,
  validateAndRenderEmbedDraft,
} from '../../shared/embed-validation';
import { validateScheduleInstant } from '../../shared/schedule-time';
import type {
  DestinationChannelOption,
  EmbedMessageDraft,
  EmbedMessageMode,
  EmbedsWorkspaceResponse,
  EmbedTemplateCategory,
  GuildMemberRoleBadge,
  PublishSenderMode,
  TemplateSampleVariables,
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
  ensureStarterTemplatesForGuild,
  getGuildTemplateAndRevision,
  listGuildMediaAssets,
  listGuildPublications,
  listGuildScheduledPublications,
  listGuildTemplates,
  listGuildWebhooks,
  listSenderProfiles,
} from '../lib/embeds-store';
import {
  errorResponse,
  isValidSnowflake,
  jsonResponse,
  verifyCsrfHeader,
  verifySameOrigin,
} from '../lib/http';
import {
  buildDestinationChannelsForViewer,
  deletePublishedDiscordMessage,
  editPublishedDiscordMessage,
  publishTemplateRevisionToDiscord,
  resolveWorkerAppOrigin,
} from '../lib/publisher';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

const VALID_CATEGORIES = new Set<EmbedTemplateCategory>(['announcement', 'creator_activity', 'custom']);
const VALID_MODES = new Set<EmbedMessageMode>(['classic', 'components_v2']);
const VALID_SENDER_MODES = new Set<PublishSenderMode>(['bot', 'managed_webhook', 'existing_webhook']);

function sanitizeDraft(raw: unknown): EmbedMessageDraft | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  return {
    content: typeof obj.content === 'string' ? obj.content : '',
    embeds: Array.isArray(obj.embeds) ? (obj.embeds as EmbedMessageDraft['embeds']) : [],
    linkButtons: Array.isArray(obj.linkButtons) ? (obj.linkButtons as EmbedMessageDraft['linkButtons']) : [],
    attachments: Array.isArray(obj.attachments) ? (obj.attachments as EmbedMessageDraft['attachments']) : [],
    componentsV2: Array.isArray(obj.componentsV2) ? (obj.componentsV2 as EmbedMessageDraft['componentsV2']) : [],
    suppressEmbeds: obj.suppressEmbeds === true,
  };
}

function sanitizeSampleVars(raw: unknown): TemplateSampleVariables {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: TemplateSampleVariables = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof k === 'string' && typeof v === 'string' && k.length <= 64) {
      out[k] = v.slice(0, 1000);
    }
  }
  return out;
}

export async function buildEmbedsWorkspace(params: {
  request: Request;
  env: Env;
  guildId: string;
  viewerUserId: string;
  viewerGuild: import('../types').DiscordPartialGuild;
  authorityReason: import('../../shared/types').UserAuthorityReason;
  fetcher: FetchLike;
}): Promise<EmbedsWorkspaceResponse> {
  const { request, env, guildId, viewerUserId, viewerGuild, fetcher } = params;
  const appOrigin = resolveWorkerAppOrigin(request.url, env);

  await ensureStarterTemplatesForGuild(env.DB, {
    guildId,
    guildName: viewerGuild.name,
    iconHash: viewerGuild.icon,
    actorUserId: viewerUserId,
  });

  const [
    storedGuild,
    botAccess,
    context,
    threads,
    templates,
    mediaAssets,
    webhooks,
    senderProfiles,
    publications,
    scheduledJobs,
  ] = await Promise.all([
    getAuthorizedGuildRecord(env.DB, guildId),
    inspectBotInstallation(env, guildId, fetcher),
    fetchDiscordGuildLiveContext(env, guildId, viewerUserId, viewerGuild, fetcher),
    fetchGuildActiveThreads(env, guildId, fetcher),
    listGuildTemplates(env.DB, guildId),
    listGuildMediaAssets(env.DB, guildId, appOrigin),
    listGuildWebhooks(env.DB, guildId),
    listSenderProfiles(env.DB, guildId),
    listGuildPublications(env.DB, guildId),
    listGuildScheduledPublications(env.DB, guildId),
  ]);

  let availableChannels: DestinationChannelOption[] = [];
  let channelsStatus: EmbedsWorkspaceResponse['channelsStatus'] = 'unavailable';
  let channelsNote = context.statusMessage;
  const roles: GuildMemberRoleBadge[] = [];

  if (context.status === 'not_installed') {
    channelsStatus = 'not_installed';
    channelsNote = 'Intendant is not installed on this server yet, so channels cannot be verified.';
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
    channelsNote =
      availableChannels.length > 0
        ? `Showing ${availableChannels.length} channels & active threads visible to your Discord account.`
        : 'No visible text channels were found for your Discord account.';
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
    templates,
    mediaAssets,
    webhooks,
    senderProfiles,
    publications,
    scheduledJobs,
    scheduleDelivery: isStudioScheduleDeliveryEnabled(env) ? 'active' : 'inactive',
    availableChannels,
    channelsStatus,
    channelsNote,
    roles,
  };
}

export async function handleGetEmbedsWorkspace(
  request: Request,
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) {
    return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  const workspace = await buildEmbedsWorkspace({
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

export async function handleCreateEmbedTemplate(
  request: Request,
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }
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

  // Reject any webhook tokens or Discord-generated fields passed on import
  const disallowed = detectDisallowedDiscordGeneratedFields(body.payload ?? body.draftPayload);
  if (disallowed.length > 0) {
    return errorResponse(
      400,
      `Discord-generated fields (${disallowed.join(', ')}) cannot be imported into editable templates.`,
      'DISCORD_GENERATED_FIELD_BLOCKED',
    );
  }
  if (JSON.stringify(body).includes('discord.com/api/webhooks/')) {
    return errorResponse(
      400,
      'Webhook URLs and credentials cannot be imported inside portable templates.',
      'CREDENTIALS_BLOCKED_IN_TEMPLATE',
    );
  }

  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
  if (!name) {
    return errorResponse(400, 'Template name is required.', 'INVALID_TEMPLATE_NAME');
  }
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 240) : null;
  const category =
    typeof body.category === 'string' && VALID_CATEGORIES.has(body.category as EmbedTemplateCategory)
      ? (body.category as EmbedTemplateCategory)
      : 'custom';
  const messageMode =
    typeof body.messageMode === 'string' && VALID_MODES.has(body.messageMode as EmbedMessageMode)
      ? (body.messageMode as EmbedMessageMode)
      : 'classic';

  const draft = sanitizeDraft(body.payload ?? body.draftPayload) ?? {
    content: '',
    embeds:
      messageMode === 'classic'
        ? [{ id: 'emb_1', title: 'New announcement', description: 'Write your message here.', fields: [] }]
        : [],
    linkButtons: [],
    attachments: [],
    componentsV2:
      messageMode === 'components_v2'
        ? [{ id: 'v2_1', type: 'text_display', content: '**{{server.name}}**\nWrite your Components V2 message.' }]
        : [],
  };
  const sampleVars = sanitizeSampleVars(body.sampleVars ?? body.draftSampleVars);
  const publishImmediately = body.publishInitialRevision === true;

  const appOrigin = resolveWorkerAppOrigin(request.url, env);
  const mediaAssets = await listGuildMediaAssets(env.DB, guildId, appOrigin);
  const validation = validateAndRenderEmbedDraft({
    messageMode,
    draft,
    variables: { 'server.id': guildId, 'server.name': authz.guild.name, ...sampleVars },
    mediaAssets,
  });

  if (publishImmediately && !validation.valid) {
    return errorResponse(
      400,
      validation.errors.map((e) => e.message).join(' '),
      'EMBED_VALIDATION_FAILED',
    );
  }

  const nowIso = new Date().toISOString();
  await ensureGuildParentRow(env.DB, guildId, authz.guild.name, authz.guild.icon, nowIso);

  const templateId = `tpl_${crypto.randomUUID()}`;
  const revId = publishImmediately ? `rev_${crypto.randomUUID()}` : null;
  const payloadJson = JSON.stringify(draft);
  const varsJson = JSON.stringify(sampleVars);

  await env.DB.prepare(
    `INSERT INTO embed_templates (
       id, guild_id, name, description, category, message_mode,
       draft_payload_json, draft_sample_vars_json, published_revision_id,
       published_version, archived_at, created_by_user_id, updated_by_user_id,
       created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
  )
    .bind(
      templateId,
      guildId,
      name,
      description,
      category,
      messageMode,
      payloadJson,
      varsJson,
      revId,
      publishImmediately ? 1 : 0,
      auth.session.user_id,
      auth.session.user_id,
      nowIso,
      nowIso,
    )
    .run();

  if (publishImmediately && revId) {
    await env.DB.prepare(
      `INSERT INTO embed_template_revisions (
         id, guild_id, template_id, version, message_mode, payload_json,
         sample_vars_json, change_note, created_by_user_id, created_at
       ) VALUES (?, ?, ?, 1, ?, ?, ?, 'Initial revision', ?, ?)`,
    )
      .bind(revId, guildId, templateId, messageMode, payloadJson, varsJson, auth.session.user_id, nowIso)
      .run();
  }

  const actorLabel = auth.session.global_name ?? auth.session.username;
  await insertAuditEventIdempotent(env.DB, {
    id: crypto.randomUUID(),
    guildId,
    interactionId: null,
    source: 'dashboard',
    action: 'embed.template_create',
    actorUserId: auth.session.user_id,
    actorLabel,
    outcome: 'ok',
    summary: `Created Embed Studio template "${name}" (${messageMode}).`,
    detail: { templateId, messageMode, publishImmediately },
    createdAt: nowIso,
  });

  const bundle = await getGuildTemplateAndRevision(env.DB, guildId, templateId);
  return jsonResponse({ template: bundle!.template, templates: await listGuildTemplates(env.DB, guildId) }, { status: 201 });
}

export async function handleUpdateEmbedTemplate(
  request: Request,
  env: Env,
  guildId: string,
  templateId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  if (!verifySameOrigin(request, env)) return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
  if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  const existing = await getGuildTemplateAndRevision(env.DB, guildId, templateId);
  if (!existing) {
    return errorResponse(404, 'Template not found for this server.', 'NOT_FOUND');
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');
  }

  if (body.draftPayload !== undefined) {
    const disallowed = detectDisallowedDiscordGeneratedFields(body.draftPayload);
    if (disallowed.length > 0) {
      return errorResponse(
        400,
        `Discord-generated fields (${disallowed.join(', ')}) cannot be saved in templates.`,
        'DISCORD_GENERATED_FIELD_BLOCKED',
      );
    }
  }

  const nextName =
    typeof body.name === 'string' && body.name.trim()
      ? body.name.trim().slice(0, 80)
      : existing.template.name;
  const nextDesc =
    body.description === null
      ? null
      : typeof body.description === 'string'
        ? body.description.trim().slice(0, 240)
        : existing.template.description;
  const nextCat =
    typeof body.category === 'string' && VALID_CATEGORIES.has(body.category as EmbedTemplateCategory)
      ? (body.category as EmbedTemplateCategory)
      : existing.template.category;
  const nextMode =
    typeof body.messageMode === 'string' && VALID_MODES.has(body.messageMode as EmbedMessageMode)
      ? (body.messageMode as EmbedMessageMode)
      : existing.template.messageMode;
  const nextDraft =
    body.draftPayload !== undefined
      ? (sanitizeDraft(body.draftPayload) ?? existing.template.draftPayload)
      : existing.template.draftPayload;
  const nextVars =
    body.draftSampleVars !== undefined
      ? sanitizeSampleVars(body.draftSampleVars)
      : existing.template.draftSampleVars;

  const nowIso = new Date().toISOString();
  const nextArchivedAt =
    typeof body.archived === 'boolean'
      ? body.archived
        ? nowIso
        : null
      : existing.template.archivedAt;

  await env.DB.prepare(
    `UPDATE embed_templates
     SET name = ?,
         description = ?,
         category = ?,
         message_mode = ?,
         draft_payload_json = ?,
         draft_sample_vars_json = ?,
         archived_at = ?,
         updated_by_user_id = ?,
         updated_at = ?
     WHERE guild_id = ? AND id = ?`,
  )
    .bind(
      nextName,
      nextDesc,
      nextCat,
      nextMode,
      JSON.stringify(nextDraft),
      JSON.stringify(nextVars),
      nextArchivedAt,
      auth.session.user_id,
      nowIso,
      guildId,
      templateId,
    )
    .run();

  const updated = await getGuildTemplateAndRevision(env.DB, guildId, templateId);
  return jsonResponse({ template: updated!.template, templates: await listGuildTemplates(env.DB, guildId) });
}

export async function handlePublishTemplateRevision(
  request: Request,
  env: Env,
  guildId: string,
  templateId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  if (!verifySameOrigin(request, env)) return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
  if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  const bundle = await getGuildTemplateAndRevision(env.DB, guildId, templateId);
  if (!bundle) {
    return errorResponse(404, 'Template not found for this server.', 'NOT_FOUND');
  }

  let body: { changeNote?: unknown; draftPayload?: unknown; draftSampleVars?: unknown; messageMode?: unknown } = {};
  try {
    const txt = await request.text();
    if (txt.trim()) body = JSON.parse(txt) as typeof body;
  } catch {
    return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');
  }

  const mode =
    typeof body.messageMode === 'string' && VALID_MODES.has(body.messageMode as EmbedMessageMode)
      ? (body.messageMode as EmbedMessageMode)
      : bundle.template.messageMode;
  const draft = body.draftPayload !== undefined
    ? (sanitizeDraft(body.draftPayload) ?? bundle.template.draftPayload)
    : bundle.template.draftPayload;
  const vars = body.draftSampleVars !== undefined
    ? sanitizeSampleVars(body.draftSampleVars)
    : bundle.template.draftSampleVars;

  const appOrigin = resolveWorkerAppOrigin(request.url, env);
  const mediaAssets = await listGuildMediaAssets(env.DB, guildId, appOrigin);
  const validation = validateAndRenderEmbedDraft({
    messageMode: mode,
    draft,
    variables: { 'server.id': guildId, 'server.name': authz.guild.name, ...vars },
    mediaAssets,
  });

  if (!validation.valid) {
    return errorResponse(
      400,
      validation.errors.map((e) => e.message).join(' '),
      'EMBED_VALIDATION_FAILED',
    );
  }

  const nextVersion =
    (bundle.template.revisions[0]?.version ?? bundle.template.publishedVersion ?? 0) + 1;
  const revId = `rev_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();
  const changeNote = typeof body.changeNote === 'string' ? body.changeNote.trim().slice(0, 140) : null;

  await env.DB.prepare(
    `INSERT INTO embed_template_revisions (
       id, guild_id, template_id, version, message_mode,
       payload_json, sample_vars_json, change_note, created_by_user_id, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      revId,
      guildId,
      templateId,
      nextVersion,
      mode,
      JSON.stringify(draft),
      JSON.stringify(vars),
      changeNote,
      auth.session.user_id,
      nowIso,
    )
    .run();

  await env.DB.prepare(
    `UPDATE embed_templates
     SET message_mode = ?,
         draft_payload_json = ?,
         draft_sample_vars_json = ?,
         published_revision_id = ?,
         published_version = ?,
         updated_by_user_id = ?,
         updated_at = ?
     WHERE guild_id = ? AND id = ?`,
  )
    .bind(
      mode,
      JSON.stringify(draft),
      JSON.stringify(vars),
      revId,
      nextVersion,
      auth.session.user_id,
      nowIso,
      guildId,
      templateId,
    )
    .run();

  const actorLabel = auth.session.global_name ?? auth.session.username;
  await insertAuditEventIdempotent(env.DB, {
    id: crypto.randomUUID(),
    guildId,
    interactionId: null,
    source: 'dashboard',
    action: 'embed.revision_publish',
    actorUserId: auth.session.user_id,
    actorLabel,
    outcome: 'ok',
    summary: `Published template "${bundle.template.name}" revision v${nextVersion}.`,
    detail: { templateId, revisionId: revId, version: nextVersion, messageMode: mode },
    createdAt: nowIso,
  });

  const updated = await getGuildTemplateAndRevision(env.DB, guildId, templateId, revId);
  return jsonResponse({
    template: updated!.template,
    revision: updated!.revision,
    templates: await listGuildTemplates(env.DB, guildId),
  });
}

export async function handleDuplicateEmbedTemplate(
  request: Request,
  env: Env,
  guildId: string,
  templateId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  if (!verifySameOrigin(request, env)) return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
  if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  const existing = await getGuildTemplateAndRevision(env.DB, guildId, templateId);
  if (!existing) return errorResponse(404, 'Template not found.', 'NOT_FOUND');

  const nowIso = new Date().toISOString();
  const copyId = `tpl_${crypto.randomUUID()}`;
  const copyName = `${existing.template.name} (Copy)`.slice(0, 80);

  await env.DB.prepare(
    `INSERT INTO embed_templates (
       id, guild_id, name, description, category, message_mode,
       draft_payload_json, draft_sample_vars_json, published_revision_id,
       published_version, archived_at, created_by_user_id, updated_by_user_id,
       created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, NULL, ?, ?, ?, ?)`,
  )
    .bind(
      copyId,
      guildId,
      copyName,
      existing.template.description,
      existing.template.category,
      existing.template.messageMode,
      JSON.stringify(existing.template.draftPayload),
      JSON.stringify(existing.template.draftSampleVars),
      auth.session.user_id,
      auth.session.user_id,
      nowIso,
      nowIso,
    )
    .run();

  const updated = await getGuildTemplateAndRevision(env.DB, guildId, copyId);
  return jsonResponse({ template: updated!.template, templates: await listGuildTemplates(env.DB, guildId) }, { status: 201 });
}

export async function handleExportEmbedTemplate(
  request: Request,
  env: Env,
  guildId: string,
  templateId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  const existing = await getGuildTemplateAndRevision(env.DB, guildId, templateId);
  if (!existing) return errorResponse(404, 'Template not found.', 'NOT_FOUND');

  const portable = exportPortableTemplate({
    name: existing.template.name,
    description: existing.template.description,
    category: existing.template.category,
    messageMode: existing.template.messageMode,
    payload: existing.template.draftPayload,
    sampleVars: existing.template.draftSampleVars,
  });
  return jsonResponse(portable);
}

export async function handlePublishEmbedToDiscord(
  request: Request,
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }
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

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return errorResponse(400, 'Expected a JSON object.', 'INVALID_JSON');
  }
  const templateId = typeof body.templateId === 'string' ? body.templateId.trim() : '';
  const channelId = typeof body.channelId === 'string' ? body.channelId.trim() : '';
  const threadId = typeof body.threadId === 'string' && isValidSnowflake(body.threadId) ? body.threadId : null;
  const senderMode =
    typeof body.senderMode === 'string' && VALID_SENDER_MODES.has(body.senderMode as PublishSenderMode)
      ? (body.senderMode as PublishSenderMode)
      : 'bot';

  const composeRequested = Object.hasOwn(body, 'draft');
  const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
  let compose: { payload: EmbedMessageDraft; messageMode: EmbedMessageMode; key: string } | undefined;
  if (composeRequested) {
    if (body.templateId != null || body.revisionId != null) {
      return errorResponse(400, 'Send either a new message or a saved template revision, not both.', 'INVALID_COMPOSE_SOURCE');
    }
    if (!/^[a-zA-Z0-9_-]{1,96}$/.test(idempotencyKey)) {
      return errorResponse(400, 'A valid send key is required for standalone messages.', 'INVALID_COMPOSE_KEY');
    }
    const messageMode = body.messageMode as EmbedMessageMode;
    const payload = sanitizeDraft(body.draft);
    if (!payload || !VALID_MODES.has(messageMode) || JSON.stringify(body.draft).length > 64_000) {
      return errorResponse(400, 'The draft or message format is invalid.', 'INVALID_COMPOSE_DRAFT');
    }
    if ((body.threadId != null && !threadId) ||
        (body.senderMode != null && !VALID_SENDER_MODES.has(body.senderMode as PublishSenderMode))) {
      return errorResponse(400, 'Select a valid Discord thread and sender.', 'INVALID_PUBLISH_TARGET');
    }
    compose = { payload, messageMode, key: idempotencyKey };
  } else if (idempotencyKey.startsWith('compose:')) {
    return errorResponse(400, 'That send key is reserved.', 'INVALID_COMPOSE_KEY');
  }

  if ((!compose && (!templateId || /^(alert_tpl_|compose_)/.test(templateId))) || !isValidSnowflake(channelId)) {
    return errorResponse(400, 'Select a valid message and Discord channel before publishing.', 'INVALID_PUBLISH_TARGET');
  }

  const outcome = await publishTemplateRevisionToDiscord({
    env,
    fetcher,
    appOrigin: resolveWorkerAppOrigin(request.url, env),
    guildId,
    guildName: authz.guild.name,
    actorUserId: auth.session.user_id,
    actorLabel: auth.session.global_name ?? auth.session.username,
    viewerGuild: authz.guild,
    ...(compose ? { compose } : {
      templateId, revisionId: typeof body.revisionId === 'string' ? body.revisionId : null,
    }),
    channelId,
    threadId,
    senderMode,
    webhookId: typeof body.webhookId === 'string' ? body.webhookId : null,
    senderProfileId: typeof body.senderProfileId === 'string' ? body.senderProfileId : null,
    senderNameOverride: typeof body.senderNameOverride === 'string' ? body.senderNameOverride : null,
    senderAvatarOverride: typeof body.senderAvatarOverride === 'string' ? body.senderAvatarOverride : null,
    allowedRoleIds: Array.isArray(body.allowedRoleIds)
      ? body.allowedRoleIds.filter((r): r is string => typeof r === 'string')
      : [],
    variables: sanitizeSampleVars(body.variables),
    isTest: body.isTest === true,
    idempotencyKey: compose ? null : idempotencyKey.slice(0, 120) || null,
    reconcileAction: body.reconcileAction === 'retry_after_reconcile' ? 'retry_after_reconcile' : null,
  });

  const publications = await listGuildPublications(env.DB, guildId);
  if (!outcome.ok) {
    return jsonResponse(
      {
        ok: false,
        code: outcome.code,
        error: outcome.error,
        publication: outcome.publication ?? null,
        publications,
      },
      { status: outcome.status },
    );
  }

  return jsonResponse({
    ok: true,
    deduplicated: outcome.deduplicated === true,
    publication: outcome.publication,
    publications,
  });
}

export async function handleGetEmbedPublication(
  request: Request, env: Env, guildId: string, publicationId: string, fetcher: FetchLike = fetch,
): Promise<Response> {
  if (request.method !== 'GET') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  if (!isValidSnowflake(guildId) || !STUDIO_RECORD_ID.test(publicationId)) {
    return errorResponse(400, 'Invalid server or Studio record ID.', 'INVALID_PUBLICATION_ID');
  }
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  const access = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!access.ok) return access.response;
  if (access.guild.id !== guildId) return errorResponse(403, 'Server access could not be verified.', 'GUILD_ACCESS_DENIED');

  const row = await env.DB.prepare(
    `SELECT id, guild_id AS guildId, status, is_test AS isTest, channel_id AS channelId,
            channel_name AS channelName, thread_id AS threadId, thread_name AS threadName,
            discord_message_id AS discordMessageId, created_at AS createdAt, error_code AS errorCode
       FROM embed_publications WHERE id = ? AND guild_id = ?
       AND template_id NOT GLOB 'alert_tpl_*' AND actor_user_id <> 'system_social' LIMIT 1`,
  ).bind(publicationId, guildId).first<Omit<StudioReceiptRecord, 'isTest'> & { isTest: number }>();
  if (!row) return errorResponse(404, 'Studio record not found in this server.', 'PUBLICATION_NOT_FOUND');
  return jsonResponse({ record: { ...row, isTest: row.isTest === 1 } });
}

export async function handleEditEmbedPublication(
  request: Request,
  env: Env,
  guildId: string,
  publicationId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  if (!verifySameOrigin(request, env)) return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
  if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  let body: { revisionId?: unknown; variables?: unknown } = {};
  try {
    const text = await request.text();
    if (text.trim()) body = JSON.parse(text) as typeof body;
  } catch {
    return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');
  }

  const outcome = await editPublishedDiscordMessage({
    env,
    fetcher,
    appOrigin: resolveWorkerAppOrigin(request.url, env),
    guildId,
    guildName: authz.guild.name,
    publicationId,
    revisionId: typeof body.revisionId === 'string' ? body.revisionId : null,
    variables: sanitizeSampleVars(body.variables),
    actorUserId: auth.session.user_id,
    actorLabel: auth.session.global_name ?? auth.session.username,
  });

  const publications = await listGuildPublications(env.DB, guildId);
  if (!outcome.ok) {
    return jsonResponse(
      { ok: false, code: outcome.code, error: outcome.error, publication: outcome.publication ?? null, publications },
      { status: outcome.status },
    );
  }
  return jsonResponse({ ok: true, publication: outcome.publication, publications });
}

export async function handleDeleteEmbedPublication(
  request: Request,
  env: Env,
  guildId: string,
  publicationId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  if (!verifySameOrigin(request, env)) return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
  if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  const manualPublication = await env.DB.prepare(
    "SELECT id FROM embed_publications WHERE guild_id = ? AND id = ? AND template_id NOT GLOB 'alert_tpl_*' AND actor_user_id <> 'system_social'",
  ).bind(guildId, publicationId).first();
  if (!manualPublication) return errorResponse(404, 'Manual publication not found.', 'NOT_FOUND');

  const outcome = await deletePublishedDiscordMessage({
    env,
    fetcher,
    guildId,
    publicationId,
    actorUserId: auth.session.user_id,
    actorLabel: auth.session.global_name ?? auth.session.username,
  });

  if (!outcome.ok) {
    return errorResponse(outcome.status, outcome.error, outcome.code);
  }
  return jsonResponse({
    ok: true,
    publication: outcome.publication,
    publications: await listGuildPublications(env.DB, guildId),
  });
}

export async function handleReconcileEmbedPublication(
  request: Request,
  env: Env,
  guildId: string,
  publicationId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  if (!verifySameOrigin(request, env)) return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
  if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  const nowIso = new Date().toISOString();
  const res = await env.DB.prepare(
    `UPDATE embed_publications
     SET status = 'sent', error_code = NULL, error_message = NULL, actionable_hint = NULL, updated_at = ?
     WHERE guild_id = ? AND id = ? AND status = 'ambiguous'
       AND template_id NOT GLOB 'alert_tpl_*' AND actor_user_id <> 'system_social'`,
  )
    .bind(nowIso, guildId, publicationId)
    .run();

  if ((res.meta?.changes ?? 0) === 0) {
    return errorResponse(404, 'Ambiguous publication record not found.', 'NOT_FOUND');
  }

  return jsonResponse({
    ok: true,
    publications: await listGuildPublications(env.DB, guildId),
  });
}

function inactiveScheduleDelivery() {
  return errorResponse(409, 'Scheduled delivery is off. Use Embed Studio to send the message now.', 'STUDIO_SCHEDULE_DELIVERY_INACTIVE');
}

export async function handleManageScheduledPublication(
  request: Request,
  env: Env,
  guildId: string,
  jobId: string | null,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  if (!verifySameOrigin(request, env)) return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
  if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  if (request.method === 'DELETE' && jobId) {
    await env.DB.prepare('DELETE FROM scheduled_publications WHERE guild_id = ? AND id = ?')
      .bind(guildId, jobId)
      .run();
    return jsonResponse({ ok: true, scheduledJobs: await listGuildScheduledPublications(env.DB, guildId) });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');
  }

  const nowIso = new Date().toISOString();
  if (request.method === 'PATCH' && jobId) {
    const nextStatus = body.status === 'paused' ? 'paused' : body.status === 'scheduled' ? 'scheduled' : null;
    if (!nextStatus) return errorResponse(400, 'Invalid schedule status.', 'INVALID_STATUS');
    if (nextStatus === 'scheduled' && !isStudioScheduleDeliveryEnabled(env)) return inactiveScheduleDelivery();
    await env.DB.prepare(
      `UPDATE scheduled_publications SET status = ?, updated_at = ? WHERE guild_id = ? AND id = ?`,
    )
      .bind(nextStatus, nowIso, guildId, jobId)
      .run();
    return jsonResponse({ ok: true, scheduledJobs: await listGuildScheduledPublications(env.DB, guildId) });
  }

  const templateId = typeof body.templateId === 'string' ? body.templateId : '';
  const channelId = typeof body.channelId === 'string' ? body.channelId : '';
  const channelName = typeof body.channelName === 'string' ? body.channelName.slice(0, 64) : channelId;
  if (!isStudioScheduleDeliveryEnabled(env)) return inactiveScheduleDelivery();
  const nextRunRaw = typeof body.nextRunAt === 'string' ? body.nextRunAt : '';
  const recurrence = body.recurrence === 'daily' || body.recurrence === 'weekly' ? body.recurrence : 'once';
  const senderMode = VALID_SENDER_MODES.has(body.senderMode as PublishSenderMode)
    ? (body.senderMode as PublishSenderMode)
    : 'bot';
  const scheduleTime = validateScheduleInstant(nextRunRaw);
  if (!templateId || !isValidSnowflake(channelId) || (!scheduleTime.ok && scheduleTime.reason === 'invalid')) {
    return errorResponse(400, 'Provide a template, channel, and valid ISO schedule time with a UTC offset.', 'INVALID_SCHEDULE');
  }
  if (!scheduleTime.ok) {
    return errorResponse(400, 'Choose a schedule time in the future.', 'SCHEDULE_TIME_NOT_FUTURE');
  }
  const bundle = await getGuildTemplateAndRevision(
    env.DB,
    guildId,
    templateId,
    typeof body.revisionId === 'string' ? body.revisionId : null,
  );
  if (!bundle || !bundle.revision) {
    return errorResponse(400, 'Publish a template revision before scheduling.', 'REVISION_NOT_FOUND');
  }

  const id = `sched_${crypto.randomUUID()}`;
  const timezone = typeof body.timezone === 'string' ? body.timezone.slice(0, 64) : 'UTC';
  await ensureGuildParentRow(env.DB, guildId, authz.guild.name, authz.guild.icon, nowIso);
  await env.DB.prepare(
    `INSERT INTO scheduled_publications (
       id, guild_id, template_id, revision_id, channel_id, channel_name,
       thread_id, sender_mode, webhook_id, sender_profile_id,
       allowed_role_ids_json, timezone, next_run_at, recurrence, status,
       actor_user_id, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?)`,
  )
    .bind(
      id,
      guildId,
      bundle.template.id,
      bundle.revision.id,
      channelId,
      channelName,
      typeof body.threadId === 'string' && isValidSnowflake(body.threadId) ? body.threadId : null,
      senderMode,
      typeof body.webhookId === 'string' ? body.webhookId : null,
      typeof body.senderProfileId === 'string' ? body.senderProfileId : null,
      JSON.stringify(
        Array.isArray(body.allowedRoleIds)
          ? body.allowedRoleIds.filter((r): r is string => typeof r === 'string' && isValidSnowflake(r) && r !== guildId)
          : [],
      ),
      timezone,
      scheduleTime.iso,
      recurrence,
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
    action: 'embed.schedule_create',
    actorUserId: auth.session.user_id,
    actorLabel,
    outcome: 'ok',
    summary: `Scheduled "${bundle.template.name}" v${bundle.revision.version} for ${scheduleTime.iso} (${recurrence}).`,
    detail: { scheduleId: id, channelId, revisionId: bundle.revision.id, recurrence },
    createdAt: nowIso,
  });

  return jsonResponse({ ok: true, scheduledJobs: await listGuildScheduledPublications(env.DB, guildId) }, { status: 201 });
}
