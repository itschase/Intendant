import type { FetchLike } from './discord-api';
import { networkSocialDeliveryEligible } from './network-social-alerts';
import { isConfiguredValue } from './http';
import { dispatchNormalizedSocialEvent } from './social-providers';
import { eventForPastYouTubeUpload, getYouTubeRecentUploads } from './youtube-uploads';
import type { Env } from '../types';

export const youtubeAlertCron = '2,7,12,17,22,27,32,37,42,47,52,57 * * * *';
const hubUrl = 'https://pubsubhubbub.appspot.com/subscribe';
const channelPattern = /^UC[A-Za-z0-9_-]{22}$/;
const leaseSeconds = 5 * 86_400;
const sourceLimit = 4;
const lookback = 2 * 60 * 60_000;
const topic = (id: string) => 'https://www.youtube.com/xml/feeds/videos.xml?channel_id=' + id;
type Source = { id: string; external_id: string; handle: string; subscription_id: string | null; lease_expires_at: string | null;
  last_checked_at: string | null; requested_at: string | null };

export async function acknowledgeYouTubeLease(env: Env, channelId: string, token: string, mode: string, rawLease: string | null, now = Date.now()) {
  if (!channelPattern.test(channelId) || !/^[a-f0-9-]{36}$/.test(token)) return false;
  const seconds = Number(rawLease);
  const subscribing = mode === 'subscribe';
  if (subscribing && (!Number.isSafeInteger(seconds) || seconds < 60 || seconds > 30 * 86_400)) return false;
  const r = await env.DB.prepare(
    "UPDATE social_sources SET subscription_status=?,lease_expires_at=?,last_error=NULL,updated_at=? " +
    "WHERE provider='youtube' AND external_id=? AND subscription_id=?",
  ).bind(subscribing ? 'active' : 'revoked', subscribing ? new Date(now + seconds * 1000).toISOString() : null,
    new Date(now).toISOString(), channelId, token).run();
  return r.meta.changes === 1;
}

async function requestLease(env: Env, source: Source, fetcher: FetchLike, origin: string, now: number) {
  const expires = Date.parse(source.lease_expires_at ?? '');
  if (!isConfiguredValue(env.YOUTUBE_PUBSUB_SECRET) || expires > now + 86_400_000 ||
      Date.parse(source.requested_at ?? '') > now - 30 * 60_000) return;
  const token = source.subscription_id && /^[a-f0-9-]{36}$/.test(source.subscription_id)
    ? source.subscription_id : crypto.randomUUID();
  const issued = new Date(now).toISOString();
  await env.DB.prepare(
    "UPDATE social_sources SET subscription_id=?,metadata_json=json_set(CASE WHEN json_valid(metadata_json) THEN metadata_json ELSE '{}' END,'$.youtubeLeaseRequestedAt',?) WHERE id=? AND provider='youtube'",
  ).bind(token, issued, source.id).run();
  const callback = new URL('/api/webhooks/youtube', origin);
  callback.searchParams.set('lease', token);
  let failure = '';
  try {
    const reply = await fetcher(hubUrl, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.topic': topic(source.external_id),
        'hub.callback': callback.href, 'hub.secret': env.YOUTUBE_PUBSUB_SECRET!, 'hub.lease_seconds': String(leaseSeconds) }),
    });
    if (!reply.ok) failure = 'YouTube subscription request returned HTTP ' + reply.status + '.';
    void reply.body?.cancel().catch(() => undefined);
  } catch { failure = 'YouTube subscription request could not be confirmed.'; }
  if (failure) await env.DB.prepare(
    "UPDATE social_sources SET last_error=? WHERE id=? AND provider='youtube' AND (lease_expires_at IS NULL OR lease_expires_at<=?)",
  ).bind(failure, source.id, issued).run();
}

