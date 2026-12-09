# Intendant product direction and release audit

## The product

Intendant should be the operating desk for a Discord community and its creators, not a set of disconnected generators. The common workflow is **connect a source -> set a destination and permissions -> preview the actual result -> publish or enable -> see it in history -> update or recover it**. An operator should not need to remember a Discord ID, an API field, or a deployment detail for normal work. Put expert settings behind an explicit Advanced section; do not remove them.

## What usable means

| Area | What is available today | What finished should feel like |
| --- | --- | --- |
| Creator Hub | Public YouTube imports and a daily check were verified on PR #21. Other providers did not have equivalent feeds. | Paste the same kind of profile link for every platform. Show live, recent uploads, broadcasts, clips, or posts as distinct native sections, not generic links. Edit hub and platform covers, order, labels, cards, links, accents, and visibility. Preview desktop and mobile. |
| Social Alerts | Individual provider configuration, test flow, history, and receipts. | Reuse the source linked for Hub. An alert is a new event message; Hub is an update to a living post. No duplicate send, and one provider can fail without hiding the other providers. |
| Embed Studio | Compose, templates, scheduled configuration, and sent receipts. | Use the same publish, search, in-place edit, draft diff, and recovery controls throughout. A paused scheduler should be obvious, not look like a successful schedule. |
| Announcements | Welcome, Goodbye, Boost and Ban controls. Production activation and receipts are verified per server; see [current status](status.md). | Goodbye and Welcome prove live delivery first. Show a per-type readiness check only where actionable, not a wall on the settings page. |
| Roles and Members | Role Panels and role-management workspaces. | Preview exactly what will change, include permission and hierarchy checks, and allow only safe reversals. Add owner-approved fan subscriptions as an opt-in that never removes unrelated roles. |
| Creator Teams | Scoped submit, review, approve or send back, and copy into Studio. | Move approved drafts into an editor with revisions, reusable media and a separate send decision. No implied permissions or autopost on approval. |
| Content Bundles | Curated release links and a primary link. | Start a bundle from a fetched post, add official counterparts across providers, and choose primary, variants and destinations. Never infer that two posts are the same release from the title alone. |
| Branding and Blueprints | Brand accent, pinned versions and scoped JSON templates. | Shared cover, avatar and CTA presets, preview and override per surface, map destination channels explicitly, never copy credentials or role grants. |
| Networks | Owner-approved links, private directory, explicit role sync and bounded multi-server publishing. | Start with a search of the installed servers the operator already manages; link directly only when the same owner has authority on both sides, otherwise request approval. Then reuse Studio content with a reviewable per-server destination plan, partial success, and per-target receipts and retry. |
| Moderation and community | Case workflow, perks and aggregate statistics. | Link cases to the member and exact Discord action, use a clear private staff lane, extend perks with preview and safe claim limits, distinguish no observed data from zero. |
| Diagnostics | Separate workspace for status and recovery. | One place to see auth expired, stale source, permission lost, schedule paused, last attempt, last success and an exact recovery link. Healthy workspaces should stay quiet. |

## Different ways to keep content current

- Automatic default: a daily budgeted check for saved, opted-in feeds. Allow slower cadences and a bounded on-demand check; use provider callbacks where supported for true live alerting. Do not reduce intervals across the entire service to make one provider feel faster.
- Manual editorial mode: pin, hide, reorder, or override a title/thumbnail without losing the feed; a curated post is not a substitute for an unavailable automatic provider. A connected source can be unavailable, empty, or stale; each state needs a distinct treatment.
- Publishing: edit the verified message, never post a duplicate in the background. Maintain last-known-good cards on upstream errors. Allow pausing, explicit channel moves and a recorded manual send. A publish history is not proof of Discord delivery until a verified receipt exists.
- Provider lanes: YouTube public uploads, Twitch Helix with app credentials, TikTok Display API with the creator's consent, Instagram Login with eligible professional accounts, and Kick's official channel/livestream capabilities. Do not promise a Kick VOD or clip catalog without a supported feed. Importing posts into Discord is not publishing back to those social platforms.
- Visual direction: one strong cover, real content hierarchy, recognizable platform rows, and thumbnail groups that match each post. No generated, visible ALT badge or image captions. Keep associated link text accessible and redundant decorative images quiet for screen readers as well.

## Release tests

Test dashboard and Discord payloads at normal and maximum composition, on mobile and desktop. Verify permission errors, pause/resume, upstream failures and zero-change updates, competing worker runs, expired auth, and safe retries. Prove that a manual or scheduled refresh changes exactly one known message or none. Test in a dedicated authorized Discord channel before calling real-world delivery verified. Keep npm and Bun lockfiles stable, run the full test/build/lint suite and migration checks, verify the Cloudflare deployment and registered triggers, and report missing credentials or approval separately.

The production configuration at the start of this audit registered one Creator Hub cron. The dashboard exposing Scheduled Studio items or polling settings does not confirm their background dispatch is active. Neither this audit nor a Creator Hub deployment enables Welcome, Goodbye, or any retired Gateway. The next release must not quietly change those boundaries.
