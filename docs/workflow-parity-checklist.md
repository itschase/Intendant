# Workflow parity and release evidence

This checklist compares outcomes, not proprietary source, branding, or the packaging of another service. Local feature branches can build in parallel; a separate reviewed candidate joins them.

| Workflow reference | What Intendant should match | What Intendant should improve |
| --- | --- | --- |
| [Koya announcements](https://docs.koya.gg/en/dashboard/messaging/announcements/) | Open your server, pick Welcome, Goodbye, Boost or Ban, pick a channel, write or style the message, preview, enable if ready. | A blocked event says exactly what is missing in Diagnostics. Goodbye and Welcome must be proven through the actual authorized receiving channel before declaring them active. Keep event settings distinct without duplicating the editor. |
| [Noti](https://docs.noti.bot/) | Start from a creator URL, pick the event and destination, customize the message, and find the send later. | The same verified creator identity should also serve Creator Hub, Content Bundles and Studio. A live alert posts a new event; a Hub refresh only edits the linked card. Track expired consent, last verified fetch and delivery separately. |
| [CloudMod connections](https://docs.cloudmod.io/project-connections) and [setup](https://docs.cloudmod.io/invite-bot) | Pick an installed server by name, distinguish administrator from owner, show pending approval separately, choose setup based on the job. | If the same verified owner owns both, link them once. Show role names only where allowed, preview safe add-only scope, and keep cross-server membership and directory visibility separately opt-in. |
| Intendant Studio and publishing | Compose, review, send, locate the receipt, revisit the same Discord message or a saved template. | Draft, ready, waiting for provider, sent, uncertain and paused are different states. A scheduled draft must never read as if a dormant dispatcher will deliver it. Show recovery before constructing another send. |
| Brand Kits, Blueprints, Creator Teams and Bundles | Import/export safe presets and collaborate without growing permissions. | Reuse a source post in a Bundle without re-entering data. Preserve existing drafts. Moving a review into Studio never auto-publishes; refactor shared presets only where preview and export preserve identity. |
| Community, Moderation and Diagnostics | Setup names a real next action; member changes show exactly which roles or channels are affected. | Keep everyday Tasks/Settings separate from staff auditing. Show last verified state, provide a retry when safe, and never use extra polling to hide a readiness problem. |

## Navigation behavior

- Server selection belongs in the persistent header. Inside a server, browse by task: **Messages**, **Creators**, **Community**, **Networks**, **Operations**. Prefer a tab in the owning workspace over a new top-level page for a small variation.
- Avoid dead ends. A connection can open the selected peer's own network when authorized; a source card can open a draft in Content Bundles; an approved creator draft can open Studio. Keep the current server attached to the link and never write or send during navigation.
- Use one searchable picker pattern for channel and server choices. Recheck authority on writes even if the list was already displayed. No unknown destinations silently become defaults. Selected state, help and errors must work on a narrow mobile viewport and with a keyboard.
- A new action deserves a visible next state and historical evidence. Prefer one clear primary action and place unusual choices under Advanced.

## Proof required before integration

1. Perform the normal workflow end to end with fixture data on desktop and a narrow viewport.
2. Exercise access denied, missing integration, stale or deleted destination, unchanged refresh, and two competing attempts. Assert no duplicate provider writes or new Discord messages when a refresh or a local-only test runs.
3. Verify the no-work path does not introduce polling or unnecessary Cloudflare usage. Use signed provider events when genuinely available, or explicit bounded schedules.
4. Run focused tests on each local branch and full checks on the combined candidate. Real provider credentials, real Discord receipts and production rollout are separate gates.
5. Record anything still partial as such. Public feature parity is an outcome test, not a claim that all integrations or automations are active.
