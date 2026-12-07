# Product implementation wave

This is the implementation log for the agreed F01–F13 backlog. Routes are scoped to the selected server and fixtures never talk to live Discord. Use the branch review, tests, and deployment record as separate sources of release evidence.

| Work order | Implemented in this wave | Still outside this wave |
| --- | --- | --- |
| F01 Embed Studio | Compose by default; direct sending without creating a template, Templates/Scheduled/Sent sections, one-shot receipts with same-tab refresh recovery, and existing template editing and schedule controls. | Editing one-shot receipts and live delivery verification. |
| F02 Creator Hub | Saved per-server hub, up to four ordered social accounts and three curated cards each, Discord previews, explicit publishing. | Provider refresh, richer layout variants, multiple hubs, linked overflow, and in-place hub revisions. |
| F03 Role Panels | Buttons/dropdowns, single and multiple selection, prerequisites, owner draft/publish/update/disable, signed interactions and grant provenance. | Additional live Discord verification, richer grouping and presentation options. |
| F04 Brand Kits | Versioned guild kits, pinned per-surface placements and explicit Studio draft application. | Full Hub and Directory application and placement rollout UI. |
| F05 Fan Subscriptions | Not implemented in this wave. | Per-member creator, platform and alert-type preferences with safe delivery. |
| F06 Content Bundles | Saved, explicit cross-platform release lists, primary link, preview and reviewed publication as one message. | Richer media and merge/split workflow. |
| F07 Multi-Server Publishing | Explicit plain-text publishing to two to five independently verified servers, with one channel and individual receipts per server. | Rich-message batches and durable saved publication plans. |
| F08 Network & Directory | Invite, accept, pause or disconnect linked servers; opt-in private directory for approved peers. | Public directory publishing and wider network capability management. |
| F09 Role Sync | Directional, jointly approved mappings and targeted add-only application; no background synchronizer or sweeps. | Authorized live role verification and automatic reconciliation. |
| F10 Creator Teams | Not implemented in this wave. | Creator-specific review and publish delegation. |
| F11 Member Perks | Owner-managed offers, authenticated membership/role verification, private reward URLs, and atomic claim caps. | Additional reward automation and off-platform fulfillment. |
| F12 Server Blueprints | Portable Brand Kit and Creator Hub exports, import preview, append-only Brand Kits and guarded initial Creator Hub apply. | Role/channel mapping, more template types and general undo. |
| F13 Diagnostics | Existing Issues links now open Diagnostics; scoped check-area filters and the existing announcement delivery checks share the same workspace. | Broader issue producers and per-issue recovery across all new modules. |

The sidebar groups Server, Messages, Creators, Community, Networks and Operations. Links stay server-scoped; activity and notification history remain separate. D1 changes are additive. The wave does not add a cron, Durable Object, Gateway process, billing dependency, or switch on member announcements. Keep actual Discord delivery and production smoke distinct from fixture checks.
