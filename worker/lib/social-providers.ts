import { networkSocialDeliveryEligible } from './network-social-alerts';
import { createServerPermissionCheck } from './server-permission-lock';
import { isStudioScheduleDeliveryEnabled } from './studio-schedule-delivery';
import { resolveWideYouTubeThumbnail, youtubeThumbnailUrl } from './youtube-thumbnail';
import { resolveYouTubeChannel, safeYouTubeChannelAvatar } from './youtube-channel';
import { readSocialAlertMessage } from '../../shared/social-alert-message';
import { insertAuditEventIdempotent } from './db';
import { constantTimeEqual } from './crypto';
import type { FetchLike } from './discord-api';
import { isConfiguredValue } from './http';
import { safeFetchBounded, validateOutboundUrl } from './media-safety';
import {
  editPublishedDiscordMessage,
  publishTemplateRevisionToDiscord,
} from './publisher';
import type {
  PublishSenderMode,
  SocialAlertDeliveryRecord,
  SocialAlertRuleRecord,
  SocialDeliveryPage,
  SocialProviderCapability,
  SocialProviderId,
  SocialSourceRecord,
  SocialSubscriptionStatus,
  YouTubeSenderName,
  TemplateSampleVariables,
} from '../../shared/types';
import type { Env } from '../types';

const textEncoder = new TextEncoder();
const youtubeSenderNames = { provider: '{{youtube.provider_name}}', channel: '{{youtube.channel_name}}' } as const;

export function storeYouTubeSenderName(choice: YouTubeSenderName): string | null {
  return choice === 'webhook' ? null : youtubeSenderNames[choice];
}

function readYouTubeSenderName(value: string | null): YouTubeSenderName {
  return value === youtubeSenderNames.provider ? 'provider' : value === youtubeSenderNames.channel ? 'channel' : 'webhook';
}

export interface NormalizedSocialEvent {
  provider: SocialProviderId;
  externalSourceId: string;
  sourceHandle: string;
  externalEventId: string;
  dedupeKey: string;
  eventType: string;
  title: string;
  summary: string;
  category: string;
  authorName: string;
  authorAvatarUrl: string;
  url: string;
  thumbnailUrl: string;
  imageUrl: string;
  occurredAt: string;
  isMetadataUpdateOnly?: boolean;
}

export interface RawSocialSourceRow {
  id: string;
  provider: SocialProviderId;
  external_id: string;
  handle: string;
  display_name: string;
  canonical_url: string;
  subscription_id: string | null;
  subscription_status: SocialSubscriptionStatus;
  lease_expires_at: string | null;
  last_event_at: string | null;
  last_checked_at: string | null;
  last_error: string | null;
  etag: string | null;
  last_modified: string | null;
  metadata_json: string | null;
}

export interface RawSocialRuleJoinedRow {
  src_avatar_url?: string | null;
  network_source_rule_id?: string | null;
  network_source_guild_id?: string | null;
  network_configured_at?: string | null;
  id: string;
  guild_id: string;
  guild_name: string;
  source_id: string;
  provider: SocialProviderId;
  name: string;
  enabled: number;
  event_types_json: string;
  channel_id: string;
  channel_name: string;
  thread_id: string | null;
  template_id: string;
  revision_id: string;
  pinned_version: number;
  message_json?: string | null;
  latest_published_version: number;
  sender_mode: PublishSenderMode;
  webhook_id: string | null;
  sender_profile_id: string | null;
  sender_name_override: string | null;
  sender_avatar_override: string | null;
  allow_role_mentions_json: string;
  author_filter: string | null;
  keyword_filters_json: string;
  cooldown_seconds: number;
  offline_edit_enabled: number;
  last_received_at: string | null;
  last_delivered_at: string | null;
  last_live_publication_id: string | null;
  last_error: string | null;
  updated_at: string;
  src_external_id: string;
  src_handle: string;
  src_display_name: string;
  src_canonical_url: string;
  src_subscription_status: SocialSubscriptionStatus;
  src_lease_expires_at: string | null;
  src_last_event_at: string | null;
  src_last_checked_at: string | null;
  src_last_error: string | null;
}

export function getSocialProviderCapabilities(env: Env): SocialProviderCapability[] {
  const twitchReady =
    isConfiguredValue(env.TWITCH_CLIENT_ID) &&
    isConfiguredValue(env.TWITCH_CLIENT_SECRET) &&
    isConfiguredValue(env.TWITCH_EVENTSUB_SECRET);
  const ytSigned = isConfiguredValue(env.YOUTUBE_PUBSUB_SECRET);

  return [
    {
      provider: 'twitch',
      label: 'Twitch',
      transport: 'eventsub_webhook',
      ready: twitchReady,
      setupNote: twitchReady
        ? 'EventSub HMAC webhook active at /api/webhooks/twitch (supports live & opt-in offline message edits).'
        : 'Requires TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET, and TWITCH_EVENTSUB_SECRET on the Worker to accept EventSub webhooks.',
      eventTypes: [
        { id: 'live', label: 'Stream goes live' },
        { id: 'offline', label: 'Update message when stream goes offline' },
      ],
      accountRequirement: 'Twitch channel login or twitch.tv/<username>',
      freshnessNote: 'Real-time via Twitch EventSub webhooks (< 10 min replay window enforced).',
      sampleHandlePlaceholder: 'alderstreamer or https://twitch.tv/alderstreamer',
    },
    {
      provider: 'youtube',
      label: 'YouTube',
      transport: 'pubsub_atom',
      ready: ytSigned,
      setupNote: ytSigned
        ? 'Intendant registers and renews enabled YouTube uploads automatically.'
        : 'Set YOUTUBE_PUBSUB_SECRET on the Worker to receive signed YouTube updates.',
      eventTypes: [{ id: 'upload', label: 'New video upload (ignores title/description edits)' }],
      accountRequirement: 'YouTube @handle or channel URL',
      freshnessNote: 'Signed push is backed up by a bounded recent-upload check.',
      sampleHandlePlaceholder: '@creator or youtube.com/@creator',
    },
    {
      provider: 'rss',
      label: 'RSS / Atom Feed',
      transport: 'rss_poll',
      ready: true,
      setupNote: 'Polls HTTPS/HTTP feeds safely with SSRF checks, conditional ETag/Last-Modified, and GUID deduplication.',
      eventTypes: [{ id: 'post', label: 'New feed item' }],
      accountRequirement: 'Public RSS 2.0 or Atom XML feed URL',
      freshnessNote: 'Polled on schedule and on-demand with "Check now".',
      sampleHandlePlaceholder: 'https://status.example.com/feed.xml',
    },
    {
      provider: 'github',
      label: 'GitHub Releases',
      transport: 'rest_poll',
      ready: true,
      setupNote: 'Polls public GitHub repository releases via api.github.com.',
      eventTypes: [{ id: 'release', label: 'Published release' }],
      accountRequirement: 'owner/repo or https://github.com/owner/repo',
      freshnessNote: 'Polled on schedule and on-demand with "Check now".',
      sampleHandlePlaceholder: 'itschase/Intendant',
    },
    {
      provider: 'bluesky',
      label: 'Bluesky',
      transport: 'rest_poll',
      ready: true,
      setupNote: 'Polls public ATProto author feeds via public.api.bsky.app.',
      eventTypes: [{ id: 'post', label: 'New public post' }],
      accountRequirement: 'Bluesky handle (e.g. alder.bsky.social)',
      freshnessNote: 'Polled on schedule and on-demand with "Check now".',
      sampleHandlePlaceholder: 'alder.bsky.social',
    },
    {
      provider: 'kick',
      label: 'Kick',
      transport: 'oauth_eventsub',
      ready: false,
      setupNote: 'Kick live delivery is pending webhook integration.',
      eventTypes: [{ id: 'live', label: 'Stream goes live' }],
      accountRequirement: 'Kick channel slug or https://kick.com/<slug>',
      freshnessNote: 'Requires registered Kick app webhook credentials.',
      sampleHandlePlaceholder: 'channelname',
    },
  ];
}

