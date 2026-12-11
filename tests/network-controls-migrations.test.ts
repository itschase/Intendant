import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { URL } from 'node:url';
import { expect, it } from 'vitest';

it('upgrades the PR 74 schema while preserving saved logging and sticky routes for older Workers', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const folder = new URL('../migrations/', import.meta.url);
    const migrations = readdirSync(folder).filter(name => name.endsWith('.sql')).sort();
    const apply = (name: string) => db.exec(readFileSync(new URL(name, folder), 'utf8'));
    db.exec('PRAGMA foreign_keys = ON');
    migrations.filter(name => name < '0049').forEach(apply);
    const guild = '190000000000000001';
    const channel = '190000000000000002';
    db.prepare(`INSERT INTO guilds(id,name,created_at,updated_at) VALUES (?, 'Fixture', 'fixture', 'fixture')`).run(guild);
    db.prepare(`INSERT INTO network_event_log_settings(source_guild_id,kind,target_guild_id,channel_id,revision,updated_by,updated_at,
      next_attempt_at,last_attempt_at,last_outcome) VALUES (?,'member_join',?,?,'old','fixture',1,15001,1,'sent')`)
      .run(guild, guild, channel);
    db.prepare(`INSERT INTO sticky_messages(guild_id,channel_id,content,interval_ms,enabled,updated_at)
      VALUES (?,?,'Existing notice',60000,1,1)`).run(guild, channel);
    migrations.filter(name => name >= '0049').forEach(apply);
    const before = db.prepare(`SELECT target_guild_id, channel_id, revision, last_outcome, coalesced_count
      FROM network_event_log_settings WHERE source_guild_id = ?`).get(guild);
    expect(before).toEqual({ target_guild_id: guild, channel_id: channel, revision: 'old', last_outcome: 'sent', coalesced_count: 0 });
    db.prepare(`UPDATE network_event_log_settings SET next_attempt_at = ?, last_outcome = 'unconfirmed'
      WHERE source_guild_id = ? AND kind = 'member_join'`).run(30_001, guild);
    expect(db.prepare('SELECT content, enabled FROM sticky_messages WHERE guild_id = ?').get(guild))
      .toEqual({ content: 'Existing notice', enabled: 1 });
    expect(db.prepare('SELECT COUNT(*) AS count FROM channel_automation_settings').get()).toEqual({ count: 0 });
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    const plan = db.prepare(`EXPLAIN QUERY PLAN SELECT channel_id,action FROM channel_automation_receipts
      WHERE guild_id = ? AND attempted_at >= ? ORDER BY attempted_at DESC, channel_id, action LIMIT 30`).all(guild, 0);
    expect(plan.map(row => row.detail).join(' ')).toContain('idx_channel_automation_guild_recent');
  } finally {
    db.close();
  }
});
