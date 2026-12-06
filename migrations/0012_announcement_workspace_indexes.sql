-- Keep rule/history browsing scoped and ordered without a temporary sort per request.
CREATE INDEX announcement_rules_by_published ON announcement_rules(guild_id, published_at DESC, id);
CREATE INDEX announcement_deliveries_by_queued ON announcement_deliveries(guild_id, queued_at DESC, rule_id, event_key);
