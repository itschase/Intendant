import type {
  AuditRecord,
  GuildIssue,
  IssueLifecycleStatus,
  IssueSeverity,
} from '../../shared/types';
import type { BotInspectionResult } from './discord-api';

interface RawGuildIssueRow {
  id: string;
  guild_id: string;
  issue_key: string;
  rule_key: string;
  target_id: string;
  severity: IssueSeverity;
  status: IssueLifecycleStatus;
  title: string;
  affected_target: string | null;
  reason: string;
  expected_result: string;
  observed_result: string;
  suggested_fix: string;
  evidence_json: string | null;
  stale: number;
  first_seen_at: string;
  last_seen_at: string;
  last_verified_at: string | null;
  acknowledged_at: string | null;
  acknowledged_by_user_id: string | null;
  resolved_at: string | null;
  reopened_at: string | null;
  last_audit_event_id: string | null;
}

function mapIssueRow(row: RawGuildIssueRow): GuildIssue {
  let evidence: Record<string, unknown> | null = null;
  if (row.evidence_json) {
    try {
      evidence = JSON.parse(row.evidence_json) as Record<string, unknown>;
    } catch {
      evidence = null;
    }
  }
  return {
    id: row.id,
    guildId: row.guild_id,
    issueKey: row.issue_key,
    ruleKey: row.rule_key,
    targetId: row.target_id,
    severity: row.severity,
    status: row.status,
    title: row.title,
    affectedTarget: row.affected_target,
    reason: row.reason,
    expectedResult: row.expected_result,
    observedResult: row.observed_result,
    suggestedFix: row.suggested_fix,
    evidence,
    stale: row.stale === 1,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    lastVerifiedAt: row.last_verified_at,
    acknowledgedAt: row.acknowledged_at,
    acknowledgedByUserId: row.acknowledged_by_user_id,
    resolvedAt: row.resolved_at,
    reopenedAt: row.reopened_at,
    lastAuditEventId: row.last_audit_event_id,
  };
}

interface CandidateFinding {
  ruleKey: string;
  targetId: string;
  severity: IssueSeverity;
  title: string;
  affectedTarget: string | null;
  reason: string;
  expectedResult: string;
  observedResult: string;
  suggestedFix: string;
  evidence: Record<string, unknown>;
}

function buildActiveFindings(params: {
  guildId: string;
  botAccess: BotInspectionResult;
  diagnosticsEnabled: boolean;
}): CandidateFinding[] {
  const { guildId, botAccess, diagnosticsEnabled } = params;
  const findings: CandidateFinding[] = [];

  if (botAccess.installationStatus === 'not_installed') {
    findings.push({
      ruleKey: 'bot-not-installed',
      targetId: guildId,
      severity: 'error',
      title: 'Intendant is not installed on this server',
      affectedTarget: 'Server installation',
      reason: 'Discord did not return Intendant as a member of this server.',
      expectedResult: 'Intendant bot present in the server member list.',
      observedResult: 'Discord returned 403/404 for Intendant membership.',
      suggestedFix: 'Invite the Intendant bot to this server with Administrator, then run a check.',
      evidence: { installationStatus: 'not_installed' },
    });
  } else if (botAccess.installationStatus === 'installed') {
    if (botAccess.diagnosticStatus === 'missing_permissions' || botAccess.hasAdministratorGrant === false) {
      findings.push({
        ruleKey: 'missing-administrator',
        targetId: guildId,
        severity: 'warning',
        title: 'Administrator permission required',
        affectedTarget: 'Server role permissions',
        reason: botAccess.summary,
        expectedResult: 'Effective bot role bitfield includes Administrator (8).',
        observedResult: 'Intendant is installed without effective Administrator permission.',
        suggestedFix: 'Restore Administrator for the Intendant role in Discord Server Settings -> Roles, then recheck.',
        evidence: {
          installationStatus: 'installed',
          hasAdministratorGrant: false,
        },
      });
    }

    const hierarchy = botAccess.roleHierarchy;
    if (botAccess.hasAdministratorGrant === true && hierarchy && hierarchy.rolesAboveBot > 0) {
      const count = hierarchy.rolesAboveBot;
      findings.push({
        ruleKey: 'bot-role-not-first',
        targetId: guildId,
        severity: 'warning',
        title: 'Move Intendant to the top of the role list',
        affectedTarget: 'Role hierarchy',
        reason: `${count} server ${count === 1 ? 'role ranks' : 'roles rank'} above ${hierarchy.highestBotRoleName}. Discord limits role and member management at or above Intendant’s highest role.`,
        expectedResult: `0 server roles above ${hierarchy.highestBotRoleName}.`,
        observedResult: `${count} ${count === 1 ? 'role sits' : 'roles sit'} above ${hierarchy.highestBotRoleName} (top role: ${hierarchy.highestServerRoleName}).`,
        suggestedFix: `In Discord, open Server Settings -> Roles, move ${hierarchy.highestBotRoleName} above ${hierarchy.highestServerRoleName}, and save.`,
        evidence: {
          highestBotRoleName: hierarchy.highestBotRoleName,
          highestServerRoleName: hierarchy.highestServerRoleName,
          rolesAboveBot: count,
        },
      });
    } else if (botAccess.hasAdministratorGrant === true && !hierarchy) {
      findings.push({
        ruleKey: 'bot-role-unverified',
        targetId: guildId,
        severity: 'unknown',
        title: 'Intendant’s role placement could not be verified',
        affectedTarget: 'Role hierarchy',
        reason: 'Discord returned incomplete role information for Intendant.',
        expectedResult: 'Complete role list and bot role positions returned by Discord.',
        observedResult: 'Bot role list could not be matched completely against server roles.',
        suggestedFix: 'Run a check again, or ask the server owner to confirm Intendant is at the top under Server Settings -> Roles.',
        evidence: { roleHierarchyVerified: false },
      });
    }
  }

  if (!diagnosticsEnabled) {
    findings.push({
      ruleKey: 'diagnostics-disabled',
      targetId: guildId,
      severity: 'warning',
      title: 'Diagnostics are turned off for this server',
      affectedTarget: 'Diagnostics',
      reason: 'Server managers disabled Diagnostics. Running /intendant check records disabled without inspecting permissions.',
      expectedResult: 'Diagnostics toggle enabled in Setup.',
      observedResult: 'Diagnostics toggle is disabled in D1 server settings.',
      suggestedFix: 'Enable Diagnostics in Setup if you want /intendant check to inspect bot permissions.',
      evidence: { diagnosticsEnabled: false },
    });
  }

  return findings;
}

