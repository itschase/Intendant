import { parseReviewCustomId, SITE_REVIEW_MODAL_PREFIX } from '../../shared/site-access';
import type { FetchLike } from './discord-api';
import { isConfiguredValue, jsonResponse } from './http';
import { isMasterAdministrator, type SiteAccessNotificationDeliveryRow } from './site-access';
import { decideSiteApplication } from './site-decisions';
import type { Env } from '../types';

const INTERACTION_RESPONSE_CHANNEL_MESSAGE = 4;
const INTERACTION_RESPONSE_MODAL = 9;
const EPHEMERAL_FLAG = 64;

function ephemeral(content: string): Response {
  return jsonResponse({
    type: INTERACTION_RESPONSE_CHANNEL_MESSAGE,
    data: {
      content,
      flags: EPHEMERAL_FLAG,
      allowed_mentions: { parse: [] },
    },
  });
}

export interface SiteReviewInteractionPayload {
  token?: string;
  type?: number;
  guild_id?: string;
  channel_id?: string;
  channel?: { id?: string };
  message?: { id?: string };
  member?: { user?: { id?: string; username?: string; global_name?: string | null } };
  user?: { id?: string; username?: string; global_name?: string | null };
  data?: {
    custom_id?: string;
    components?: Array<{
      type?: number;
      components?: Array<{ custom_id?: string; value?: string }>;
    }>;
  };
}

function resolveAppOriginFromEnv(env: Env): string {
  if (isConfiguredValue(env.APP_ORIGIN)) {
    try {
      return new URL(env.APP_ORIGIN).origin;
    } catch {
      // ignore
    }
  }
  return 'https://intendant.example';
}

