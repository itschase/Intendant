import type { SiteAccessApplicationRecord, SiteApplicationStatus } from '../../shared/site-access';
import type { FetchLike } from './discord-api';
import type { SiteAccessApplicationRow, SiteAccessGrantRow } from './site-access';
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

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cleanInternalNote = input.internalNote?.trim().slice(0, 500) || null;
  const cleanPublicReason = input.publicReason?.trim().slice(0, 300) || null;

  if (action === 'reopen') {
    const res = await env.DB.prepare(
      `UPDATE site_access_applications
       SET can_reapply = 1, cooldown_until = NULL,
           internal_note = COALESCE(?, internal_note),
           revision = revision + 1, updated_at = ?
       WHERE id = ? AND status = ? AND revision = ?`,
    )
      .bind(cleanInternalNote, nowIso, applicationId, current.status, current.revision)
      .run();

    if ((res.meta?.changes ?? 0) !== 1) {
      const latest = await env.DB
        .prepare('SELECT status, revision FROM site_access_applications WHERE id = ?')
        .bind(applicationId)
        .first<{ status: SiteApplicationStatus; revision: number }>();
      return {
        ok: false,
        httpStatus: 409,
        code: 'STALE_DECISION',
        message: `Application changed concurrently (now ${latest?.status ?? 'unknown'}).`,
        currentStatus: latest?.status,
        currentRevision: latest?.revision,
      };
    }

    await env.DB.prepare(
      `INSERT INTO site_access_events (
         id, application_id, target_user_id, actor_user_id, actor_source, action,
         prior_status, new_status, internal_note, public_reason, created_at
       ) VALUES (?, ?, ?, ?, ?, 'application.reopen', ?, ?, ?, ?, ?)`,
    )
      .bind(
        `sae_${crypto.randomUUID()}`,
        applicationId,
        current.user_id,
        actorUserId,
        actorSource,
        current.status,
        current.status,
        cleanInternalNote,
        cleanPublicReason,
        nowIso,
      )
      .run();

    const updated = await loadApplicationFull(env.DB, applicationId);
    return {
      ok: true,
      application: updated!,
      priorStatus: current.status,
      newStatus: current.status,
      discordSyncError: null,
    };
  }

  const newStatus: SiteApplicationStatus =
    action === 'approve' ? 'approved' : action === 'deny' ? 'denied' : 'revoked';
  const canReapply = action === 'deny' && input.allowReapply ? 1 : action === 'revoke' && input.allowReapply ? 1 : 0;
  const cooldownHours = typeof input.cooldownHours === 'number' && input.cooldownHours >= 0
    ? input.cooldownHours
    : 24;
  const cooldownUntil =
    canReapply === 1 && cooldownHours > 0
      ? new Date(nowMs + cooldownHours * 3600 * 1000).toISOString()
      : null;

  const updateRes = await env.DB.prepare(
    `UPDATE site_access_applications
     SET status = ?, revision = revision + 1,
         internal_note = COALESCE(?, internal_note),
         public_reason = ?,
         can_reapply = ?, cooldown_until = ?,
         decided_by_user_id = ?, decided_source = ?, decided_at = ?, updated_at = ?
     WHERE id = ? AND status = ? AND revision = ?`,
  )
    .bind(
      newStatus,
      cleanInternalNote,
      cleanPublicReason,
      canReapply,
      cooldownUntil,
      actorUserId,
      actorSource,
      nowIso,
      nowIso,
      applicationId,
      current.status,
      current.revision,
    )
    .run();

  if ((updateRes.meta?.changes ?? 0) !== 1) {
    const latest = await env.DB
      .prepare('SELECT status, revision FROM site_access_applications WHERE id = ?')
      .bind(applicationId)
      .first<{ status: SiteApplicationStatus; revision: number }>();
    return {
      ok: false,
      httpStatus: 409,
      code: 'STALE_DECISION',
      message: `This application was already decided (status: ${latest?.status ?? 'updated'}).`,
      currentStatus: latest?.status,
      currentRevision: latest?.revision,
    };
  }

  if (action === 'approve') {
    await env.DB.prepare(
      `INSERT INTO site_access_grants (
         user_id, status, source, application_id, username, global_name, avatar_hash,
         internal_note, public_reason, granted_by_user_id, granted_at, revoked_by_user_id, revoked_at, updated_at
       ) VALUES (?, 'approved', 'application', ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         status = 'approved',
         source = 'application',
         application_id = excluded.application_id,
         username = excluded.username,
         global_name = excluded.global_name,
         avatar_hash = excluded.avatar_hash,
         internal_note = COALESCE(excluded.internal_note, site_access_grants.internal_note),
         public_reason = NULL,
         granted_by_user_id = excluded.granted_by_user_id,
         granted_at = excluded.granted_at,
         revoked_by_user_id = NULL,
         revoked_at = NULL,
         updated_at = excluded.updated_at`,
    )
      .bind(
        current.user_id,
        applicationId,
        current.username,
        current.global_name,
        current.avatar_hash,
        cleanInternalNote,
        cleanPublicReason,
        actorUserId,
        nowIso,
        nowIso,
      )
      .run();
  } else if (action === 'revoke') {
    const existingGrant = await env.DB
      .prepare('SELECT user_id FROM site_access_grants WHERE user_id = ?')
      .bind(current.user_id)
      .first<Pick<SiteAccessGrantRow, 'user_id'>>();
    if (existingGrant) {
      await env.DB.prepare(
        `UPDATE site_access_grants
         SET status = 'revoked', internal_note = COALESCE(?, internal_note),
             public_reason = ?, revoked_by_user_id = ?, revoked_at = ?, updated_at = ?
         WHERE user_id = ?`,
      )
        .bind(cleanInternalNote, cleanPublicReason, actorUserId, nowIso, nowIso, current.user_id)
        .run();
    } else {
      await env.DB.prepare(
        `INSERT INTO site_access_grants (
           user_id, status, source, application_id, username, global_name, avatar_hash,
           internal_note, public_reason, granted_by_user_id, granted_at, revoked_by_user_id, revoked_at, updated_at
         ) VALUES (?, 'revoked', 'application', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          current.user_id,
          applicationId,
          current.username,
          current.global_name,
          current.avatar_hash,
          cleanInternalNote,
          cleanPublicReason,
          actorUserId,
          nowIso,
          actorUserId,
          nowIso,
          nowIso,
        )
        .run();
    }
  }

  await env.DB.prepare(
    `INSERT INTO site_access_events (
       id, application_id, target_user_id, actor_user_id, actor_source, action,
       prior_status, new_status, internal_note, public_reason, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      `sae_${crypto.randomUUID()}`,
      applicationId,
      current.user_id,
      actorUserId,
      actorSource,
      `application.${action}`,
      current.status,
      newStatus,
      cleanInternalNote,
      cleanPublicReason,
      nowIso,
    )
    .run();

  let discordSyncError: string | null = null;
  if (!input.skipDiscordSync) {
    const sync = await dispatchOrUpdateApplicationReviewCard({
      env,
      applicationId,
      appOrigin: input.appOrigin,
      fetcher: input.fetcher,
    });
    if (!sync.ok && sync.status !== 'queued') {
      discordSyncError = sync.error;
    }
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