export async function resolveSocialSourceInput(
  provider: SocialProviderId,
  rawInput: string,
  fetcher: FetchLike = fetch,
): Promise<
  | {
      ok: true;
      externalId: string;
      handle: string;
      displayName: string;
      canonicalUrl: string;
      avatarUrl?: string;
    }
  | { ok: false; error: string; retryable?: boolean }> {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 500) {
    return { ok: false, error: 'Enter a creator handle, channel ID, or feed URL.' };
  }

  if (provider === 'twitch') {
    let login = trimmed.replace(/^@/, '');
    if (/^https?:\/\//i.test(login)) {
      const check = validateOutboundUrl(login, { allowHttp: false });
      if (!check.ok) return { ok: false, error: check.error };
      if (!/^(?:www\.)?twitch\.tv$/i.test(check.url.hostname)) {
        return { ok: false, error: 'Enter a twitch.tv channel URL or Twitch username.' };
      }
      login = check.url.pathname.split('/').filter(Boolean)[0] ?? '';
    }
    login = login.toLowerCase();
    if (!/^[a-z0-9_]{3,32}$/.test(login)) {
      return { ok: false, error: 'Invalid Twitch username (3-32 letters, numbers, or underscores).' };
    }
    return {
      ok: true,
      externalId: login,
      handle: login,
      displayName: login,
      canonicalUrl: `https://twitch.tv/${login}`,
    };
  }

  if (provider === 'youtube') return resolveYouTubeChannel(trimmed, fetcher);

  if (provider === 'rss') {
    const check = validateOutboundUrl(trimmed, { allowHttp: true, blockSvg: true });
    if (!check.ok) {
      return { ok: false, error: check.error };
    }
    const urlStr = check.url.toString();
    return {
      ok: true,
      externalId: urlStr,
      handle: check.url.hostname + check.url.pathname,
      displayName: check.url.hostname,
      canonicalUrl: urlStr,
    };
  }

  if (provider === 'github') {
    let repoPath = trimmed;
    if (/^https?:\/\//i.test(trimmed)) {
      const check = validateOutboundUrl(trimmed, { allowHttp: false });
      if (!check.ok) return { ok: false, error: check.error };
      if (!/^(?:www\.)?github\.com$/i.test(check.url.hostname)) {
        return { ok: false, error: 'Enter owner/repo or a github.com repository URL.' };
      }
      const parts = check.url.pathname.split('/').filter(Boolean);
      if (parts.length < 2) {
        return { ok: false, error: 'Include both owner and repository name (owner/repo).' };
      }
      repoPath = `${parts[0]}/${parts[1]}`;
    }
    if (!/^[A-Za-z0-9_.-]{1,64}\/[A-Za-z0-9_.-]{1,100}$/.test(repoPath)) {
      return { ok: false, error: 'Repository must use owner/repo format.' };
    }
    return {
      ok: true,
      externalId: repoPath.toLowerCase(),
      handle: repoPath,
      displayName: repoPath,
      canonicalUrl: `https://github.com/${repoPath}`,
    };
  }

  if (provider === 'bluesky') {
    let handle = trimmed.replace(/^@/, '');
    if (/^https?:\/\//i.test(handle)) {
      const check = validateOutboundUrl(handle, { allowHttp: false });
      if (!check.ok) return { ok: false, error: check.error };
      const match = check.url.pathname.match(/\/profile\/([^/]+)/);
      handle = match ? match[1] : '';
    }
    handle = handle.toLowerCase();
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(handle)) {
      return { ok: false, error: 'Enter a valid Bluesky handle such as name.bsky.social.' };
    }
    return {
      ok: true,
      externalId: handle,
      handle,
      displayName: `@${handle}`,
      canonicalUrl: `https://bsky.app/profile/${handle}`,
    };
  }

  // Kick
  let slug = trimmed.replace(/^@/, '');
  if (/^https?:\/\//i.test(slug)) {
    const check = validateOutboundUrl(slug, { allowHttp: false });
    if (!check.ok) return { ok: false, error: check.error };
    if (!/^(?:www\.)?kick\.com$/i.test(check.url.hostname)) {
      return { ok: false, error: 'Enter a kick.com channel URL or channel slug.' };
    }
    slug = check.url.pathname.split('/').filter(Boolean)[0] ?? '';
  }
  slug = slug.toLowerCase();
  if (!/^[a-z0-9_-]{2,40}$/.test(slug)) {
    return { ok: false, error: 'Invalid Kick channel slug.' };
  }
  return {
    ok: true,
    externalId: slug,
    handle: slug,
    displayName: slug,
    canonicalUrl: `https://kick.com/${slug}`,
  };
}

export function mapSocialSourceRow(row: RawSocialSourceRow): SocialSourceRecord {
  return {
    id: row.id,
    provider: row.provider,
    externalId: row.external_id,
    handle: row.handle,
    displayName: row.display_name,
    canonicalUrl: row.canonical_url,
    subscriptionStatus: row.subscription_status,
    leaseExpiresAt: row.lease_expires_at,
    lastEventAt: row.last_event_at,
    lastCheckedAt: row.last_checked_at,
    lastError: row.last_error,
  };
}

export function mapSocialRuleRow(row: RawSocialRuleJoinedRow): SocialAlertRuleRecord {
  return {
    ...(row.network_source_rule_id ? { networkDestination: true } : {}),
    id: row.id,
    guildId: row.guild_id,
    sourceId: row.source_id,
    provider: row.provider,
    name: row.name,
    enabled: row.enabled === 1,
    eventTypes: JSON.parse(row.event_types_json) as string[],
    channelId: row.channel_id,
    channelName: row.channel_name,
    threadId: row.thread_id,
    templateId: row.template_id,
    revisionId: row.revision_id,
    pinnedVersion: row.pinned_version,
    message: row.message_json ? readSocialAlertMessage(JSON.parse(row.message_json)) : null,
    latestPublishedVersion: row.latest_published_version,
    senderMode: row.sender_mode,
    webhookId: row.webhook_id,
    senderProfileId: row.sender_profile_id,
    youtubeSenderName: row.provider === 'youtube' ? readYouTubeSenderName(row.sender_name_override) : undefined,
    senderNameOverride: row.provider === 'youtube' && readYouTubeSenderName(row.sender_name_override) !== 'webhook'
      ? null : row.sender_name_override,
    senderAvatarOverride: row.sender_avatar_override,
    allowRoleMentions: JSON.parse(row.allow_role_mentions_json) as string[],
    authorFilter: row.author_filter,
    keywordFilters: JSON.parse(row.keyword_filters_json) as string[],
    cooldownSeconds: row.cooldown_seconds,
    offlineEditEnabled: row.offline_edit_enabled === 1,
    lastReceivedAt: row.last_received_at,
    lastDeliveredAt: row.last_delivered_at,
    lastError: row.last_error,
    source: {
      id: row.source_id,
      provider: row.provider,
      externalId: row.src_external_id,
      handle: row.src_handle,
      displayName: row.src_display_name,
      canonicalUrl: row.src_canonical_url,
      avatarUrl: safeYouTubeChannelAvatar(row.src_avatar_url),
      subscriptionStatus: row.src_subscription_status,
      leaseExpiresAt: row.src_lease_expires_at,
      lastEventAt: row.src_last_event_at,
      lastCheckedAt: row.src_last_checked_at,
      lastError: row.src_last_error,
    },
    updatedAt: row.updated_at,
  };
}

export async function listGuildSocialRules(
  db: D1Database,
  guildId: string,
): Promise<SocialAlertRuleRecord[]> {
  const rows = await db
    .prepare(
      `SELECT r.id, r.guild_id, COALESCE(g.name, r.guild_id) AS guild_name,
              r.source_id, r.provider, r.name, CASE WHEN r.network_source_rule_id IS NOT NULL THEN r.network_enabled ELSE r.enabled END AS enabled, r.event_types_json,
              r.channel_id, r.channel_name, r.thread_id, r.template_id, r.revision_id,
              COALESCE(rev.version, 1) AS pinned_version,
              json_extract(rev.payload_json, '$.socialMessage') AS message_json,
              CASE WHEN r.provider = 'youtube' AND json_valid(s.metadata_json)
                THEN json_extract(s.metadata_json, '$.channelAvatarUrl') END AS src_avatar_url,
              COALESCE(tpl.published_version, 1) AS latest_published_version,
              r.sender_mode, r.webhook_id, r.sender_profile_id,
              r.sender_name_override, r.sender_avatar_override,
              r.allow_role_mentions_json, r.author_filter, r.keyword_filters_json,
              r.cooldown_seconds, r.offline_edit_enabled, r.last_received_at,
              r.last_delivered_at, r.last_live_publication_id, r.last_error, r.updated_at,
              r.network_source_rule_id, r.network_configured_at, (SELECT guild_id FROM social_alert_rules WHERE id = r.network_source_rule_id) AS network_source_guild_id,
              s.external_id AS src_external_id, s.handle AS src_handle,
              s.display_name AS src_display_name, s.canonical_url AS src_canonical_url,
              s.subscription_status AS src_subscription_status,
              s.lease_expires_at AS src_lease_expires_at,
              s.last_event_at AS src_last_event_at,
              s.last_checked_at AS src_last_checked_at,
              s.last_error AS src_last_error
       FROM social_alert_rules r
       JOIN social_sources s ON s.id = r.source_id
       LEFT JOIN guilds g ON g.id = r.guild_id
       LEFT JOIN embed_template_revisions rev ON rev.id = r.revision_id
       LEFT JOIN embed_templates tpl ON tpl.id = r.template_id
       WHERE r.guild_id = ?
       ORDER BY r.updated_at DESC`,
    )
    .bind(guildId)
    .all<RawSocialRuleJoinedRow>();

  return rows.results.map(mapSocialRuleRow);
}