function canConfirmResolved(
  ruleKey: string,
  botAccess: BotInspectionResult,
  diagnosticsEnabled: boolean,
): boolean {
  switch (ruleKey) {
    case 'bot-not-installed':
      return botAccess.installationStatus === 'installed';
    case 'missing-administrator':
      return botAccess.installationStatus === 'installed' && botAccess.hasAdministratorGrant === true;
    case 'bot-role-not-first':
      return (
        botAccess.installationStatus === 'installed' &&
        botAccess.hasAdministratorGrant === true &&
        Boolean(botAccess.roleHierarchy) &&
        botAccess.roleHierarchy!.rolesAboveBot === 0
      );
    case 'bot-role-unverified':
      return botAccess.installationStatus === 'installed' && Boolean(botAccess.roleHierarchy);
    case 'diagnostics-disabled':
      return diagnosticsEnabled;
    default:
      return false;
  }
}

export interface IssueTransition {
  issue: GuildIssue;
  transition: 'opened' | 'reopened' | 'resolved';
}

export async function syncGuildIssuesFromCheck(
  db: D1Database,
  params: {
    guildId: string;
    botAccess: BotInspectionResult;
    diagnosticsEnabled: boolean;
    checkedAt: string;
    auditEventId?: string | null;
  },
): Promise<{ issues: GuildIssue[]; transitions: IssueTransition[] }> {
  const { guildId, botAccess, diagnosticsEnabled, checkedAt, auditEventId } = params;

  const existingResult = await db
    .prepare(
      `SELECT id, guild_id, issue_key, rule_key, target_id, severity, status, title,
              affected_target, reason, expected_result, observed_result, suggested_fix,
              evidence_json, stale, first_seen_at, last_seen_at, last_verified_at,
              acknowledged_at, acknowledged_by_user_id, resolved_at, reopened_at,
              last_audit_event_id
       FROM guild_issues
       WHERE guild_id = ?`,
    )
    .bind(guildId)
    .all<RawGuildIssueRow>();

  const existingByKey = new Map<string, RawGuildIssueRow>();
  for (const row of existingResult.results) {
    existingByKey.set(row.issue_key, row);
  }

  const transitions: IssueTransition[] = [];

  // Failed, rate-limited, or unconfigured checks NEVER resolve issues.
  // Instead, preserve last verified evidence intact and mark active findings stale.
  if (botAccess.installationStatus === 'unavailable' || botAccess.installationStatus === 'unknown') {
    await db
      .prepare(
        `UPDATE guild_issues
         SET stale = 1,
             last_seen_at = ?,
             last_audit_event_id = COALESCE(?, last_audit_event_id)
         WHERE guild_id = ? AND status != 'resolved'`,
      )
      .bind(checkedAt, auditEventId ?? null, guildId)
      .run();

    const updatedIssues = await listGuildIssues(db, guildId);
    return { issues: updatedIssues, transitions };
  }

  const activeFindings = buildActiveFindings({ guildId, botAccess, diagnosticsEnabled });
  const activeKeys = new Set<string>();

  for (const finding of activeFindings) {
    const issueKey = `${finding.ruleKey}:${finding.targetId}`;
    activeKeys.add(issueKey);
    const existing = existingByKey.get(issueKey);
    const evidenceJson = JSON.stringify(finding.evidence);

    if (!existing) {
      const id = `iss_${crypto.randomUUID()}`;
      await db
        .prepare(
          `INSERT INTO guild_issues (
             id, guild_id, issue_key, rule_key, target_id, severity, status, title,
             affected_target, reason, expected_result, observed_result, suggested_fix,
             evidence_json, stale, first_seen_at, last_seen_at, last_verified_at,
             acknowledged_at, acknowledged_by_user_id, resolved_at, reopened_at,
             last_audit_event_id
           ) VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, NULL, NULL, NULL, NULL, ?)`,
        )
        .bind(
          id,
          guildId,
          issueKey,
          finding.ruleKey,
          finding.targetId,
          finding.severity,
          finding.title,
          finding.affectedTarget,
          finding.reason,
          finding.expectedResult,
          finding.observedResult,
          finding.suggestedFix,
          evidenceJson,
          checkedAt,
          checkedAt,
          checkedAt,
          auditEventId ?? null,
        )
        .run();

      const inserted = await getGuildIssueById(db, guildId, id);
      if (inserted) {
        transitions.push({ issue: inserted, transition: 'opened' });
      }
    } else if (existing.status === 'resolved') {
      await db
        .prepare(
          `UPDATE guild_issues
           SET severity = ?, status = 'reopened', title = ?, affected_target = ?,
               reason = ?, expected_result = ?, observed_result = ?, suggested_fix = ?,
               evidence_json = ?, stale = 0, last_seen_at = ?, last_verified_at = ?,
               resolved_at = NULL, reopened_at = ?, acknowledged_at = NULL,
               acknowledged_by_user_id = NULL,
               last_audit_event_id = COALESCE(?, last_audit_event_id)
           WHERE id = ? AND guild_id = ?`,
        )
        .bind(
          finding.severity,
          finding.title,
          finding.affectedTarget,
          finding.reason,
          finding.expectedResult,
          finding.observedResult,
          finding.suggestedFix,
          evidenceJson,
          checkedAt,
          checkedAt,
          checkedAt,
          auditEventId ?? null,
          existing.id,
          guildId,
        )
        .run();

      const reopened = await getGuildIssueById(db, guildId, existing.id);
      if (reopened) {
        transitions.push({ issue: reopened, transition: 'reopened' });
      }
    } else {
      await db
        .prepare(
          `UPDATE guild_issues
           SET severity = ?, title = ?, affected_target = ?,
               reason = ?, expected_result = ?, observed_result = ?, suggested_fix = ?,
               evidence_json = ?, stale = 0, last_seen_at = ?, last_verified_at = ?,
               last_audit_event_id = COALESCE(?, last_audit_event_id)
           WHERE id = ? AND guild_id = ?`,
        )
        .bind(
          finding.severity,
          finding.title,
          finding.affectedTarget,
          finding.reason,
          finding.expectedResult,
          finding.observedResult,
          finding.suggestedFix,
          evidenceJson,
          checkedAt,
          checkedAt,
          auditEventId ?? null,
          existing.id,
          guildId,
        )
        .run();
    }
  }

  for (const existing of existingResult.results) {
    if (existing.status === 'resolved' || activeKeys.has(existing.issue_key)) {
      continue;
    }

    if (canConfirmResolved(existing.rule_key, botAccess, diagnosticsEnabled)) {
      await db
        .prepare(
          `UPDATE guild_issues
           SET status = 'resolved', stale = 0, last_seen_at = ?, last_verified_at = ?,
               resolved_at = ?, last_audit_event_id = COALESCE(?, last_audit_event_id)
           WHERE id = ? AND guild_id = ?`,
        )
        .bind(checkedAt, checkedAt, checkedAt, auditEventId ?? null, existing.id, guildId)
        .run();

      const resolved = await getGuildIssueById(db, guildId, existing.id);
      if (resolved) {
        transitions.push({ issue: resolved, transition: 'resolved' });
      }
    } else {
      // Scope/bot presence did not allow confirming resolution (e.g., bot removed) -> mark stale
      await db
        .prepare(
          `UPDATE guild_issues
           SET stale = 1, last_seen_at = ?,
               last_audit_event_id = COALESCE(?, last_audit_event_id)
           WHERE id = ? AND guild_id = ?`,
        )
        .bind(checkedAt, auditEventId ?? null, existing.id, guildId)
        .run();
    }
  }

  const issues = await listGuildIssues(db, guildId);
  return { issues, transitions };
}

