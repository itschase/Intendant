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
import { syncGuildIssuesFromCheck } from '../lib/issues';
import type { Env } from '../types';

const INTERACTION_RESPONSE_PONG = 1;
const INTERACTION_RESPONSE_MESSAGE = 4;
const EPHEMERAL_FLAG = 64;

interface DiscordInteractionPayload {
  id?: string;
  type?: number;
  guild_id?: string;
  data?: {
    name?: string;
    options?: Array<{
      name?: string;
      type?: number;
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
  options: { fetcher?: FetchLike; nowMs?: number } = {},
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
  } catch {
    return errorResponse(400, 'Malformed interaction JSON.', 'INVALID_JSON');
  }

  if (payload.type === 1) {
    return jsonResponse({ type: INTERACTION_RESPONSE_PONG });
  }

  if (payload.type !== 2) {
    return ephemeralMessage('Unsupported Discord interaction type in Phase 0.');
  }

  const commandName = payload.data?.name;
  const subcommand = payload.data?.options?.[0]?.name;
  if (commandName !== 'intendant' || subcommand !== 'check') {
    return ephemeralMessage(
      'Only `/intendant check` is supported in Phase 0.',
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
      'Access denied: you need Manage Server or Administrator permission to run `/intendant check`.',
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