export async function handleSiteAccessReviewInteraction(
  payload: SiteReviewInteractionPayload,
  env: Env,
  fetcher: FetchLike = fetch,
  context?: { waitUntil(promise: Promise<unknown>): void },
): Promise<Response> {
  const actorId = payload.member?.user?.id ?? payload.user?.id ?? null;
  if (!isMasterAdministrator(actorId, env)) {
    return ephemeral('Access denied: only the Intendant service administrator can act on site access cards.');
  }

  const customId = payload.data?.custom_id ?? '';
  const action = parseReviewCustomId(customId)?.action;
  if (context && payload.token && isConfiguredValue(env.DISCORD_CLIENT_ID) &&
    (payload.type === 5 || (payload.type === 3 && (action === 'approve' || action === 'deny')))) {
    // Acknowledge immediately; durable decision + optional Discord readback can
    // finish outside Discord's response deadline. Modal-opening buttons stay synchronous.
    context.waitUntil((async () => {
      const response = await handleSiteAccessReviewInteraction(payload, env, fetcher);
      const result = await response.json() as { data?: Record<string, unknown> };
      if (!result.data) return;
      await fetcher(`https://discord.com/api/v10/webhooks/${encodeURIComponent(env.DISCORD_CLIENT_ID!)}/${encodeURIComponent(payload.token!)}/messages/@original`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(result.data), redirect: 'manual', signal: AbortSignal.timeout(5000),
      });
    })().catch(() => { /* The decision remains in D1; reconciliation is explicit. */ }));
    return jsonResponse({ type: 5, data: { flags: EPHEMERAL_FLAG } });
  }

  // Handle modal submit (`type === 5`) for Deny with note or Revoke confirmation
  if (payload.type === 5 && customId.startsWith(SITE_REVIEW_MODAL_PREFIX)) {
    const stripped = customId.slice(SITE_REVIEW_MODAL_PREFIX.length);
    const [action, appId, revStr] = stripped.split(':');
    const rev = Number.parseInt(revStr ?? '', 10);
    if (
      (action !== 'deny_note' && action !== 'revoke_confirm') ||
      !appId ||
      appId === 'synthetic_test' ||
      !Number.isSafeInteger(rev) || !/^[1-9]\d*$/.test(revStr ?? '')
    ) {
      return ephemeral('Invalid review modal submission.');
    }

    const inputs = new Map<string, string>();
    for (const row of payload.data?.components ?? []) {
      for (const comp of row.components ?? []) {
        if (comp.custom_id && typeof comp.value === 'string') {
          inputs.set(comp.custom_id, comp.value);
        }
      }
    }

    const publicReason = inputs.get('public_reason') ?? '';
    const internalNote = inputs.get('internal_note') ?? '';

    const deliveryRow = await env.DB.prepare(
      `SELECT * FROM site_access_notification_deliveries
       WHERE application_id = ? AND is_synthetic_test = 0`,
    )
      .bind(appId)
      .first<SiteAccessNotificationDeliveryRow>();

    if (
      !deliveryRow ||
      payload.guild_id !== deliveryRow.guild_id ||
      (payload.channel_id ?? payload.channel?.id) !== deliveryRow.channel_id ||
      !deliveryRow.discord_message_id || deliveryRow.discord_message_id !== payload.message?.id
    ) {
      return ephemeral('This Discord message is not bound to an active application delivery record.');
    }

    const decided = await decideSiteApplication({
      env,
      applicationId: appId,
      action: action === 'deny_note' ? 'deny' : 'revoke',
      actorUserId: actorId!,
      actorSource: 'discord',
      expectedRevision: rev,
      internalNote: internalNote || null,
      publicReason: publicReason || null,
      appOrigin: resolveAppOriginFromEnv(env),
      fetcher,
    });

    if (!decided.ok) {
      return ephemeral(decided.message);
    }

    const label = decided.newStatus === 'denied' ? 'Denied' : 'Revoked';
    const syncNote = decided.discordSyncError
      ? ` Card update failed (${decided.discordSyncError}) — retry from Site administration.`
      : ' Review card updated.';
    return ephemeral(`Application ${appId} recorded as **${label}**.${syncNote}`);
  }

  // Handle component button click (`type === 3`)
  const parsed = parseReviewCustomId(customId);
  if (!parsed || parsed.applicationId === 'synthetic_test') {
    return ephemeral('This review button is either synthetic or unrecognized.');
  }

  // Verify the message/channel/guild association stored in D1
  const deliveryRow = await env.DB.prepare(
    `SELECT * FROM site_access_notification_deliveries
     WHERE application_id = ? AND is_synthetic_test = 0`,
  )
    .bind(parsed.applicationId)
    .first<SiteAccessNotificationDeliveryRow>();

  const channelId = payload.channel_id ?? payload.channel?.id;
  if (
    !deliveryRow ||
    payload.guild_id !== deliveryRow.guild_id ||
    channelId !== deliveryRow.channel_id ||
    !deliveryRow.discord_message_id || deliveryRow.discord_message_id !== payload.message?.id
  ) {
    return ephemeral('This button does not match the recorded review card destination.');
  }

  if (parsed.action === 'deny_note') {
    return jsonResponse({
      type: INTERACTION_RESPONSE_MODAL,
      data: {
        custom_id: `${SITE_REVIEW_MODAL_PREFIX}deny_note:${parsed.applicationId}:${parsed.revision}`,
        title: 'Deny access application',
        components: [
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: 'public_reason',
                label: 'Applicant-visible reason (optional)',
                style: 2,
                required: false,
                max_length: 300,
                placeholder: 'Shown to the applicant on the Apply status page if entered.',
              },
            ],
          },
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: 'internal_note',
                label: 'Private internal note (optional)',
                style: 2,
                required: false,
                max_length: 400,
                placeholder: 'Visible only to you in Site administration.',
              },
            ],
          },
        ],
      },
    });
  }

  if (parsed.action === 'revoke') {
    return jsonResponse({
      type: INTERACTION_RESPONSE_MODAL,
      data: {
        custom_id: `${SITE_REVIEW_MODAL_PREFIX}revoke_confirm:${parsed.applicationId}:${parsed.revision}`,
        title: 'Revoke dashboard access',
        components: [
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: 'public_reason',
                label: 'Applicant-visible reason (optional)',
                style: 2,
                required: false,
                max_length: 300,
                placeholder: 'Optional message shown if the user checks their status.',
              },
            ],
          },
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: 'internal_note',
                label: 'Private audit note (optional)',
                style: 2,
                required: false,
                max_length: 400,
                placeholder: 'Visible only in Site administration.',
              },
            ],
          },
        ],
      },
    });
  }

  const decided = await decideSiteApplication({
    env,
    applicationId: parsed.applicationId,
    action: parsed.action === 'approve' ? 'approve' : 'deny',
    actorUserId: actorId!,
    actorSource: 'discord',
    expectedRevision: parsed.revision,
    appOrigin: resolveAppOriginFromEnv(env),
    fetcher,
  });

  if (!decided.ok) {
    return ephemeral(decided.message);
  }

  const label = decided.newStatus === 'approved' ? 'Approved' : 'Denied';
  const syncNote = decided.discordSyncError
    ? ` Card edit failed (${decided.discordSyncError}) — retry from Site administration.`
    : ' Review card updated.';
  return ephemeral(`Application for **@${decided.application.username}** marked **${label}**.${syncNote}`);
}
