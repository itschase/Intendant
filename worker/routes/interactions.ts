import { createServerPermissionCheck, serverPermissionMessage } from '../lib/server-permission-lock';
import type { AuditOutcome } from '../../shared/types';
import {
  getAuditEventByInteraction,
  insertAuditEventIdempotent,
  isGuildDiagnosticsEnabled,
  upsertGuildDiagnostic,
} from '../lib/db';
import {
  DISCORD_PERMISSIONS,
  inspectBotInstallation,
  type FetchLike,
} from '../lib/discord-api';
import { verifyDiscordInteractionSignature } from '../lib/discord-crypto';
import {
  errorResponse,
  isInteractionsConfigured,
  isValidSnowflake,
  jsonResponse,
} from '../lib/http';
import { bannerEvents, bannerInlineTemplateId, isBannerEvent } from '../../shared/announcement-design';
import { announcementMessageFromRevision, parseAnnouncementMessage, validateAnnouncementMessage } from '../../shared/announcement-message';
import { bannerVariables } from '../../shared/announcement-profile';
import type { EmbedMessageMode } from '../../shared/types';
import { syncGuildIssuesFromCheck } from '../lib/issues';
import { handleCreatorDirectory } from '../lib/creator-directory-interaction';
import { handleRolePanelComponent } from '../lib/role-panels';
import { handleColorRoleComponent } from '../lib/color-roles';
import { handleSiteAccessReviewInteraction } from '../lib/site-interaction';
import type { Env } from '../types';

const INTERACTION_RESPONSE_PONG = 1;
const INTERACTION_RESPONSE_MESSAGE = 4;
const EPHEMERAL_FLAG = 64;

interface DiscordInteractionPayload {
  id?: string;
  type?: number;
  guild_id?: string;
  app_permissions?: string;
  channel_id?: string;
  channel?: { id?: string };
  message?: { id?: string; flags?: number };
  data?: {
    custom_id?: string;
    name?: string;
    components?: Array<{
      type?: number;
      components?: Array<{ custom_id?: string; value?: string }>;
    }>;
    options?: Array<{
      name?: string;
      type?: number;
      options?: Array<{ name?: string; value?: string }>;
    }>;
  };
  member?: {
    permissions?: string;
    user?: {
      id?: string;
      username?: string;
      global_name?: string | null;
    };
  };
  user?: {
    id?: string;
    username?: string;
    global_name?: string | null;
  };
}

function ephemeralMessage(content: string): Response {
  return jsonResponse({
    type: INTERACTION_RESPONSE_MESSAGE,
    data: {
      content,
      flags: EPHEMERAL_FLAG,
    },
  });
}

