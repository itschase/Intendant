# Portable Blueprints

Use **Blueprints** in the source server to export a saved Brand Kit, Creator Hub, or Content Bundle. In the destination server, select the JSON file (or paste it), compare the destination’s current and after-import settings, and explicitly apply. Switch servers before previewing another destination. A review is read-only and does not carry over when you switch servers.

- Brand Kits are copied as new v1 kits. Existing kits and placements stay unchanged. The preview flags names already in use and blocks identical kits.
- Creator Hub imports create a saved draft only when the destination has no existing hub. The server rejects an import if someone saves a hub after the preview. Nothing is posted to Discord. Automatic profiles import as saved links and post cards (with existing visible overrides applied), without enabling refresh. Turn automatic updates on separately in the destination Hub.
- Content Bundle imports preserve the title, description, primary link, and alternates. Check the listed URLs before applying. Imports add a separately editable revision 1 bundle, never copy a message destination or send history, and never post to Discord. The destination review blocks existing identical bundles; matching titles alone do not overwrite anything. Open [Content Bundles](content-bundle-workflow.md) in the destination to edit and send later.
- JSON uses schema `intendant-blueprint`, version 1. It carries only the selected feature's supported settings. No server or channel IDs, member data, placements, publications, or credentials are exported. Signed links and private server links are rejected; use public asset URLs.

This first scope does not copy Discord roles or permissions, overwrite existing configurations, or roll back imports. It reuses the existing guild-scoped Brand Kits, Creator Hub, and Content Bundles APIs, without a Worker binding, migration, or background task.