export async function listGuildIssues(
  db: D1Database,
  guildId: string,
): Promise<GuildIssue[]> {
  const result = await db
    .prepare(
      `SELECT id, guild_id, issue_key, rule_key, target_id, severity, status, title,
              affected_target, reason, expected_result, observed_result, suggested_fix,
              evidence_json, stale, first_seen_at, last_seen_at, last_verified_at,
              acknowledged_at, acknowledged_by_user_id, resolved_at, reopened_at,
              last_audit_event_id
       FROM guild_issues
       WHERE guild_id = ?
       ORDER BY
         CASE status
           WHEN 'reopened' THEN 0
           WHEN 'open' THEN 1
           WHEN 'acknowledged' THEN 2
           WHEN 'resolved' THEN 3
         END ASC,
         CASE severity
           WHEN 'error' THEN 0
           WHEN 'warning' THEN 1
           WHEN 'unknown' THEN 2
         END ASC,
         last_seen_at DESC`,
    )
    .bind(guildId)
    .all<RawGuildIssueRow>();

  return result.results.map(mapIssueRow);
}

export async function getGuildIssueById(
  db: D1Database,
  guildId: string,
  issueId: string,
): Promise<GuildIssue | null> {
  const row = await db
    .prepare(
      `SELECT id, guild_id, issue_key, rule_key, target_id, severity, status, title,
              affected_target, reason, expected_result, observed_result, suggested_fix,
              evidence_json, stale, first_seen_at, last_seen_at, last_verified_at,
              acknowledged_at, acknowledged_by_user_id, resolved_at, reopened_at,
              last_audit_event_id
       FROM guild_issues
       WHERE guild_id = ? AND id = ?`,
    )
    .bind(guildId, issueId)
    .first<RawGuildIssueRow>();

  return row ? mapIssueRow(row) : null;
}

