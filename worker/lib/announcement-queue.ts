import { classifyAnnouncement, type AnnouncementEventKind } from '../../shared/announcement-events';
import { defaultBannerRuleId } from '../../shared/announcement-design';
import type { CommunityEvent } from '../../shared/community-events';

type Observation = Pick<CommunityEvent, 'guildId' | 'subjectId' | 'kind' | 'observedAt' | 'member' | 'replayed'>;

/** Plan one subject at a time. The caller must revisit held departures after the correlation window. */
export async function enqueueSubjectAnnouncements(db: D1Database, guildId: string, subjectId: string, now: number) {
  const { results } = await db.prepare(`SELECT event_key, kind, observed_at, member_json
    FROM community_event_inbox WHERE guild_id = ? AND subject_id = ?
    ORDER BY observed_at DESC, event_key DESC LIMIT 120`).bind(guildId, subjectId).all<{
      event_key: string;
      kind: CommunityEvent['kind'];
      observed_at: number;
      member_json: string | null;
    }>();

  // Fail closed if the context might be truncated. In particular, a missing ban
  // or screening observation must not turn into an eligible announcement.
  if (results.length === 120) return { queued: 0, truncated: true };
  const observations: Observation[] = results.map((row) => {
    const member = row.member_json ? JSON.parse(row.member_json) as (NonNullable<CommunityEvent['member']> & {
      replayed?: true;
    }) : null;
    return { guildId, subjectId, kind: row.kind, observedAt: row.observed_at, member, replayed: member?.replayed };
  });

  const statements: D1PreparedStatement[] = [];
  for (const [index, event] of observations.entries()) {
    const immediate = classifyAnnouncement(event, observations, now, false);
    const screened = event.kind === 'member_join' && classifyAnnouncement(event, observations, now, true) === 'join';
    const kind = immediate ?? (screened ? 'join' : null);
    if (!kind) continue;
    statements.push(insertDelivery(db, guildId, subjectId, results[index].event_key, event.observedAt, kind,
      kind !== 'join' || screened, immediate === null, now));
    if (kind === 'join' || kind === 'ban') {
      statements.push(insertDmDelivery(db, guildId, subjectId, results[index].event_key, event.observedAt, kind,
        kind !== 'join' || screened, immediate === null, now));
    }
  }
  let queued = 0;
  for (let offset = 0; offset < statements.length; offset += 25) {
    const batch = await db.batch(statements.slice(offset, offset + 25));
    queued += batch.reduce((total, result) => total + (result.meta.changes ?? 0), 0);
  }
  return { queued, truncated: false };
}

function insertDelivery(db: D1Database, guildId: string, subjectId: string, eventKey: string, observedAt: number,
  kind: AnnouncementEventKind, screened: boolean, screeningOnly: boolean, now: number) {
  return db.prepare(`INSERT INTO announcement_deliveries
    (guild_id, rule_id, event_key, subject_id, channel_id, template_id, revision_id, queued_at, artwork_json)
    SELECT r.guild_id, r.id, ?, ?, r.channel_id, r.template_id, r.revision_id, ?, r.artwork_json
      FROM announcement_rules r
      JOIN embed_templates t ON t.id = r.template_id AND t.guild_id = r.guild_id AND t.archived_at IS NULL
      JOIN embed_template_revisions v ON v.id = r.revision_id AND v.guild_id = r.guild_id AND v.template_id = t.id
      WHERE r.guild_id = ? AND r.kind = ? AND r.id = ? AND r.enabled = 1 AND r.published_at <= ?
        AND ((r.wait_for_screening = 0 AND ? = 0) OR (r.wait_for_screening = 1 AND ? = 1))
    ON CONFLICT(guild_id, rule_id, event_key) DO NOTHING`)
    .bind(eventKey, subjectId, now, guildId, kind, defaultBannerRuleId(kind), observedAt, Number(screeningOnly), Number(screened));
}

function insertDmDelivery(db: D1Database, guildId: string, subjectId: string, eventKey: string, observedAt: number,
  kind: 'join' | 'ban', screened: boolean, screeningOnly: boolean, now: number) {
  return db.prepare(`INSERT INTO announcement_deliveries
    (guild_id, rule_id, event_key, subject_id, channel_id, template_id, revision_id, queued_at, artwork_json)
    SELECT r.guild_id, r.id, ?, ?, 'dm', r.template_id, r.revision_id, ?, r.artwork_json
      FROM announcement_rules r
      JOIN embed_templates t ON t.id = r.template_id AND t.guild_id = r.guild_id AND t.archived_at IS NULL
      JOIN embed_template_revisions v ON v.id = r.revision_id AND v.guild_id = r.guild_id AND v.template_id = t.id
      WHERE r.guild_id = ? AND r.kind = ? AND r.id = ? AND r.enabled = 1 AND r.dm_enabled = 1 AND r.published_at <= ?
        AND ((r.wait_for_screening = 0 AND ? = 0) OR (r.wait_for_screening = 1 AND ? = 1))
    ON CONFLICT(guild_id, rule_id, event_key) DO NOTHING`)
    .bind(eventKey + ':dm', subjectId, now, guildId, kind, defaultBannerRuleId(kind), observedAt, Number(screeningOnly), Number(screened));
}