export async function listGuildSocialDeliveries(
  db: D1Database,
  guildId: string,
  limit = 5,
  offset = 0,
  provider?: SocialProviderId,
  includeRemoved = true,
): Promise<SocialAlertDeliveryRecord[]> {
  const rows = await db
    .prepare(
      `SELECT d.id, d.guild_id, d.rule_id, COALESCE(r.name, d.rule_id) AS rule_name,
              COALESCE(r.provider, evt.provider, 'rss') AS provider,
              d.provider_event_id,
              COALESCE(json_extract(evt.normalized_payload_json, '$.title'), evt.external_event_id, 'Event') AS event_title,
              d.publication_id, CASE WHEN d.status = 'sent' AND p.status = 'edited' THEN 'edited' ELSE d.status END AS status,
              d.discord_message_id, d.error_message,
              d.created_at, CASE WHEN p.status = 'edited' THEN p.updated_at ELSE d.updated_at END AS updated_at,
              p.status AS publication_status, p.is_test,
              CASE WHEN d.status IN ('sent','edited') AND p.status IN ('sent','edited')
                 AND p.actor_user_id = 'system_social' AND p.message_mode = 'components_v2'
                 AND p.discord_message_id IS NOT NULL AND evt.provider IS NOT NULL
                 AND (json_type(CASE WHEN json_valid(p.payload_snapshot_json) THEN p.payload_snapshot_json ELSE '{}' END, '$.socialMessage') = 'object'
                   OR json_type(CASE WHEN json_valid(rev.payload_json) THEN rev.payload_json ELSE '{}' END, '$.socialMessage') = 'object')
                THEN 1 ELSE 0 END AS can_edit
       FROM social_alert_deliveries d
       LEFT JOIN embed_publications p ON p.id = d.publication_id AND p.guild_id = d.guild_id
       LEFT JOIN embed_template_revisions rev ON rev.id = p.revision_id AND rev.guild_id = d.guild_id AND rev.template_id = p.template_id
       LEFT JOIN social_alert_rules r ON r.id = d.rule_id
       LEFT JOIN social_provider_events evt ON evt.id = d.provider_event_id
       WHERE d.guild_id = ? AND (? IS NULL OR COALESCE(r.provider, evt.provider, 'rss') = ?)
         AND (? = 1 OR p.status IS NULL OR p.status <> 'deleted')
       ORDER BY d.created_at DESC, d.rowid DESC
       LIMIT ? OFFSET ?`,
    )
    .bind(guildId, provider ?? null, provider ?? null, includeRemoved ? 1 : 0, limit, offset)
    .all<{
      id: string;
      guild_id: string;
      rule_id: string;
      rule_name: string;
      provider: SocialProviderId;
      provider_event_id: string;
      event_title: string;
      publication_id: string | null;
      status: SocialAlertDeliveryRecord['status'];
      publication_status: string | null;
      is_test: number | null;
      can_edit: number;
      discord_message_id: string | null;
      error_message: string | null;
      created_at: string;
      updated_at: string;
    }>();

  return rows.results.map((r) => ({
    id: r.id,
    guildId: r.guild_id,
    ruleId: r.rule_id,
    ruleName: r.rule_name,
    provider: r.provider,
    providerEventId: r.provider_event_id,
    eventTitle: r.event_title,
    publicationId: r.publication_id,
    status: r.status,
    isTest: r.is_test === 1,
    messageRemoved: r.publication_status === 'deleted',
    canEdit: r.can_edit === 1,
    discordMessageId: r.discord_message_id,
    errorMessage: r.error_message,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function listGuildSocialDeliveryPage(
  db: D1Database, guildId: string, requestedPage: number, provider?: SocialProviderId, includeRemoved = false,
): Promise<SocialDeliveryPage> {
  const pageSize = 5;
  const counted = await db.prepare(
    `SELECT count(*) AS total
     FROM social_alert_deliveries d
     LEFT JOIN embed_publications p ON p.id = d.publication_id AND p.guild_id = d.guild_id
     LEFT JOIN social_alert_rules r ON r.id = d.rule_id
     LEFT JOIN social_provider_events evt ON evt.id = d.provider_event_id
     WHERE d.guild_id = ? AND (? IS NULL OR COALESCE(r.provider, evt.provider, 'rss') = ?)
       AND (? = 1 OR p.status IS NULL OR p.status <> 'deleted')`,
  ).bind(guildId, provider ?? null, provider ?? null, includeRemoved ? 1 : 0).first<{ total: number }>();
  const total = counted?.total ?? 0;
  const page = Math.max(1, Math.min(requestedPage, Math.ceil(total / pageSize)));
  return { deliveries: await listGuildSocialDeliveries(db, guildId, pageSize, (page - 1) * pageSize, provider, includeRemoved), total, page, pageSize };
}

async function computeHmacHex(secret: string, message: string, algorithm: 'SHA-256' | 'SHA-1' = 'SHA-256'): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: algorithm },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, textEncoder.encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyTwitchEventSubRequest(params: {
  headers: Headers;
  rawBody: string;
  secret: string;
  nowMs?: number;
}): Promise<
  | {
      ok: true;
      messageId: string;
      messageTimestamp: string;
      messageType: 'webhook_callback_verification' | 'notification' | 'revocation';
      payload: Record<string, unknown>;
    }
  | { ok: false; status: number; code: string; error: string }
> {
  const msgId = params.headers.get('Twitch-Eventsub-Message-Id');
  const msgTimestamp = params.headers.get('Twitch-Eventsub-Message-Timestamp');
  const msgSignature = params.headers.get('Twitch-Eventsub-Message-Signature');
  const msgType = params.headers.get('Twitch-Eventsub-Message-Type');

  if (!msgId || !msgTimestamp || !msgSignature || !msgType) {
    return {
      ok: false,
      status: 400,
      code: 'MISSING_EVENTSUB_HEADERS',
      error: 'Missing required Twitch EventSub headers.',
    };
  }

  const parsedMs = Date.parse(msgTimestamp);
  const nowMs = params.nowMs ?? Date.now();
  if (Number.isNaN(parsedMs) || Math.abs(nowMs - parsedMs) > 10 * 60 * 1000) {
    return {
      ok: false,
      status: 403,
      code: 'REPLAY_WINDOW_EXCEEDED',
      error: 'Twitch EventSub timestamp is outside the 10-minute replay window.',
    };
  }

  const expectedHex = await computeHmacHex(params.secret, `${msgId}${msgTimestamp}${params.rawBody}`, 'SHA-256');
  const expectedHeader = `sha256=${expectedHex}`;
  if (!constantTimeEqual(expectedHeader, msgSignature.toLowerCase())) {
    return {
      ok: false,
      status: 403,
      code: 'INVALID_SIGNATURE',
      error: 'Invalid Twitch EventSub HMAC signature.',
    };
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(params.rawBody) as Record<string, unknown>;
  } catch {
    return { ok: false, status: 400, code: 'INVALID_JSON', error: 'Invalid EventSub JSON body.' };
  }

  if (
    msgType !== 'webhook_callback_verification' &&
    msgType !== 'notification' &&
    msgType !== 'revocation'
  ) {
    return { ok: false, status: 400, code: 'UNSUPPORTED_MESSAGE_TYPE', error: 'Unsupported EventSub message type.' };
  }

  return {
    ok: true,
    messageId: msgId,
    messageTimestamp: msgTimestamp,
    messageType: msgType,
    payload,
  };
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .trim();
}

function extractXmlTag(block: string, tagName: string): string {
  const escaped = tagName.replace(/[:.]/g, '\\$&');
  const match = block.match(new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i'));
  return match ? decodeXmlEntities(match[1]) : '';
}

function extractXmlAttr(block: string, tagName: string, attrName: string): string {
  const escaped = tagName.replace(/[:.]/g, '\\$&');
  const regex = new RegExp(`<${escaped}\\s+([^>]*?)\\/?>`, 'gi');
  let m: RegExpExecArray | null;
  while ((m = regex.exec(block)) !== null) {
    const attrs = m[1];
    const attrMatch = attrs.match(new RegExp(`${attrName}=["']([^"']+)["']`, 'i'));
    if (attrMatch) return decodeXmlEntities(attrMatch[1]);
  }
  return '';
}

export function parseYouTubeAtomNotification(xml: string): {
  channelId: string;
  videoId: string;
  title: string;
  authorName: string;
  url: string;
  thumbnailUrl: string;
  publishedAt: string;
  updatedAt: string;
  isMetadataUpdateOnly: boolean;
} | null {
  const entryMatch = xml.match(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/i);
  if (!entryMatch) return null;
  const entry = entryMatch[1];

  const videoId = extractXmlTag(entry, 'yt:videoId') || extractXmlTag(entry, 'id').replace(/^yt:video:/, '');
  const channelId = extractXmlTag(entry, 'yt:channelId');
  if (!videoId || !channelId) return null;

  const title = extractXmlTag(entry, 'title') || 'New video';
  const authorBlock = entry.match(/<author(?:\s[^>]*)?>([\s\S]*?)<\/author>/i)?.[1] ?? entry;
  const authorName = extractXmlTag(authorBlock, 'name') || channelId;
  const url = extractXmlAttr(entry, 'link', 'href') || `https://www.youtube.com/watch?v=${videoId}`;
  const published = extractXmlTag(entry, 'published') || new Date().toISOString();
  const updated = extractXmlTag(entry, 'updated') || published;

  const pubMs = Date.parse(published);
  const updMs = Date.parse(updated);
  const isMetadataUpdateOnly =
    !Number.isNaN(pubMs) && !Number.isNaN(updMs) && updMs - pubMs > 15 * 60 * 1000;

  return {
    channelId,
    videoId,
    title,
    authorName,
    url,
    thumbnailUrl: youtubeThumbnailUrl(videoId, 'mqdefault'),
    publishedAt: Number.isNaN(pubMs) ? new Date().toISOString() : new Date(pubMs).toISOString(),
    updatedAt: Number.isNaN(updMs) ? new Date().toISOString() : new Date(updMs).toISOString(),
    isMetadataUpdateOnly,
  };
}

export function parseRssOrAtomFeed(
  xml: string,
  source: RawSocialSourceRow,
): NormalizedSocialEvent[] {
  const items: NormalizedSocialEvent[] = [];
  const itemMatches = xml.match(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi);
  if (itemMatches && itemMatches.length > 0) {
    const channelTitle = extractXmlTag(xml.split(/<item/i)[0] ?? '', 'title') || source.display_name;
    for (const rawItem of itemMatches.slice(0, 5)) {
      const title = extractXmlTag(rawItem, 'title') || 'Feed update';
      const link = extractXmlTag(rawItem, 'link') || source.canonical_url;
      const guid = extractXmlTag(rawItem, 'guid') || link || title;
      const description = extractXmlTag(rawItem, 'description')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 360);
      const author = extractXmlTag(rawItem, 'dc:creator') || extractXmlTag(rawItem, 'author') || channelTitle;
      const pubDateRaw = extractXmlTag(rawItem, 'pubDate');
      const occurredAt = pubDateRaw && !Number.isNaN(Date.parse(pubDateRaw))
        ? new Date(pubDateRaw).toISOString()
        : new Date().toISOString();
      items.push({
        provider: 'rss',
        externalSourceId: source.external_id,
        sourceHandle: source.handle,
        externalEventId: guid,
        dedupeKey: `rss:${source.id}:${guid}`,
        eventType: 'post',
        title,
        summary: description || title,
        category: 'RSS Feed',
        authorName: author,
        authorAvatarUrl: '',
        url: link,
        thumbnailUrl: '',
        imageUrl: '',
        occurredAt,
      });
    }
    return items;
  }

  const entryMatches = xml.match(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi) ?? [];
  for (const rawEntry of entryMatches.slice(0, 5)) {
    const title = extractXmlTag(rawEntry, 'title') || 'Atom update';
    const link = extractXmlAttr(rawEntry, 'link', 'href') || source.canonical_url;
    const id = extractXmlTag(rawEntry, 'id') || link || title;
    const summary = (extractXmlTag(rawEntry, 'summary') || extractXmlTag(rawEntry, 'content'))
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 360);
    const author = extractXmlTag(rawEntry, 'name') || source.display_name;
    const dateRaw = extractXmlTag(rawEntry, 'published') || extractXmlTag(rawEntry, 'updated');
    const occurredAt = dateRaw && !Number.isNaN(Date.parse(dateRaw))
      ? new Date(dateRaw).toISOString()
      : new Date().toISOString();
    items.push({
      provider: 'rss',
      externalSourceId: source.external_id,
      sourceHandle: source.handle,
      externalEventId: id,
      dedupeKey: `rss:${source.id}:${id}`,
      eventType: 'post',
      title,
      summary: summary || title,
      category: 'Atom Feed',
      authorName: author,
      authorAvatarUrl: '',
      url: link,
      thumbnailUrl: '',
      imageUrl: '',
      occurredAt,
    });
  }
  return items;
}

export async function verifyYouTubeHubSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
): Promise<boolean> {
  if (!signatureHeader) return false;
  const trimmed = signatureHeader.trim().toLowerCase();
  if (trimmed.startsWith('sha256=')) {
    const expected = `sha256=${await computeHmacHex(secret, rawBody, 'SHA-256')}`;
    return constantTimeEqual(expected, trimmed);
  }
  if (trimmed.startsWith('sha1=')) {
    const expected = `sha1=${await computeHmacHex(secret, rawBody, 'SHA-1')}`;
    return constantTimeEqual(expected, trimmed);
  }
  return false;
}

export function buildSocialEventVariables(event: NormalizedSocialEvent): TemplateSampleVariables {
  return {
    'source.name': event.provider.charAt(0).toUpperCase() + event.provider.slice(1),
    'source.handle': event.sourceHandle,
    'author.name': event.authorName,
    'author.avatar_url': event.authorAvatarUrl,
    'event.title': event.title,
    'event.summary': event.summary,
    'event.url': event.url,
    'event.category': event.category,
    'event.type': event.eventType,
    'media.thumbnail_url': event.thumbnailUrl,
    'media.image_url': event.imageUrl,
    'timestamp.iso': event.occurredAt,
  };
}

export async function dispatchNormalizedSocialEvent(params: {
  env: Env;
  fetcher: FetchLike;
  appOrigin: string;
  sourceId: string;
  event: NormalizedSocialEvent;
  isTest?: boolean;
  targetRuleId?: string;
  sourceTransport?: 'feed';
  manualPost?: { pingRoles: boolean; actorLabel: string; resendId?: string; freshAfterId?: string };
}): Promise<{
  providerEventId: string;
  results: Array<{ guildId: string; ruleId: string; status: SocialAlertDeliveryRecord['status']; error?: string; deduplicated?: boolean }>;
}> {
  const { env, fetcher, appOrigin, sourceId } = params;
  const event = params.event.provider === 'youtube' && params.event.thumbnailUrl
    ? { ...params.event, thumbnailUrl: await resolveWideYouTubeThumbnail(params.event.externalEventId, fetcher) }
    : params.event;
  const nowIso = new Date().toISOString();
  const isTest = params.isTest === true;
  const manual = params.targetRuleId ? params.manualPost : undefined;
  const automated = !isTest && !manual;
  const eventDeliveryKey = event.dedupeKey + (manual?.resendId ? ':resend:' + manual.resendId
    : manual?.freshAfterId ? ':fresh:' + manual.freshAfterId : '');

  // Store normalized provider event (or deduplicate live event globally per source event)
  let providerEventId = `sevt_${crypto.randomUUID()}`;
  if (isTest) {
    await env.DB.prepare(
      `INSERT INTO social_provider_events (
         id, source_id, provider, external_event_id, event_type,
         dedupe_key, occurred_at, normalized_payload_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        providerEventId,
        sourceId,
        event.provider,
        event.externalEventId,
        event.eventType,
        `test:${providerEventId}`,
        event.occurredAt,
        JSON.stringify(event),
        nowIso,
      )
      .run();
  } else {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO social_provider_events (
         id, source_id, provider, external_event_id, event_type,
         dedupe_key, occurred_at, normalized_payload_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        providerEventId,
        sourceId,
        event.provider,
        event.externalEventId,
        event.eventType,
        event.dedupeKey,
        event.occurredAt,
        JSON.stringify(event),
        nowIso,
      )
      .run();

    const storedEvent = await env.DB.prepare(
      'SELECT id FROM social_provider_events WHERE dedupe_key = ?',
    )
      .bind(event.dedupeKey)
      .first<{ id: string }>();
    if (storedEvent) providerEventId = storedEvent.id;

    if (automated) await env.DB.prepare(params.sourceTransport === 'feed'
      ? 'UPDATE social_sources SET last_event_at = ?, updated_at = ? WHERE id = ?'
      : `UPDATE social_sources SET last_event_at = ?, subscription_status = 'active', last_error = NULL, updated_at = ? WHERE id = ?`)
      .bind(nowIso, nowIso, sourceId)
      .run();
  }

  // Load matching guild rules independently
  const sql = params.targetRuleId
    ? `SELECT r.id, r.guild_id, COALESCE(g.name, r.guild_id) AS guild_name,
              r.source_id, r.provider, r.name, CASE WHEN r.network_source_rule_id IS NOT NULL THEN r.network_enabled ELSE r.enabled END AS enabled, r.event_types_json,
              r.channel_id, r.channel_name, r.thread_id, r.template_id, r.revision_id,
              COALESCE(rev.version, 1) AS pinned_version,
              COALESCE(tpl.published_version, 1) AS latest_published_version,
              r.sender_mode, r.webhook_id, r.sender_profile_id,
              r.sender_name_override, r.sender_avatar_override,
              r.allow_role_mentions_json, r.author_filter, r.keyword_filters_json,
              r.cooldown_seconds, r.offline_edit_enabled, r.last_received_at,
              r.last_delivered_at, r.last_live_publication_id, r.last_error, r.updated_at,
              r.network_source_rule_id, r.network_configured_at, (SELECT guild_id FROM social_alert_rules WHERE id = r.network_source_rule_id) AS network_source_guild_id,
              s.external_id AS src_external_id, s.handle AS src_handle,
              s.display_name AS src_display_name, s.canonical_url AS src_canonical_url,
              CASE WHEN json_valid(s.metadata_json) THEN json_extract(s.metadata_json, '$.channelAvatarUrl') END AS src_avatar_url,
              s.subscription_status AS src_subscription_status,
              s.lease_expires_at AS src_lease_expires_at,
              s.last_event_at AS src_last_event_at,
              s.last_checked_at AS src_last_checked_at,
              s.last_error AS src_last_error
       FROM social_alert_rules r
       JOIN social_sources s ON s.id = r.source_id
       LEFT JOIN guilds g ON g.id = r.guild_id
       LEFT JOIN embed_template_revisions rev ON rev.id = r.revision_id
       LEFT JOIN embed_templates tpl ON tpl.id = r.template_id
       WHERE r.id = ? AND (r.network_source_rule_id IS NULL OR r.network_enabled = 1) AND ${networkSocialDeliveryEligible('r', true)}`
    : `SELECT r.id, r.guild_id, COALESCE(g.name, r.guild_id) AS guild_name,
              r.source_id, r.provider, r.name, CASE WHEN r.network_source_rule_id IS NOT NULL THEN r.network_enabled ELSE r.enabled END AS enabled, r.event_types_json,
              r.channel_id, r.channel_name, r.thread_id, r.template_id, r.revision_id,
              COALESCE(rev.version, 1) AS pinned_version,
              COALESCE(tpl.published_version, 1) AS latest_published_version,
              r.sender_mode, r.webhook_id, r.sender_profile_id,
              r.sender_name_override, r.sender_avatar_override,
              r.allow_role_mentions_json, r.author_filter, r.keyword_filters_json,
              r.cooldown_seconds, r.offline_edit_enabled, r.last_received_at,
              r.last_delivered_at, r.last_live_publication_id, r.last_error, r.updated_at,
              r.network_source_rule_id, r.network_configured_at, (SELECT guild_id FROM social_alert_rules WHERE id = r.network_source_rule_id) AS network_source_guild_id,
              s.external_id AS src_external_id, s.handle AS src_handle,
              s.display_name AS src_display_name, s.canonical_url AS src_canonical_url,
              CASE WHEN json_valid(s.metadata_json) THEN json_extract(s.metadata_json, '$.channelAvatarUrl') END AS src_avatar_url,
              s.subscription_status AS src_subscription_status,
              s.lease_expires_at AS src_lease_expires_at,
              s.last_event_at AS src_last_event_at,
              s.last_checked_at AS src_last_checked_at,
              s.last_error AS src_last_error
       FROM social_alert_rules r
       JOIN social_sources s ON s.id = r.source_id
       LEFT JOIN guilds g ON g.id = r.guild_id
       LEFT JOIN embed_template_revisions rev ON rev.id = r.revision_id
       LEFT JOIN embed_templates tpl ON tpl.id = r.template_id
       WHERE r.source_id = ? AND (r.network_source_rule_id IS NULL OR r.network_enabled = 1) AND ${networkSocialDeliveryEligible('r', true)}`;

  const rulesRes = await env.DB.prepare(sql)
    .bind(params.targetRuleId ?? sourceId)
    .all<RawSocialRuleJoinedRow>();

  const results: Array<{ guildId: string; ruleId: string; status: SocialAlertDeliveryRecord['status']; error?: string; deduplicated?: boolean }> = [];

  const checkServerPermission = createServerPermissionCheck(env, fetcher);
  const checkNetworkPermission = createServerPermissionCheck(env, fetcher, 1800, true);
  const deliverRule = async (rule: RawSocialRuleJoinedRow) => {
    if (automated && rule.network_configured_at) {
      const occurredAt = Date.parse(event.occurredAt);
      if (!Number.isFinite(occurredAt) || occurredAt < Date.parse(rule.network_configured_at)) return;
    }
    const ruleDedupeKey = isTest
      ? `test:${rule.id}:${providerEventId}`
      : `${rule.id}:${eventDeliveryKey}`;

    if (!isTest) {
      const existingDelivery = await env.DB.prepare(
        `SELECT id, status FROM social_alert_deliveries WHERE dedupe_key = ?`,
      )
        .bind(ruleDedupeKey)
        .first<{ id: string; status: SocialAlertDeliveryRecord['status'] }>();
      if (existingDelivery && (!manual || ['sent', 'edited', 'ambiguous', 'pending'].includes(existingDelivery.status))) {
        results.push({ guildId: rule.guild_id, ruleId: rule.id, status: existingDelivery.status, deduplicated: true });
        return;
      }
    }

    const recordDelivery = async (opts: {
      status: SocialAlertDeliveryRecord['status'];
      publicationId?: string | null;
      messageId?: string | null;
      errorMessage?: string | null;
    }) => {
      const delId = `sdel_${crypto.randomUUID()}`;
      await env.DB.prepare(
        `INSERT INTO social_alert_deliveries (
           id, guild_id, rule_id, provider_event_id, publication_id,
           dedupe_key, status, discord_message_id, error_message, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(dedupe_key) DO UPDATE SET publication_id = excluded.publication_id,
           status = excluded.status, discord_message_id = excluded.discord_message_id,
           error_message = excluded.error_message, updated_at = excluded.updated_at
         WHERE ? = 1 AND social_alert_deliveries.status NOT IN ('sent', 'edited', 'ambiguous', 'pending')`,
      )
        .bind(
          delId,
          rule.guild_id,
          rule.id,
          providerEventId,
          opts.publicationId ?? null,
          ruleDedupeKey,
          opts.status,
          opts.messageId ?? null,
          opts.errorMessage ?? null,
          nowIso,
          nowIso,
          manual ? 1 : 0,
        )
        .run();
      results.push({
        guildId: rule.guild_id,
        ruleId: rule.id,
        status: opts.status,
        error: opts.errorMessage ?? undefined,
      });
    };

    if (rule.network_source_rule_id) {
      const [sourcePermission, destinationPermission] = await Promise.all([
        rule.network_source_guild_id ? checkNetworkPermission(rule.network_source_guild_id) : 'unverified',
        checkNetworkPermission(rule.guild_id),
      ]);
      if (sourcePermission !== 'ready' || destinationPermission !== 'ready') {
        await recordDelivery({ status: 'blocked_permissions', errorMessage: sourcePermission !== 'ready'
          ? 'Could not verify bot access on the source server.'
          : 'Could not verify bot access on this destination server.' });
        return;
      }
    } else {
      const permission = await checkServerPermission(rule.guild_id);
      if (permission !== 'ready') {
        results.push({ guildId: rule.guild_id, ruleId: rule.id, status: 'blocked_permissions',
          error: permission === 'unverified' ? 'BOT_PERMISSIONS_UNVERIFIED' : 'BOT_ADMINISTRATOR_REQUIRED' });
        return;
      }
    }
    if (automated) await env.DB.prepare(
      `UPDATE social_alert_rules SET last_received_at = ? WHERE id = ?`,
    ).bind(nowIso, rule.id).run();

    if (automated && rule.enabled !== 1) {
      await recordDelivery({ status: 'paused', errorMessage: 'Alert rule is paused for this server.' });
      return;
    }

    const verifyNetworkDestination = rule.network_source_rule_id ? async (publicationId?: string) => Boolean(await env.DB.prepare(
      `SELECT 1 FROM social_alert_rules r WHERE r.id = ? AND r.network_enabled = 1 AND r.revision_id = ?
        AND r.channel_id = ? AND r.allow_role_mentions_json = ? AND r.network_configured_at IS ?
        AND (?6 IS NULL OR r.last_live_publication_id = ?6) AND ${networkSocialDeliveryEligible('r', true)}`,
    ).bind(rule.id, rule.revision_id, rule.channel_id, rule.allow_role_mentions_json, rule.network_configured_at,
      publicationId ?? null).first()) : undefined;
    // Event type matching (offline handled separately unless offline_edit_enabled)
    const eventTypes = JSON.parse(rule.event_types_json) as string[];
    if (event.eventType === 'offline' && rule.offline_edit_enabled === 1 && rule.last_live_publication_id) {
      const publicationId = rule.last_live_publication_id;
      const editOut = await editPublishedDiscordMessage({
        env,
        fetcher,
        appOrigin,
        guildId: rule.guild_id,
        guildName: rule.guild_name,
        publicationId,
        verifyDestination: verifyNetworkDestination && (() => verifyNetworkDestination(publicationId)),
        variables: buildSocialEventVariables(event),
        actorUserId: 'system_social',
        actorLabel: 'Social Alert Automation',
      });
      if (editOut.ok || editOut.code !== 'NETWORK_DESTINATION_CHANGED') {
        await env.DB.prepare(`UPDATE social_alert_rules SET last_live_publication_id = NULL, updated_at = ?
          WHERE id = ? AND last_live_publication_id = ?`).bind(nowIso, rule.id, publicationId).run();
      }
      await recordDelivery({
        status: editOut.ok ? 'edited' : 'failed',
        publicationId: editOut.publication?.id ?? publicationId,
        messageId: editOut.publication?.discordMessageId ?? null,
        errorMessage: editOut.ok ? null : editOut.error,
      });
      return;
    }

    if (automated && eventTypes.length > 0 && !eventTypes.includes(event.eventType)) {
      await recordDelivery({
        status: 'skipped_filter',
        errorMessage: `Event type "${event.eventType}" is not enabled on this rule.`,
      });
      return;
    }

    if (automated && rule.author_filter && rule.author_filter.trim()) {
      const needle = rule.author_filter.trim().toLowerCase();
      if (
        !event.authorName.toLowerCase().includes(needle) &&
        !event.sourceHandle.toLowerCase().includes(needle)
      ) {
        await recordDelivery({ status: 'skipped_filter', errorMessage: 'Author filter did not match.' });
        return;
      }
    }

    const keywords = JSON.parse(rule.keyword_filters_json) as string[];
    if (automated && keywords.length > 0) {
      const haystack = `${event.title}\n${event.summary}\n${event.category}`.toLowerCase();
      const matched = keywords.some((kw) => kw.trim() && haystack.includes(kw.trim().toLowerCase()));
      if (!matched) {
        await recordDelivery({ status: 'skipped_filter', errorMessage: 'Keyword filter did not match.' });
        return;
      }
    }

    if (automated && rule.cooldown_seconds > 0 && rule.last_delivered_at) {
      const elapsed = (Date.now() - Date.parse(rule.last_delivered_at)) / 1000;
      if (elapsed >= 0 && elapsed < rule.cooldown_seconds) {
        await recordDelivery({
          status: 'skipped_cooldown',
          errorMessage: `Skipped during ${rule.cooldown_seconds}s rule cooldown window.`,
        });
        return;
      }
    }

    const allowedRoles = manual && !manual.pingRoles ? [] : JSON.parse(rule.allow_role_mentions_json) as string[];
    const youtubeName = event.provider === 'youtube' && rule.sender_mode !== 'bot'
      ? readYouTubeSenderName(rule.sender_name_override) : 'webhook';
    const namedYouTubeSender = youtubeName !== 'webhook';
    const channelName = rule.src_display_name !== rule.src_external_id ? rule.src_display_name : event.authorName;
    const pubOut = await publishTemplateRevisionToDiscord({
      env,
      fetcher,
      appOrigin,
      guildId: rule.guild_id,
      guildName: rule.guild_name,
      actorUserId: 'system_social',
      actorLabel: manual ? 'Manual YouTube post by ' + manual.actorLabel : `Social Alert (${event.provider})`,
      templateId: rule.template_id,
      revisionId: rule.revision_id,
      channelId: rule.channel_id,
      threadId: rule.thread_id,
      senderMode: rule.sender_mode,
      webhookId: rule.webhook_id,
      senderProfileId: rule.sender_profile_id,
      senderNameOverride: youtubeName === 'provider' ? 'YouTube' : youtubeName === 'channel'
        ? channelName || 'YouTube' : rule.sender_name_override,
      senderAvatarOverride: namedYouTubeSender ? safeYouTubeChannelAvatar(rule.src_avatar_url) ?? rule.sender_avatar_override
        : rule.sender_avatar_override,
      allowedRoleIds: allowedRoles,
      variables: buildSocialEventVariables(event),
      youtubeThumbnailUrl: event.provider === 'youtube' ? event.thumbnailUrl : undefined,
      isTest,
      idempotencyKey: isTest ? null : `social:${rule.id}:${eventDeliveryKey}`,
      auditAction: isTest ? 'social.test_send' : 'social.deliver',
      verifyDestination: verifyNetworkDestination,
    });

    if (!pubOut.ok && pubOut.code === 'DELIVERY_IN_PROGRESS') {
      results.push({ guildId: rule.guild_id, ruleId: rule.id, status: 'pending', error: pubOut.error });
      return;
    }
    if (pubOut.ok) {
      if (pubOut.deduplicated && manual) {
        results.push({ guildId: rule.guild_id, ruleId: rule.id, status: 'sent', deduplicated: true });
        return;
      }
      if (automated) await env.DB.prepare(
        `UPDATE social_alert_rules
         SET last_delivered_at = ?,
             last_live_publication_id = CASE WHEN ? = 'live' AND offline_edit_enabled = 1 THEN ? ELSE last_live_publication_id END,
             last_error = NULL,
             updated_at = ?
         WHERE id = ? AND (network_source_rule_id IS NULL
           OR (network_configured_at IS ? AND revision_id = ? AND channel_id = ?))`,
      )
        .bind(nowIso, event.eventType, pubOut.publication.id, nowIso, rule.id,
          rule.network_configured_at, rule.revision_id, rule.channel_id)
        .run();

      await recordDelivery({
        status: 'sent',
        publicationId: pubOut.publication.id,
        messageId: pubOut.publication.discordMessageId,
      });
    } else {
      const failStatus: SocialAlertDeliveryRecord['status'] =
        pubOut.publication?.status === 'ambiguous'
          ? 'ambiguous'
          : pubOut.publication?.status === 'rate_limited'
            ? 'rate_limited'
            : pubOut.publication?.status === 'blocked_permissions' ||
                pubOut.code === 'BOT_ADMINISTRATOR_REQUIRED' ||
                pubOut.code === 'MISSING_CHANNEL_PERMISSIONS' || pubOut.code === 'NETWORK_DESTINATION_CHANGED'
              ? 'blocked_permissions'
              : 'failed';

      if (automated) await env.DB.prepare(
        `UPDATE social_alert_rules SET last_error = ?, updated_at = ? WHERE id = ?`,
      )
        .bind(pubOut.error, nowIso, rule.id)
        .run();

      await recordDelivery({
        status: failStatus,
        publicationId: pubOut.publication?.id ?? null,
        errorMessage: pubOut.error,
      });
    }
  };
  // Preserve local behavior and use bounded parallel delivery for network targets.
  // An unexpected error on one destination must not block another destination.
  const deliverIndependently = async (rule: RawSocialRuleJoinedRow) => {
    try {
      await deliverRule(rule);
    } catch {
      results.push({ guildId: rule.guild_id, ruleId: rule.id, status: 'ambiguous',
        error: 'Could not confirm this delivery. Check the destination before retrying.' });
    }
  };
  const networkRules = rulesRes.results.filter(rule => rule.network_source_rule_id);
  for (const rule of rulesRes.results) if (!rule.network_source_rule_id) await deliverIndependently(rule);
  for (let offset = 0; offset < networkRules.length; offset += 2) {
    const pair = networkRules.slice(offset, offset + 2);
    await Promise.all(pair.map(deliverIndependently));
  }
  return { providerEventId, results };
}

export async function pollSocialSourceNow(params: {
  env: Env;
  source: RawSocialSourceRow;
  fetcher: FetchLike;
  appOrigin: string;
}): Promise<{ ok: boolean; checked: boolean; newEventsCount: number; message: string }> {
  const { env, source, fetcher, appOrigin } = params;
  const nowIso = new Date().toISOString();

  if (source.provider === 'rss') {
    const headers: Record<string, string> = {
      Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml',
      'User-Agent': 'IntendantBot/1.0 (+https://intendant.app)',
    };
    if (source.etag) headers['If-None-Match'] = source.etag;
    if (source.last_modified) headers['If-Modified-Since'] = source.last_modified;

    const res = await safeFetchBounded(source.canonical_url, {
      allowHttp: true,
      maxBytes: 512 * 1024,
      timeoutMs: 5000,
      headers,
      fetcher,
    });
    if (!res.ok) {
      await env.DB.prepare(
        `UPDATE social_sources SET subscription_status = 'degraded', last_checked_at = ?, last_error = ?, updated_at = ? WHERE id = ?`,
      )
        .bind(nowIso, res.error, nowIso, source.id)
        .run();
      return { ok: false, checked: true, newEventsCount: 0, message: res.error };
    }
    if (res.status === 304) {
      await env.DB.prepare(
        `UPDATE social_sources SET subscription_status = 'active', last_checked_at = ?, last_error = NULL, updated_at = ? WHERE id = ?`,
      )
        .bind(nowIso, nowIso, source.id)
        .run();
      return { ok: true, checked: true, newEventsCount: 0, message: 'Feed unchanged (304 Not Modified).' };
    }
    if (res.status < 200 || res.status >= 300) {
      const msg = `Feed returned HTTP ${res.status}.`;
      await env.DB.prepare(
        `UPDATE social_sources SET subscription_status = ?, last_checked_at = ?, last_error = ?, updated_at = ? WHERE id = ?`,
      )
        .bind(res.status === 429 ? 'rate_limited' : 'degraded', nowIso, msg, nowIso, source.id)
        .run();
      return { ok: false, checked: true, newEventsCount: 0, message: msg };
    }

    const xml = new TextDecoder().decode(res.bytes);
    const events = parseRssOrAtomFeed(xml, source);
    const nextEtag = res.headers.get('etag') ?? source.etag;
    const nextLastMod = res.headers.get('last-modified') ?? source.last_modified;
    await env.DB.prepare(
      `UPDATE social_sources SET subscription_status = 'active', etag = ?, last_modified = ?, last_checked_at = ?, last_error = NULL, updated_at = ? WHERE id = ?`,
    )
      .bind(nextEtag, nextLastMod, nowIso, nowIso, source.id)
      .run();

    let dispatched = 0;
    for (const evt of events) {
      const existing = await env.DB.prepare(
        'SELECT id FROM social_provider_events WHERE dedupe_key = ?',
      )
        .bind(evt.dedupeKey)
        .first<{ id: string }>();
      if (!existing) {
        await dispatchNormalizedSocialEvent({ env, fetcher, appOrigin, sourceId: source.id, event: evt });
        dispatched += 1;
      }
    }
    return {
      ok: true,
      checked: true,
      newEventsCount: dispatched,
      message: dispatched > 0 ? `Delivered ${dispatched} new feed item(s).` : 'Checked feed; no unseen items.',
    };
  }

  if (source.provider === 'github') {
    const apiUrl = `https://api.github.com/repos/${source.handle}/releases?per_page=3`;
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'IntendantBot/1.0',
    };
    if (source.etag) headers['If-None-Match'] = source.etag;

    const res = await safeFetchBounded(apiUrl, { allowHttp: false, maxBytes: 512 * 1024, timeoutMs: 5000, headers, fetcher });
    if (!res.ok) {
      await env.DB.prepare(
        `UPDATE social_sources SET subscription_status = 'degraded', last_checked_at = ?, last_error = ?, updated_at = ? WHERE id = ?`,
      )
        .bind(nowIso, res.error, nowIso, source.id)
        .run();
      return { ok: false, checked: true, newEventsCount: 0, message: res.error };
    }
    if (res.status === 304) {
      await env.DB.prepare(
        `UPDATE social_sources SET subscription_status = 'active', last_checked_at = ?, last_error = NULL, updated_at = ? WHERE id = ?`,
      )
        .bind(nowIso, nowIso, source.id)
        .run();
      return { ok: true, checked: true, newEventsCount: 0, message: 'No new GitHub releases (304).' };
    }
    if (res.status < 200 || res.status >= 300) {
      const msg = `GitHub API returned HTTP ${res.status}.`;
      await env.DB.prepare(
        `UPDATE social_sources SET subscription_status = ?, last_checked_at = ?, last_error = ?, updated_at = ? WHERE id = ?`,
      )
        .bind(res.status === 429 || res.status === 403 ? 'rate_limited' : 'degraded', nowIso, msg, nowIso, source.id)
        .run();
      return { ok: false, checked: true, newEventsCount: 0, message: msg };
    }

    const releases = JSON.parse(new TextDecoder().decode(res.bytes)) as Array<{
      id: number;
      tag_name: string;
      name: string | null;
      body: string | null;
      html_url: string;
      published_at: string | null;
      author?: { login?: string; avatar_url?: string };
    }>;
    await env.DB.prepare(
      `UPDATE social_sources SET subscription_status = 'active', etag = ?, last_checked_at = ?, last_error = NULL, updated_at = ? WHERE id = ?`,
    )
      .bind(res.headers.get('etag') ?? source.etag, nowIso, nowIso, source.id)
      .run();

    let dispatched = 0;
    for (const rel of releases.slice(0, 3)) {
      const evt: NormalizedSocialEvent = {
        provider: 'github',
        externalSourceId: source.external_id,
        sourceHandle: source.handle,
        externalEventId: String(rel.id),
        dedupeKey: `github:${source.id}:${rel.id}`,
        eventType: 'release',
        title: rel.name || rel.tag_name,
        summary: (rel.body ?? '').slice(0, 360),
        category: 'GitHub Release',
        authorName: rel.author?.login ?? source.handle,
        authorAvatarUrl: rel.author?.avatar_url ?? '',
        url: rel.html_url,
        thumbnailUrl: rel.author?.avatar_url ?? '',
        imageUrl: '',
        occurredAt: rel.published_at ?? nowIso,
      };
      const existing = await env.DB.prepare(
        'SELECT id FROM social_provider_events WHERE dedupe_key = ?',
      )
        .bind(evt.dedupeKey)
        .first<{ id: string }>();
      if (!existing) {
        await dispatchNormalizedSocialEvent({ env, fetcher, appOrigin, sourceId: source.id, event: evt });
        dispatched += 1;
      }
    }
    return {
      ok: true,
      checked: true,
      newEventsCount: dispatched,
      message: dispatched > 0 ? `Delivered ${dispatched} GitHub release(s).` : 'Checked GitHub releases; up to date.',
    };
  }

  if (source.provider === 'bluesky') {
    const apiUrl = `https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(source.handle)}&limit=5`;
    const res = await safeFetchBounded(apiUrl, { allowHttp: false, maxBytes: 512 * 1024, timeoutMs: 5000, fetcher });
    if (!res.ok || res.status < 200 || res.status >= 300) {
      const msg = res.ok ? `Bluesky API returned HTTP ${res.status}.` : res.error;
      await env.DB.prepare(
        `UPDATE social_sources SET subscription_status = 'degraded', last_checked_at = ?, last_error = ?, updated_at = ? WHERE id = ?`,
      )
        .bind(nowIso, msg, nowIso, source.id)
        .run();
      return { ok: false, checked: true, newEventsCount: 0, message: msg };
    }

    const payload = JSON.parse(new TextDecoder().decode(res.bytes)) as {
      feed?: Array<{
        post?: {
          uri?: string;
          author?: { handle?: string; displayName?: string; avatar?: string };
          record?: { text?: string; createdAt?: string };
        };
      }>;
    };
    await env.DB.prepare(
      `UPDATE social_sources SET subscription_status = 'active', last_checked_at = ?, last_error = NULL, updated_at = ? WHERE id = ?`,
    )
      .bind(nowIso, nowIso, source.id)
      .run();

    let dispatched = 0;
    for (const entry of (payload.feed ?? []).slice(0, 3)) {
      const post = entry.post;
      if (!post?.uri) continue;
      const rkey = post.uri.split('/').pop() ?? '';
      const handle = post.author?.handle ?? source.handle;
      const evt: NormalizedSocialEvent = {
        provider: 'bluesky',
        externalSourceId: source.external_id,
        sourceHandle: handle,
        externalEventId: post.uri,
        dedupeKey: `bluesky:${source.id}:${post.uri}`,
        eventType: 'post',
        title: `New post by ${post.author?.displayName ?? handle}`,
        summary: (post.record?.text ?? '').slice(0, 360),
        category: 'Bluesky',
        authorName: post.author?.displayName ?? handle,
        authorAvatarUrl: post.author?.avatar ?? '',
        url: rkey ? `https://bsky.app/profile/${handle}/post/${rkey}` : source.canonical_url,
        thumbnailUrl: post.author?.avatar ?? '',
        imageUrl: '',
        occurredAt: post.record?.createdAt ?? nowIso,
      };
      const existing = await env.DB.prepare(
        'SELECT id FROM social_provider_events WHERE dedupe_key = ?',
      )
        .bind(evt.dedupeKey)
        .first<{ id: string }>();
      if (!existing) {
        await dispatchNormalizedSocialEvent({ env, fetcher, appOrigin, sourceId: source.id, event: evt });
        dispatched += 1;
      }
    }
    return {
      ok: true,
      checked: true,
      newEventsCount: dispatched,
      message: dispatched > 0 ? `Delivered ${dispatched} Bluesky post(s).` : 'Checked Bluesky feed; no unseen posts.',
    };
  }

  return {
    ok: true,
    checked: false,
    newEventsCount: 0,
    message: `${source.provider} is push/webhook driven; wait for webhook events or trigger a Test Event.`,
  };
}

export async function runScheduledTasks(
  env: Env,
  fetcher: FetchLike = fetch,
): Promise<{ executedSchedules: number; polledSources: number }> {
  const nowIso = new Date().toISOString();
  const appOrigin = isConfiguredValue(env.APP_ORIGIN) ? env.APP_ORIGIN : 'https://intendant.local';
  let executedSchedules = 0;
  let polledSources = 0;

  // 1. Execute due scheduled Embed Studio publications
  const dueJobs = isStudioScheduleDeliveryEnabled(env) ? await env.DB.prepare(
    `SELECT j.*, g.name AS guild_name
     FROM scheduled_publications j
     LEFT JOIN guilds g ON g.id = j.guild_id
     WHERE j.status = 'scheduled' AND j.next_run_at <= ?
       AND (j.last_error IS NULL OR j.last_error NOT IN ('BOT_ADMINISTRATOR_REQUIRED', 'BOT_PERMISSIONS_UNVERIFIED') OR j.updated_at <= ?)
     ORDER BY j.next_run_at ASC
     LIMIT 20`,
  )
    .bind(nowIso, new Date(Date.parse(nowIso) - 15 * 60_000).toISOString())
    .all<{
      id: string;
      guild_id: string;
      guild_name: string | null;
      template_id: string;
      revision_id: string;
      channel_id: string;
      thread_id: string | null;
      sender_mode: PublishSenderMode;
      webhook_id: string | null;
      sender_profile_id: string | null;
      allowed_role_ids_json: string;
      next_run_at: string;
      recurrence: 'once' | 'daily' | 'weekly';
      actor_user_id: string;
    }>() : { results: [] };

  const checkScheduledPermission = createServerPermissionCheck(env, fetcher);
  for (const job of dueJobs.results) {
    const permission = await checkScheduledPermission(job.guild_id);
    if (permission !== 'ready') {
      await env.DB.prepare("UPDATE scheduled_publications SET last_error=?, updated_at=? WHERE id=? AND guild_id=? AND next_run_at=? AND status='scheduled'")
        .bind(permission === 'unverified' ? 'BOT_PERMISSIONS_UNVERIFIED' : 'BOT_ADMINISTRATOR_REQUIRED', nowIso, job.id, job.guild_id, job.next_run_at).run();
      continue;
    }
    const out = await publishTemplateRevisionToDiscord({
      env,
      fetcher,
      appOrigin,
      guildId: job.guild_id,
      guildName: job.guild_name ?? job.guild_id,
      actorUserId: job.actor_user_id,
      actorLabel: 'Scheduled Publisher',
      templateId: job.template_id,
      revisionId: job.revision_id,
      channelId: job.channel_id,
      threadId: job.thread_id,
      senderMode: job.sender_mode,
      webhookId: job.webhook_id,
      senderProfileId: job.sender_profile_id,
      allowedRoleIds: JSON.parse(job.allowed_role_ids_json) as string[],
      idempotencyKey: `sched:${job.id}:${job.next_run_at}`,
      auditAction: 'embed.schedule_run',
    });

    const baseMs = Date.parse(job.next_run_at) || Date.now();
    const nextRun =
      job.recurrence === 'daily'
        ? new Date(baseMs + 24 * 60 * 60 * 1000).toISOString()
        : job.recurrence === 'weekly'
          ? new Date(baseMs + 7 * 24 * 60 * 60 * 1000).toISOString()
          : job.next_run_at;
    const nextStatus =
      job.recurrence === 'once'
        ? out.ok
          ? 'completed'
          : 'failed'
        : 'scheduled';

    await env.DB.prepare(
      `UPDATE scheduled_publications
       SET status = ?, next_run_at = ?, last_run_at = ?, last_publication_id = ?, last_error = ?, updated_at = ?
       WHERE id = ?`,
    )
      .bind(
        nextStatus,
        nextRun,
        nowIso,
        out.publication?.id ?? null,
        out.ok ? null : out.error,
        nowIso,
        job.id,
      )
      .run();

    await insertAuditEventIdempotent(env.DB, {
      id: crypto.randomUUID(),
      guildId: job.guild_id,
      interactionId: null,
      source: 'dashboard',
      action: 'embed.schedule_run',
      actorUserId: job.actor_user_id,
      actorLabel: 'Scheduled Publisher',
      outcome: out.ok ? 'ok' : 'unavailable',
      summary: out.ok
        ? `Executed scheduled publication ${job.id} (${job.recurrence}).`
        : `Scheduled publication ${job.id} failed: ${out.error}`,
      detail: { scheduleId: job.id, recurrence: job.recurrence },
      createdAt: nowIso,
    });

    executedSchedules += 1;
  }

  // 2. Poll active RSS/GitHub/Bluesky sources that have at least one enabled rule
  const pollSources = await env.DB.prepare(
    `SELECT DISTINCT s.*
     FROM social_sources s
     JOIN social_alert_rules r ON r.source_id = s.id
     WHERE s.provider IN ('rss', 'github', 'bluesky') AND r.enabled = 1
     LIMIT 25`,
  ).all<RawSocialSourceRow>();

  for (const src of pollSources.results) {
    await pollSocialSourceNow({ env, source: src, fetcher, appOrigin });
    polledSources += 1;
  }

  return { executedSchedules, polledSources };
}