export async function acknowledgeGuildIssue(
  db: D1Database,
  params: {
    guildId: string;
    issueId: string;
    actorUserId: string;
    auditEventId: string;
    nowIso: string;
  },
): Promise<GuildIssue | null> {
  const res = await db
    .prepare(
      `UPDATE guild_issues
       SET status = 'acknowledged',
           acknowledged_at = ?,
           acknowledged_by_user_id = ?,
           last_audit_event_id = ?
       WHERE guild_id = ? AND id = ? AND status IN ('open', 'reopened', 'acknowledged')`,
    )
    .bind(
      params.nowIso,
      params.actorUserId,
      params.auditEventId,
      params.guildId,
      params.issueId,
    )
    .run();

  if ((res.meta?.changes ?? 0) === 0) {
    return null;
  }
  return getGuildIssueById(db, params.guildId, params.issueId);
}

export async function reopenGuildIssue(
  db: D1Database,
  params: {
    guildId: string;
    issueId: string;
    auditEventId: string;
    nowIso: string;
  },
): Promise<GuildIssue | null> {
  const res = await db
    .prepare(
      `UPDATE guild_issues
       SET status = 'reopened',
           reopened_at = ?,
           resolved_at = NULL,
           acknowledged_at = NULL,
           acknowledged_by_user_id = NULL,
           last_audit_event_id = ?
       WHERE guild_id = ? AND id = ?`,
    )
    .bind(
      params.nowIso,
      params.auditEventId,
      params.guildId,
      params.issueId,
    )
    .run();

  if ((res.meta?.changes ?? 0) === 0) {
    return null;
  }
  return getGuildIssueById(db, params.guildId, params.issueId);
}

export function getLinkedAuditEventsForIssue(
  issue: GuildIssue,
  auditEvents: AuditRecord[],
): AuditRecord[] {
  return auditEvents.filter((event) => {
    if (event.guildId !== issue.guildId) return false;
    if (issue.lastAuditEventId && event.id === issue.lastAuditEventId) return true;
    const detailIssueId = event.detail?.issueId;
    if (typeof detailIssueId === 'string' && detailIssueId === issue.id) return true;
    return (
      event.action === 'intendant.check' ||
      event.action === 'diagnostics.refresh' ||
      event.action === 'module.toggle'
    );
  });
}
