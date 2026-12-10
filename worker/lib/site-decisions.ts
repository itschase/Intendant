import type { SiteAccessApplicationRecord, SiteApplicationStatus } from '../../shared/site-access';
import type { FetchLike } from './discord-api';
import { isMasterAdministrator, readSiteAccessSettings, type SiteAccessApplicationRow } from './site-access';
import { dispatchOrUpdateApplicationReviewCard, loadApplicationFull } from './site-review-card';
import type { Env } from '../types';

export type SiteDecisionAction = 'approve' | 'deny' | 'revoke' | 'reopen';

export interface DecideApplicationInput {
  env: Env;
  applicationId: string;
  action: SiteDecisionAction;
  actorUserId: string;
  actorSource: 'web' | 'discord' | 'system';
  expectedRevision?: number;
  internalNote?: string | null;
  publicReason?: string | null;
  allowReapply?: boolean;
  cooldownHours?: number;
  appOrigin: string;
  fetcher: FetchLike;
  skipDiscordSync?: boolean;
}

export type DecideApplicationResult =
  | {
      ok: true;
      application: SiteAccessApplicationRecord;
      priorStatus: SiteApplicationStatus;
      newStatus: SiteApplicationStatus;
      discordSyncError: string | null;
    }
  | {
      ok: false;
      httpStatus: number;
      code: string;
      message: string;
      currentStatus?: SiteApplicationStatus;
      currentRevision?: number;
    };