/** One bounded reconciliation pass for enabled upload settings. Shares the signed push delivery key. */
export async function runYouTubeAlerts(env: Env, fetcher: FetchLike, now = Date.now(), targetSourceId: string | null = null) {
  let origin: string;
  try {
    const url = new URL(env.APP_ORIGIN ?? '');
    if (url.protocol !== 'https:' || url.username || url.password) return { checked: 0, sent: 0 };
    origin = url.origin;
  } catch { return { checked: 0, sent: 0 }; }
  const nowIso = new Date(now).toISOString();
  const rows = await env.DB.prepare(
    "SELECT s.id,s.external_id,s.handle,s.subscription_id,s.lease_expires_at,s.last_checked_at," +
    "CASE WHEN json_valid(s.metadata_json) THEN json_extract(s.metadata_json,'$.youtubeLeaseRequestedAt') END AS requested_at " +
    "FROM social_sources s WHERE s.provider='youtube' AND (? IS NULL OR s.id=?) AND " +
    "(s.last_checked_at IS NULL OR s.last_checked_at<=CASE WHEN s.lease_expires_at>? THEN ? ELSE ? END) AND " +
    "EXISTS(SELECT 1 FROM social_alert_rules r WHERE r.source_id=s.id AND r.enabled=1 AND r.provider='youtube' " +
    "AND EXISTS(SELECT 1 FROM json_each(r.event_types_json) WHERE value='upload')) " +
    "ORDER BY s.last_checked_at ASC LIMIT ?",
  ).bind(targetSourceId, targetSourceId, nowIso, new Date(now - 15 * 60_000).toISOString(),
    new Date(now - 4 * 60_000).toISOString(), sourceLimit).all<Source>();
  let checked = 0;
  let sent = 0;
  let remaining = 4;
  for (const source of rows.results) {
    if (!channelPattern.test(source.external_id)) continue;
    const claim = await env.DB.prepare("UPDATE social_sources SET last_checked_at=? WHERE id=? AND last_checked_at IS ?")
      .bind(nowIso, source.id, source.last_checked_at).run();
    if (!claim.meta.changes) continue;
    checked++;
    const [uploads] = await Promise.all([getYouTubeRecentUploads(source.external_id, fetcher), requestLease(env, source, fetcher, origin, now)]);
    if (!uploads) continue;
    const recent = uploads.filter(upload => {
      const published = Date.parse(upload.publishedAt);
      return published >= now - lookback && published <= now;
    }).slice(0, 2).reverse();
    for (const upload of recent) {
      if (remaining === 0) break;
      const rules = await env.DB.prepare(
        "SELECT r.id FROM social_alert_rules r WHERE r.source_id=? AND r.provider='youtube' " +
        "AND ((r.network_source_rule_id IS NULL AND r.enabled=1 AND r.created_at<=?2) " +
        "OR (r.network_enabled=1 AND r.network_configured_at<=?2)) AND " + networkSocialDeliveryEligible('r', true) + " " +
        "AND EXISTS(SELECT 1 FROM json_each(r.event_types_json) WHERE value='upload') " +
        "AND NOT EXISTS(SELECT 1 FROM social_alert_deliveries d JOIN social_provider_events e ON e.id=d.provider_event_id " +
        "LEFT JOIN embed_publications p ON p.id=d.publication_id AND p.guild_id=d.guild_id " +
        "WHERE d.rule_id=r.id AND d.guild_id=r.guild_id AND e.external_event_id=? AND " +
        "(d.dedupe_key=r.id||':youtube:upload:'||? OR (p.is_test=0 AND p.status IN ('sent','edited','ambiguous','pending')))) " +
        "ORDER BY r.id LIMIT ?",
      ).bind(source.id, upload.publishedAt, upload.id, upload.id, remaining).all<{ id: string }>();
      for (const rule of rules.results) {
        remaining--;
        const out = await dispatchNormalizedSocialEvent({ env, fetcher, appOrigin: origin, sourceId: source.id, targetRuleId: rule.id,
          event: eventForPastYouTubeUpload(upload, source.external_id, source.handle), sourceTransport: 'feed' });
        if (out.results.some(result => result.status === 'sent' && !result.deduplicated)) sent++;
      }
    }
  }
  return { checked, sent };
}
