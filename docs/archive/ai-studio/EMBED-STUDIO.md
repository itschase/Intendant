# Embed Studio and social alerts

> Historical work order. Use the [current engineering handoff](../../ai-studio/README.md) for new work and release instructions.

This work order extends Intendant's current dashboard, server Appearance screen, audit history, and manager Notifications. Build the editor, channel publishing, identity controls, and social alerts as connected workflows in one pass. Use the [working README](../../ai-studio/README.md) to choose the source branch, follow the interface rules, and report the handoff.

## 1. Message library and editor

- Add **Embed Studio** to the existing guild workspace. Give owners a library of templates with search, drafts, published revisions, duplication, archive, and import/export of validated message JSON. A published rule references a specific revision so edits to a draft cannot change running announcements. Allow an explicit upgrade to a newer revision. Keep Discord resource IDs and credentials out of portable templates unless separately mapped on import.
- Build a usable text and classic-embed editor. Cover message content, multiple embeds, author name/icon/link, title/link, description, color, thumbnail, main image, fields and inline layout, footer text/icon, timestamp, attachments, and link buttons where supported. Provide field grouping, keyboard-accessible ordering, add/duplicate/remove, editable sample data, an accurate limits indicator, and a focused Discord-style preview. Exclude Discord-generated fields such as provider, video, and internal proxy URLs from editable payloads. Validate individual fields and the aggregate message on the Worker using the current Discord limits.
- Provide a separate Components V2 mode for supported layouts, text, media, dividers, and buttons. Keep the format explicit because V2 has a different payload shape and its flag cannot be cleared on an existing message. Validate features against the chosen delivery method and webhook ownership. A format transition that cannot be made in place requires a new message and a clear replacement preview. Expose interactive components only where a real interaction handler, ownership, and route exist.
- Use a typed variable catalog shared with social alerts. Include server, source, author, event, URL, and permitted media fields. Validate variables by field type, show example and missing-data behavior, escape provider content, and define when to hide a field or use a fallback. Never evaluate variable text as code or allow arbitrary template execution. Include a practical template for announcements and one for creator activity.
- Add reusable guild assets and permitted externally hosted URLs. Support logo, author/footer icon, thumbnail, attachment and large artwork. Allow a branded image with a background, logo, position, crop, contrast, and optional title as a rendered image attachment or embed image. Discord controls its message and profile layout. A background setting in Intendant means a dashboard surface, a supported Discord profile banner, or artwork rendered into the message. Document which each control affects.

