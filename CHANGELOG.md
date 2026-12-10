# Changelog

## Unreleased

- Public release readback now checks canonical routes, redirect behavior, content types and headers, with resumable batches for larger sites. Provider configuration stays part of the verified export package.
- Hashed public assets no longer inherit conflicting cache lifetimes from overlapping header rules. The public app reports an unavailable site instead of substituting starter copy after an API failure.
- Added a journaled staging/promotion protocol and read-only external static verifier. Production promotion and access cutover remain separate operator decisions.

- Paused the managed announcement receiver to protect the shared Durable Objects quota. Saved announcement rules and previews remain available. Dashboard reads and rule saves no longer start the receiver.

- Activated the Discord Gateway receiver and scheduled sender for the selected test server. Existing per-event switches and destinations stay unchanged; stale events are not replayed as announcements.

- Added exact hex entry and presets to banner color controls. Failed exact previews show a retry and preserve the draft.
- Announcements now identify which delivery settings are off so a saved rule is easier to distinguish from confirmed Discord delivery.

- Added Embed Studio for composing, previewing and publishing Discord messages as Intendant or through an authorized webhook. Added server bot-profile controls and an initial Social Alerts workspace.
- Restored the dependency lockfiles for the dashboard's existing Radix theme and fonts so Cloudflare can install dependencies reproducibly and deploy from `main`.
- Documented the Intendant product proposal and research across server administration, community tools, staff workflows, creator integrations, customization, and automation so pilot features can be selected independently.
- Added operations and two-server pilot evidence plans that define how to test permissions, tenant isolation, delivery recovery, and backups before inviting server owners.
- Added Google AI Studio build and design briefs as starting points for the Phase 0 prototype and its staging review.
