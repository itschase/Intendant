# Portable Blueprints

Use **Blueprints** in the source server to export a saved Brand Kit or Creator Hub. In the destination server, select the JSON file (or paste it), compare the destination’s current and after-import settings, and explicitly apply. Switch servers before previewing another destination. A review is read-only and does not carry over when you switch servers.

- Brand Kits are copied as new v1 kits. Existing kits and placements stay unchanged. The preview flags names already in use and blocks identical kits.
- Creator Hub imports create a saved draft only when the destination has no existing hub. The server rejects an import if someone saves a hub after the preview. Nothing is posted to Discord. Automatic profiles import as saved links and post cards (with existing visible overrides applied), without enabling refresh. Turn automatic updates on separately in the destination Hub.
- JSON uses schema `intendant-blueprint`, version 1. It carries only the selected feature's supported settings. No server or channel IDs, member data, placements, publications, or credentials are exported. Signed links and private server links are rejected; use public asset URLs.

This first scope does not copy Discord roles or permissions, overwrite existing configurations, or roll back imports. It reuses the guild-scoped Brand Kits and Creator Hub APIs, without a Worker binding, migration, or background task.