[Discord message fields and embed limits](https://docs.discord.com/developers/resources/message#embed-object) · [Discord Components](https://docs.discord.com/developers/components/reference) · [Discord image data and CDN](https://docs.discord.com/developers/reference#image-formatting)

## 2. Publish to a Discord channel

Let authorized managers choose a channel, a supported thread where applicable, a published template revision, and a delivery mode. Show who it will appear from and which mentions or attachments it will contain before confirmation. Allow test delivery to an explicitly selected channel and manual publishing. Provide a deployment list with channel, sender, revision, time, state, Discord message link, and the original delivery error translated into an actionable next step.

| Sender | Behavior |
| --- | --- |
| **Send as Intendant** | Use the existing bot with server permissions. Use its actual Discord identity in that server. Offer supported message content, embeds and attachments for the destination. |
| **Create a webhook** | Preview the name, avatar and channel, then create an Intendant-managed webhook after an explicit confirmation. Reuse an existing Intendant-managed endpoint where appropriate. Handle rotate/disable, ownership, revoked access and token deletion safely. |
| **Use an existing webhook** | Accept a supported Discord webhook only from an authorized manager. Validate the endpoint format and verify the actual channel and guild with Discord before saving or using it. Do not accept an arbitrary destination URL or silently switch to another transport. |

- Keep webhook tokens encrypted server-side with a documented key, rotation, and revocation path. Store only identifiers and redacted metadata in audit records. Exclude token-bearing URLs from the browser after entry, logs, query parameters, generated previews, and exports.
- Verify user authority, bot capabilities, exact channel/thread scope, and sender mode before every live delivery, including queued work. Require channel access for the acting manager as well as the bot. Recheck the required webhook permission for creation or management and verify the webhook's guild and channel. Respect destination types and permissions, including attachments and embeds. Start with mentions off via an explicit `allowed_mentions` policy, then offer allowlisted roles where authorized. Never turn provider text into an implicit mention.
- Execute Discord webhooks with `wait=true` and retain the returned message ID. When supported, edit the original using the same verified transport. Require an explicit action for deleting or replacing a published message. Keep published revisions and a tamper-resistant event history for confirmation, test, send, edit, delete, and error. Track pending, sent, failed, and uncertain outcomes. Reconcile an uncertain result before retrying to avoid posting twice. Support safe retry, bounded rate-limit handling, and repeat-request deduplication.
- Add simple destination presets and draft previews first. Add scheduled or recurring sends after one manual delivery path is stable, using a reviewed Cloudflare queue or equivalent, a timezone-aware schedule, pause, pending-run inspection, and an audit trail. Keep the actor, tenant, target, revision, and sender ID attached to each job.

[Discord webhook create and execute](https://docs.discord.com/developers/resources/webhook) · [Discord Create Message](https://docs.discord.com/developers/resources/message#create-message) · [Discord rate limits](https://docs.discord.com/developers/topics/rate-limits)

## 3. Bot and webhook identity

- Extend the existing **Appearance** screen. Separate **Discord bot profile**, **Webhook identities**, and **Intendant workspace**. Offer supported guild-specific bot avatar, banner, bio, and nickname from Discord's current-member endpoint. Show a preview, current value, confirmation and per-field outcome. Read back the saved profile from Discord before marking a live change complete. Document any guild, entitlement, permission or rate-limit requirement discovered in the API. Keep changes to the global bot account outside a per-server settings action.
- Add reusable sender profiles with a name and avatar. A webhook can override its display name and avatar for an individual execution where supported. Clearly label whether saving changes the reusable sender profile, the managed webhook default, or one message only. Keep message artwork and background independent of the sender avatar.
- Make media accessible and predictable. Check file type, size and dimensions on the server. Store uploaded assets privately or in a deliberately scoped public store where Discord needs a stable media URL, or attach permitted files directly. Use safe URL and redirect validation when fetching media, including limits on time and response size. Use visible file-picker labels, static fallbacks and rendered mobile previews. Keep the established shadcn theme for the workspace around the previews.

[Discord Modify Current Member](https://docs.discord.com/developers/resources/guild#modify-current-member) · [Discord webhook fields](https://docs.discord.com/developers/resources/webhook#execute-webhook)

## 4. Social alerts that reuse the editor

Add a **Social Alerts** page and rule wizard. Keep existing Notifications for manager and audit alerts. A social rule connects a source and event to a channel, sender identity, and pinned published revision. Support author and keyword filters, cooldown, per-rule pause, optional role mention, test events, last received/last delivered, and a readable event and delivery history. Include useful provider defaults and typed examples.

| Provider | First build and verification |
| --- | --- |
| **Twitch** | EventSub `stream.online`, with an opt-in offline follow-up only if verified. Implement callback challenge, signature verification, replay window, revocation and duplicate handling. Populate source, stream title, category, link and artwork where supported. |
| **YouTube** | Channel uploads using documented push subscriptions. Distinguish new uploads from updates to titles/descriptions, deduplicate by stable video ID and make subscription renewal visible. |
| **RSS / Atom** | New public feed entries, with safe feed fetch, bounded parsing, conditional requests, polling limits, and per-feed/item deduplication. Disable unrestricted fetching if the runtime cannot validate each outbound destination and redirect. |
| **Kick** | Add live alerts if the current official event and authorization path can be verified. Expose capability and failure states before enabling delivery. |
| **Other sources** | Keep a typed provider interface ready for GitHub releases, Bluesky, Mastodon, X, Reddit, authorized TikTok video access, and supported Instagram/Facebook activity. Use the [existing provider research](../../research/INTENDANT_PROVIDER_EXPANSION.md) as an inventory and recheck current endpoints. Each adapter needs documented event support, account requirements, a realistic update cadence, and independent tests before production use. |

- Normalize verified events once and route them to each guild independently. Verify upstream signatures or feed origin before accepting events, persist provider event IDs and destination deduplication, and bound retries. Separate subscription state from rule state so operators can distinguish “paused” from “provider disconnected.” Renew subscriptions, surface provider rate limits and permission failures, and offer a manual check where useful.
- Start provider delivery in preview or isolated staging. Create realistic signed test fixtures, sample uploads/live events and verification tests. Preserve operator settings and audit transitions when a provider is unavailable. Queue delivery only for enabled, authorized rules. Route all provider events through the same template renderer and publisher as manual announcements.

[Twitch EventSub webhooks](https://dev.twitch.tv/docs/eventsub/handling-webhook-events/) · [Twitch stream events](https://dev.twitch.tv/docs/eventsub/reference/stream) · [YouTube push notifications](https://developers.google.com/youtube/data/guides/push_notifications) · [Kick developer docs](https://docs.kick.com/) · [TikTok Display API](https://developers.tiktok.com/docs/en/display-api-get-started/)

## 5. Implementation order and handoff

1. Ship a vertical slice with one reusable draft, validation, preview, and test/manual publish as Intendant. Preserve existing login, Administrator checks, guild selection and routing.
2. Add managed and existing webhook delivery, sender/media customization, message history, and edit/retry. Extend Appearance with supported guild bot profile controls.
3. Ship Twitch and YouTube activity through the same publishing service. Add RSS and verified additional adapters in independent changes. Add schedules and optional capabilities after the shared delivery path has tests.
4. Exercise the entire dashboard on desktop and mobile using the installed shadcn Radix Rhea preset. Include honest empty/limited/error states. Use the existing server picker and navigation. Prefer one clear action per workflow over redundant controls.

Deliver real Worker routes, D1 migrations, typed live and fixture adapters, accessible views, and runnable tests. Keep the current build, authentication, interaction signing, per-guild isolation and production branch controls. Use append-only migration files and identify bindings, credentials by name, version ordering and rollback effects. Explain schema rollout and data compatibility before a new Worker uses the tables. Keep live tokens out of the repository and Google AI Studio.

Run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`. Show that two guilds see only their records. Test every delivery mode with invalid destination/ownership, missing permissions, disabled rule, repeated requests, provider retries, stale revision, invalid media/mention input, and uncertain sends. Test profile permissions, signed webhooks, dashboard reload/Back/Forward, and mobile and keyboard use. Keep integration fixtures out of production output. Report fixture and live results separately.

Demonstrate the full loop with two guilds following the same test creator. One posts as Intendant with an embedded thumbnail. The other posts through a verified webhook with its own logo and a reusable background card. An incoming duplicate creates no extra posts, and pausing one rule leaves the other guild's delivery intact.

Update the working README's status and Session handoff with the source revision, branch or export, unimplemented work, new routes and migration order, provider settings, and validation evidence. Publish each completed, verified update to `main` in the same handoff. If AI Studio cannot publish it, return the branch or ZIP with exact steps for Codex to finish. Production deploys run from `main` only.