export async function decideSiteApplication(
  input: DecideApplicationInput,
): Promise<DecideApplicationResult> {
  const { env, applicationId, action, actorUserId, actorSource, expectedRevision } = input;
  const current = await env.DB
    .prepare('SELECT * FROM site_access_applications WHERE id = ?')
    .bind(applicationId)
    .first<SiteAccessApplicationRow>();

  if (!current) {
    return {
      ok: false,
      httpStatus: 404,
      code: 'APPLICATION_NOT_FOUND',
      message: 'Application record not found.',
    };
  }

  if (expectedRevision !== undefined && current.revision !== expectedRevision) {
    return {
      ok: false,
      httpStatus: 409,
      code: 'STALE_DECISION',
      message: `This application was already updated (status: ${current.status}, revision ${current.revision}).`,
      currentStatus: current.status,
      currentRevision: current.revision,
    };
  }

  const allowedPriorStatuses: Record<SiteDecisionAction, SiteApplicationStatus[]> = {
    approve: ['pending', 'denied', 'revoked'],
    deny: ['pending'],
    revoke: ['approved'],
    reopen: ['denied', 'revoked'],
  };

  if (!allowedPriorStatuses[action].includes(current.status)) {
    return {
      ok: false,
      httpStatus: 409,
      code: 'INVALID_STATUS_TRANSITION',
      message: `Cannot ${action} an application while its status is "${current.status}".`,
      currentStatus: current.status,
      currentRevision: current.revision,
    };
  }

  if (!isMasterAdministrator(actorUserId, env) || isMasterAdministrator(current.user_id, env)) {
    return { ok: false, httpStatus: 403, code: 'MASTER_ADMIN_REQUIRED', message: 'Only the pinned service administrator can decide ordinary applications.' };
  }
  const now = new Date().toISOString();
  const newStatus: SiteApplicationStatus = action === 'reopen' ? current.status : action === 'approve' ? 'approved' : action === 'deny' ? 'denied' : 'revoked';
  const revision = current.revision + 1;
  const note = input.internalNote?.trim().slice(0, 500) || null;
  const reason = input.publicReason?.trim().slice(0, 300) || null;
  const reapply = action === 'reopen' || action === 'deny' || (action === 'revoke' && input.allowReapply) ? 1 : 0;
  const configuredHours = action === 'deny' ? (await readSiteAccessSettings(env.DB)).reapplyCooldownHours : 24;
  const hours = Math.max(0, Math.min(720, Number.isFinite(input.cooldownHours) ? input.cooldownHours! : configuredHours));
  const cooldown = reapply && action !== 'reopen' && hours ? new Date(Date.now() + hours * 3600000).toISOString() : null;
  const accepted = `EXISTS (SELECT 1 FROM site_access_applications WHERE id = ? AND revision = ? AND status = ? AND updated_at = ?)`;
  const statements = [env.DB.prepare(`UPDATE site_access_applications SET status = ?, revision = revision + 1,
    internal_note = COALESCE(?, internal_note), public_reason = ?, can_reapply = ?, cooldown_until = ?,
    decided_by_user_id = ?, decided_source = ?, decided_at = ?, updated_at = ?
    WHERE id = ? AND revision = ? AND status = ?
      AND NOT EXISTS (SELECT 1 FROM site_access_application_deletion_claims WHERE application_id = site_access_applications.id)`)
    .bind(newStatus, note, action === 'reopen' ? current.public_reason : reason, reapply, cooldown,
      actorUserId, actorSource, now, now, applicationId, current.revision, current.status)];
  if (action === 'approve' || action === 'revoke') {
    const status = action === 'approve' ? 'approved' : 'revoked';
    statements.push(env.DB.prepare(`INSERT INTO site_access_grants
      (user_id, status, source, application_id, username, global_name, avatar_hash, internal_note, public_reason,
       granted_by_user_id, granted_at, revoked_by_user_id, revoked_at, updated_at)
      SELECT ?, ?, 'application', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${accepted}
      ON CONFLICT(user_id) DO UPDATE SET status = excluded.status, application_id = excluded.application_id,
        source = excluded.source, username = excluded.username, global_name = excluded.global_name, avatar_hash = excluded.avatar_hash,
        internal_note = COALESCE(excluded.internal_note, site_access_grants.internal_note), public_reason = excluded.public_reason,
        granted_by_user_id = CASE WHEN excluded.status = 'approved' THEN excluded.granted_by_user_id ELSE site_access_grants.granted_by_user_id END,
        granted_at = CASE WHEN excluded.status = 'approved' THEN excluded.granted_at ELSE site_access_grants.granted_at END,
        revoked_by_user_id = excluded.revoked_by_user_id, revoked_at = excluded.revoked_at, updated_at = excluded.updated_at`)
      .bind(current.user_id, status, applicationId, current.username, current.global_name, current.avatar_hash,
        note, action === 'approve' ? null : reason, actorUserId, now, action === 'revoke' ? actorUserId : null,
        action === 'revoke' ? now : null, now, applicationId, revision, newStatus, now));
  }
  statements.push(env.DB.prepare(`INSERT OR IGNORE INTO site_access_events
    (id, application_id, target_user_id, actor_user_id, actor_source, action, prior_status, new_status, internal_note, public_reason, created_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${accepted}`)
    .bind(`sae_${applicationId}_${revision}`, applicationId, current.user_id, actorUserId, actorSource,
      `application.${action}`, current.status, newStatus, note, reason, now, applicationId, revision, newStatus, now));
  const results = await env.DB.batch(statements);
  if (results[0].meta.changes !== 1) return { ok: false, httpStatus: 409, code: 'STALE_DECISION', message: 'This application changed concurrently. Refresh its current status.' };
  let discordSyncError: string | null = null;
  if (!input.skipDiscordSync) {
    try {
      const sync = await dispatchOrUpdateApplicationReviewCard({ env, applicationId, appOrigin: input.appOrigin, fetcher: input.fetcher });
      if (!sync.ok && sync.status !== 'queued') discordSyncError = sync.error;
    } catch { discordSyncError = 'Decision saved; review card update failed. Retry the card update from Site administration.'; }
  }

  const fullApp = await loadApplicationFull(env.DB, applicationId);
  return {
    ok: true,
    application: fullApp!,
    priorStatus: current.status,
    newStatus,
    discordSyncError,
  };
}