function hasActorManagementPermission(rawPermissions: string | undefined): boolean {
  if (!rawPermissions || !/^\d+$/.test(rawPermissions)) return false;
  const bits = BigInt(rawPermissions);
  return (
    (bits & DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n ||
    (bits & DISCORD_PERMISSIONS.MANAGE_GUILD) !== 0n
  );
}

export async function handleDiscordInteraction(
  request: Request,
  env: Env,
  options: { fetcher?: FetchLike; nowMs?: number; context?: Pick<ExecutionContext, 'waitUntil'> } = {},
): Promise<Response> {
  if (!isInteractionsConfigured(env) || !env.DISCORD_PUBLIC_KEY) {
    return errorResponse(
      503,
      'Discord interaction public key is not configured.',
      'INTERACTIONS_NOT_CONFIGURED',
    );
  }

  const rawBuffer = await request.arrayBuffer();
  const rawBody = new Uint8Array(rawBuffer);

  const verification = await verifyDiscordInteractionSignature({
    publicKeyHex: env.DISCORD_PUBLIC_KEY,
    signatureHex: request.headers.get('x-signature-ed25519'),
    timestampHeader: request.headers.get('x-signature-timestamp'),
    rawBody,
    nowMs: options.nowMs,
  });

  if (!verification.valid) {
    return errorResponse(401, 'Invalid request signature.', 'INVALID_SIGNATURE');
  }

  let payload: DiscordInteractionPayload;
  try {
    const decoded = new TextDecoder().decode(rawBody);
    payload = JSON.parse(decoded) as DiscordInteractionPayload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Invalid interaction');
  } catch {
    return errorResponse(400, 'Malformed interaction JSON.', 'INVALID_JSON');
  }

  if (payload.type === 1) {
    return jsonResponse({ type: INTERACTION_RESPONSE_PONG });
  }

  // This bitfield is signed by Discord, not supplied by the operator.
  const featurePermission = async (forceCheck = false) => {
    if (!forceCheck && env.REQUIRE_BOT_ADMINISTRATOR !== 'true') return 'ready';
    if (!payload.guild_id || !isValidSnowflake(payload.guild_id)) return 'not_installed';
    if (typeof payload.app_permissions === 'string' && /^\d+$/.test(payload.app_permissions)) {
      return (BigInt(payload.app_permissions) & DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n ? 'ready' : 'missing';
    }
    return createServerPermissionCheck(env, options.fetcher ?? fetch, 1000, forceCheck)(payload.guild_id);
  };

  if (payload.type === 3 && typeof payload.data?.custom_id === 'string') {
    if (payload.data.custom_id.startsWith('isa:')) {
      return handleSiteAccessReviewInteraction(payload, env, options.fetcher ?? fetch, options.context);
    }
    if (/^(ich|irp|icr|icp):/.test(payload.data.custom_id)) {
      const state = await featurePermission();
      if (state !== 'ready') return ephemeralMessage(serverPermissionMessage(state));
    }
    if (payload.data.custom_id.startsWith('ich:')) return handleCreatorDirectory(payload, env);
    if (payload.data.custom_id.startsWith('irp:') || payload.data.custom_id.startsWith('irp2:')) {
      return handleRolePanelComponent(payload, env, options.fetcher ?? fetch, options.context);
    }
    if (payload.data.custom_id.startsWith('icr:') || payload.data.custom_id.startsWith('icp:')) {
      return handleColorRoleComponent(payload, env, options.fetcher ?? fetch, options.context);
    }
  }

  if (payload.type === 5 && typeof payload.data?.custom_id === 'string') {
    if (payload.data.custom_id.startsWith('isa_modal:')) {
      return handleSiteAccessReviewInteraction(payload, env, options.fetcher ?? fetch, options.context);
    }
  }

  if (payload.type !== 2) {
    return ephemeralMessage('Unsupported Discord interaction type in Phase 0.');
  }

  const commandName = payload.data?.name;
  const subcommandOption = payload.data?.options?.[0];
  const subcommand = subcommandOption?.name;

  if (commandName === 'setup' || (commandName === 'intendant' && subcommand === 'setup')) {
    if (!payload.guild_id || !isValidSnowflake(payload.guild_id) || !hasActorManagementPermission(payload.member?.permissions)) {
      return ephemeralMessage('Run this in a Discord server you have permission to manage.');
    }
    const state = await featurePermission(true);
    return ephemeralMessage(state === 'ready'
      ? 'Intendant has Administrator in this server. Open its dashboard and choose Setup to verify the rest of your settings.'
      : serverPermissionMessage(state));
  }
  if (commandName !== 'intendant' || (subcommand !== 'check' && subcommand !== 'preview')) {
    return ephemeralMessage(
      'Supported commands: `/intendant check` and `/intendant preview`.',
    );
  }

  const interactionId = payload.id;
  const guildId = payload.guild_id;
  if (!interactionId || !isValidSnowflake(interactionId)) {
    return errorResponse(400, 'Missing or invalid interaction ID.', 'INVALID_INTERACTION');
  }

  if (!guildId || !isValidSnowflake(guildId) || !payload.member) {
    return ephemeralMessage(
      '`/intendant check` can only be executed inside a Discord server.',
    );
  }

  const actorId = payload.member.user?.id ?? 'unknown';
  const actorLabel =
    payload.member.user?.global_name ??
    payload.member.user?.username ??
    'Unknown Discord member';

  try {
    const existing = await getAuditEventByInteraction(env.DB, guildId, interactionId);
    if (existing) {
      return ephemeralMessage(
        `Intendant check (already recorded for this interaction)\n` +
          `Outcome: ${existing.outcome}\n` +
          `Summary: ${existing.summary}`,
      );
    }
  } catch {
    return ephemeralMessage(
      'Intendant persistence (D1) is currently unavailable. No diagnostic audit record was saved.',
    );
  }

  const nowIso = new Date(options.nowMs ?? Date.now()).toISOString();

  if (!hasActorManagementPermission(payload.member.permissions)) {
    try {
      await insertAuditEventIdempotent(env.DB, {
        id: crypto.randomUUID(),
        guildId,
        interactionId,
        source: 'interaction',
        action: 'intendant.check',
        actorUserId: actorId,
        actorLabel,
        outcome: 'denied',
        summary: 'Actor lacked Manage Server or Administrator permission at interaction time.',
        createdAt: nowIso,
      });
    } catch {
      return ephemeralMessage(
        'Access denied, and audit persistence (D1) was unavailable.',
      );
    }

    return ephemeralMessage(
      'Access denied: you need Manage Server or Administrator permission to run `/intendant` commands.',
    );
  }

  if (subcommand === 'preview') {
    const state = await featurePermission();
    if (state !== 'ready') return ephemeralMessage(serverPermissionMessage(state));
    const rawEvent = subcommandOption?.options?.find((opt) => opt.name === 'event')?.value ?? 'join';
    const eventKind = isBannerEvent(rawEvent) ? rawEvent : 'join';
    const ruleId = 'announcement-' + eventKind;
    const [guildRow, ruleRow] = await Promise.all([
      env.DB.prepare('SELECT name FROM guilds WHERE id = ?').bind(guildId).first<{ name: string }>(),
      env.DB.prepare(`SELECT r.name, r.enabled, r.dm_enabled, r.channel_id, r.template_id, r.artwork_json,
          v.message_mode, v.payload_json, v.sample_vars_json
        FROM announcement_rules r
        JOIN embed_template_revisions v ON v.id = r.revision_id AND v.guild_id = r.guild_id AND v.template_id = r.template_id
        WHERE r.guild_id = ? AND r.id = ?`).bind(guildId, ruleId).first<{
          name: string; enabled: number; dm_enabled: number; channel_id: string; template_id: string; artwork_json: string | null;
          message_mode: EmbedMessageMode; payload_json: string; sample_vars_json: string;
        }>(),
    ]);
    if (!ruleRow) {
      return ephemeralMessage(`No saved **${bannerEvents[eventKind].title}** announcement found for this server.`);
    }
    let previewText = '(Could not parse saved message.)';
    try {
      const payloadJson: unknown = JSON.parse(ruleRow.payload_json);
      const metadata = JSON.parse(ruleRow.sample_vars_json) as { __announcementMode?: unknown };
      const message = ruleRow.template_id === bannerInlineTemplateId(guildId) && metadata?.__announcementMode
        ? parseAnnouncementMessage({ mode: metadata.__announcementMode, draft: payloadJson })
        : announcementMessageFromRevision(ruleRow.message_mode, payloadJson);
      if (message) {
        const values = bannerVariables({
          memberId: actorId,
          profile: { displayName: actorLabel, username: payload.member.user?.username ?? actorLabel },
          guildId,
          guildName: guildRow?.name ?? 'This server',
          kind: eventKind,
          title: ruleRow.name,
          at: options.nowMs ?? Date.now(),
        });
        const validated = validateAnnouncementMessage(message, values, Boolean(ruleRow.artwork_json));
        previewText = validated.rendered.content?.trim()
          || validated.rendered.embeds[0]?.title
          || validated.rendered.embeds[0]?.description
          || '(Rich message / Components V2 configured)';
      }
    } catch { /* Keep fallback notice */ }
    const stateLabel = ruleRow.enabled === 1 ? 'On' : 'Off';
    const dmLabel = (eventKind === 'join' || eventKind === 'ban') && ruleRow.dm_enabled === 1 ? ' · DM copy: On' : '';
    const bannerLabel = ruleRow.artwork_json ? ' · Banner: WebP attached' : '';
    return ephemeralMessage(
      `**${bannerEvents[eventKind].title} preview** (${stateLabel} · <#${ruleRow.channel_id}>${dmLabel}${bannerLabel})\n\n${previewText}`,
    );
  }

  let diagnosticsEnabled: boolean;
  try {
    diagnosticsEnabled = await isGuildDiagnosticsEnabled(env.DB, guildId);
  } catch {
    return ephemeralMessage(
      'Intendant persistence (D1) is currently unavailable. Diagnostic aborted without claiming completion.',
    );
  }

  if (!diagnosticsEnabled) {
    try {
      await insertAuditEventIdempotent(env.DB, {
        id: crypto.randomUUID(),
        guildId,
        interactionId,
        source: 'interaction',
        action: 'intendant.check',
        actorUserId: actorId,
        actorLabel,
        outcome: 'disabled',
        summary: 'Diagnostics module is disabled for this server.',
        createdAt: nowIso,
      });
    } catch {
      return ephemeralMessage(
        'Diagnostics is disabled, and D1 audit persistence failed.',
      );
    }

    return ephemeralMessage(
      'Diagnostics is currently disabled for this server in Intendant. Outcome recorded as `disabled`.',
    );
  }

  // Keep Discord REST inspection bounded to 1800ms so we stay safely inside Discord's 3-second deadline.
  const fetcher = options.fetcher ?? fetch;
  const botAccess = await inspectBotInstallation(env, guildId, fetcher, 1800);

  const outcome: AuditOutcome =
    botAccess.diagnosticStatus === 'healthy'
      ? 'ok'
      : botAccess.diagnosticStatus === 'missing_permissions'
        ? 'missing_permissions'
        : botAccess.diagnosticStatus === 'not_installed'
          ? 'not_installed'
          : botAccess.diagnosticStatus === 'unavailable'
            ? 'unavailable'
            : 'unknown';

  const isSuccessfulCheck =
    botAccess.installationStatus === 'installed' ||
    botAccess.installationStatus === 'not_installed';

  try {
    await upsertGuildDiagnostic(env.DB, {
      guildId,
      name: botAccess.guildNameFromBot ?? `Guild ${guildId}`,
      iconHash: botAccess.guildIconFromBot,
      bannerHash: botAccess.guildBannerFromBot,
      splashHash: botAccess.guildSplashFromBot,
      installed: botAccess.installationStatus === 'installed',
      isSuccessfulCheck,
      diagnosticStatus: botAccess.diagnosticStatus,
      summary: botAccess.summary,
      hasAdministrator: botAccess.hasAdministratorGrant === true,
      checkedAt: nowIso,
    });

    const auditInsert = await insertAuditEventIdempotent(env.DB, {
      id: crypto.randomUUID(),
      guildId,
      interactionId,
      source: 'interaction',
      action: 'intendant.check',
      actorUserId: actorId,
      actorLabel,
      outcome,
      summary: botAccess.summary,
      detail: {
        installationStatus: botAccess.installationStatus,
        hasAdministratorGrant: botAccess.hasAdministratorGrant,
      },
      createdAt: nowIso,
    });

    await syncGuildIssuesFromCheck(env.DB, {
      guildId,
      botAccess,
      diagnosticsEnabled,
      checkedAt: nowIso,
      auditEventId: auditInsert.record.id,
    });
  } catch {
    return ephemeralMessage(
      'Diagnostic ran, but D1 audit persistence failed. Nothing was marked complete.',
    );
  }

  return ephemeralMessage(
    `Intendant Phase 0 diagnostic\n` +
      `Installation: ${botAccess.installationStatus}\n` +
      `Outcome: ${outcome}\n` +
      `Details: ${botAccess.summary}`,
  );
}
