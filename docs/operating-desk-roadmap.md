# Intendant operating desk

Use the [product audit](product-direction.md) and [workflow acceptance checklist](workflow-parity-checklist.md) as the design baseline. Prefer finishing a work cycle over adding a page with no next step. Use independent local branches and one integration branch. Mention only capabilities whose actual setup and delivery have been verified.

## Workspaces that connect

| Track | Why it belongs | Evidence to require |
| --- | --- | --- |
| Workspace Finder | Find "welcome", "message templates", a network, or another server by its ordinary name. | Keyboard and pointer from the Find button, without a global shortcut; same navigation and unsaved-draft guard as the sidebar; no searches leave the browser. |
| Source Library | See which creator profiles are already in Hub or Alerts; prepare a draft in the other workspace. | Guild isolation, distinguish saved links from connected providers, no write or publish when navigating. |
| Rollout Plans | Save a multi-server target plan instead of rebuilding the same list every week. | Recheck access and target channels on restore; never restore a send token, automatically send, or retry an unknown outcome. |
| Delivery Desk | See the difference between blocked configuration, unverified readiness, and an actual receipt. | Authorized narrow summary, no active tests or retries just by opening it, actionable recovery links. |
| Studio Template Library | Find the saved version you need and reuse it in Compose without altering the original. | Search respects actual filters; replacing nonempty Compose requires confirmation; no network write. |
| Fan Subscriptions | Let members choose specific interests explicitly using the existing guarded role flow. | Verify an actual signed interaction; opt-out must not remove roles the system cannot prove it granted. Selecting a role to notify remains an owner decision. |

## Next substantial directions

- **Create once, publish on purpose:** turn an approved creator draft or an imported clip into a preview of a Hub post, a Content Bundle, an Alert, or a saved Studio template. Show provenance and prevent silent global changes.
- **Campaign briefs:** gather an event series, selected content and preset in one saved plan, then generate separately reviewable channel deliveries. Archive a completed campaign without deleting its receipts.
- **Cross-server change preview:** before adopting a Blueprint, show destination mappings and permission differences. Record what was skipped, and offer revision rollback only for objects the tool wrote.
- **Delivery receipt search:** Studio → Sent searches loaded results by destination, sender, template, content summary, or ID without another request. Use **Find by Studio record ID** for an exact older record, or follow its prefilled link from Diagnostics. The lookup reads one indexed row after verifying server access; it cannot send, retry, or modify anything. Provider-history search and duplicate-avoidance evidence remain separate work.
- **Source lifecycle:** show last fetched, last known good, authorization expired and explicit disconnect. Reuse verified provider bindings only when the operator can see the scope and revoke it.
- **Creator coverage:** add supported Twitch and official creator-consented Instagram/TikTok connections; prove their first signed-in fetch separately from available UI. Keep unsupported Kick history distinct from current live status.
- **Announcement activation runbook:** prove Goodbye/Welcome in a dedicated authorized destination, then separate per-guild setup and activation from global account state. No silent reactivation of retired or costly gateways.
- **Permission review:** explain channel and role failures from one view and preview the smallest authorized remedy. Do not write permission changes without explicit operator review.
- **Role-change history:** show which grants came from a panel, a person, or an external automation; avoid stripping manually granted roles during an opt-out.
- **Perk lifecycle:** preview, schedule visibility, audit redemption limits and archive offers without exposing private claim URLs in staff exports.
- **Community data:** transparently distinguish missing observations from zero attendance; build trends from already collected data, not new polling just to fill a chart.
- **Shared media and brand controls:** use a named preset across Hub, Studio and Announcements with explicit per-surface overrides. Templates should retain attachments, not stale external credentials.

No new recurring infrastructure is needed for local search, restore, preview, draft handoffs, or per-user configuration. Treat external event feeds, sending and permissions as separate release gates.
