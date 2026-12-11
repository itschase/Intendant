import { readdir, readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { Miniflare } from 'miniflare';
import { expect, it } from 'vitest';

it('upgrades the deployed 0005 schema without changing existing Embed Studio and social delivery records', async () => {
  const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response() } }',
    d1Databases: { DB: 'community-upgrade-from-production' } });
  try {
    const db = await mf.getD1Database('DB') as unknown as D1Database;
    const dir = new URL('../migrations/', import.meta.url);
    const migrations = (await readdir(dir)).filter(name => name.endsWith('.sql')).sort();
    const apply = async (file: string) => {
      const sql = await readFile(new URL(file, dir), 'utf8');
      const statements = sql.replace(/^--.*$/gm, '').split(';').filter(s => s.trim());
      if (statements.length > 0) await db.batch(statements.map(statement => db.prepare(statement)));
    };
    for (const file of migrations.filter(name => Number(name.slice(0, 4)) <= 5)) await apply(file);
    const guild = '160000000000000001';
    const user = '160000000000000002';
    const t = '2026-12-06T00:00:00.000Z';
    await db.batch([
      db.prepare('INSERT INTO guilds (id,name,created_at,updated_at) VALUES (?,?,?,?)').bind(guild, 'Fixture server', t, t),
      db.prepare(`INSERT INTO embed_templates
        (id,guild_id,name,draft_payload_json,draft_sample_vars_json,published_revision_id,published_version,
          created_by_user_id,updated_by_user_id,created_at,updated_at)
        VALUES ('template',?,'Existing template','{"content":"Preserve draft"}','{}','rev1',1,?,?,?,?)`).bind(guild, user, user, t, t),
      db.prepare(`INSERT INTO embed_template_revisions
        (id,guild_id,template_id,version,message_mode,payload_json,sample_vars_json,created_by_user_id,created_at)
        VALUES ('rev1',?,'template',1,'classic','{"content":"Preserve published content"}','{}',?,?)`).bind(guild, user, t),
      db.prepare(`INSERT INTO social_sources
        (id,provider,external_id,handle,display_name,canonical_url,created_at,updated_at)
        VALUES ('source','youtube','fixture-channel','fixture','Fixture','https://example.invalid/fixture',?,?)`).bind(t, t),
      db.prepare(`INSERT INTO social_alert_rules
        (id,guild_id,source_id,provider,name,channel_id,channel_name,template_id,revision_id,sender_mode,
          created_by_user_id,updated_by_user_id,created_at,updated_at)
        VALUES ('rule',?,'source','youtube','Fixture alert','160000000000000003','fixture','template','rev1','bot',?,?,?,?)`)
        .bind(guild, user, user, t, t),
      db.prepare(`INSERT INTO social_provider_events
        (id,source_id,provider,external_event_id,event_type,dedupe_key,occurred_at,normalized_payload_json,created_at)
        VALUES ('event','source','youtube','fixture-event','upload','fixture-event',?,'{}',?)`).bind(t, t),
      db.prepare(`INSERT INTO social_alert_deliveries
        (id,guild_id,rule_id,provider_event_id,dedupe_key,status,discord_message_id,created_at,updated_at)
        VALUES ('delivery',?,'rule','event','fixture-delivery','sent','160000000000000004',?,?)`).bind(guild, t, t),
    ]);
    const tables = ['guilds', 'embed_templates', 'embed_template_revisions', 'social_sources',
      'social_alert_rules', 'social_provider_events', 'social_alert_deliveries'];
    const originalColumns = await Promise.all(tables.map(table => db.prepare('PRAGMA table_info(' + table + ')')
      .all<{ name: string }>().then(value => value.results.map(column => column.name))));
    const snapshot = () => Promise.all(tables.map((table, index) => db
      .prepare('SELECT ' + originalColumns[index].join(', ') + ' FROM ' + table + ' ORDER BY id')
      .all().then(value => value.results)));
    const before = await snapshot();
    for (const file of migrations.filter(name => Number(name.slice(0, 4)) > 5)) await apply(file);
    expect(await snapshot()).toEqual(before);
    expect(await db.prepare('SELECT network_enabled, network_source_rule_id, network_owner_guild_id, network_configured_at FROM social_alert_rules WHERE id = ?')
      .bind('rule').first()).toEqual({ network_enabled: 0, network_source_rule_id: null, network_owner_guild_id: null, network_configured_at: null });
    expect((await db.prepare('PRAGMA foreign_key_check').all()).results).toEqual([]);
    for (const table of ['community_event_intake', 'announcement_rules', 'persistent_role_enrollments',
      'reaction_role_rules', 'community_stats_counters']) {
      expect(await db.prepare('SELECT COUNT(*) AS n FROM ' + table).first()).toEqual({ n: 0 });
    }
  } finally {
    await mf.dispose();
  }
}, 20_000);
