# Project review: December 6, 2026

Base: `44664f8`. This pass separates fixed defects, test evidence, and features that still need a real Discord or provider test. It does not alter deployment flags, add schedules, or send to Discord.

| Area | Verified or changed | Still open |
| --- | --- | --- |
| Dashboard and setup | Fixture navigation through Appearance, Roles & Permissions, Setup to Issues, Social Alerts, and Embed Studio. Appearance uses one workspace request and still lists sender options. Setup jumps to the owner’s delivery status. | Unauthenticated live health is not a signed-in production walkthrough. |
| Announcements | Reproduced a lost wake with two overlapping, signed fixture events. Retained the existing per-server send guard; the active send rechecks once for ready work. A competing wake skips Discord reads while the guild is sending. | Production is still off. A separately hosted receiver, delayed Goodbye recovery, and real event receipts must be verified before enablement. |
| Studio and artwork | Ran draft, revision, destination, preview, and lossless WebP suites. Private media fetches now require fresh authorization instead of browser reuse after a session change. Public-link cache behavior is unchanged. | No new evidence that the reported fuzzy font is resolved in Discord. Verify representative fonts and 1:1 images in a controlled live test. |
| Social Alerts | Composer, delivery history, and the provider integration use synthetic data. Bad path encoding fails before Discord or storage work. | No new real provider subscription, replay, or alert send was performed. |
| Roles, permissions and other modules | Existing role, member, audit, reaction-role, moderation, notifications, and stats suites cover authorization and planned changes. Browser verified the fixture roles screen. | No role grants, bans, webhook changes, or other real Discord actions were run. Parked feature branches are not assumed production-ready. |
| Storage and release | Existing D1 model and migrations are unchanged. Authorization checks cover anonymous and wrong-server reads. Both dependency locks, the deployment quota gate, lint, types, and builds remain release checks. | Account quota and live provider behavior still need verification for an activation. The gate is not a live usage alert. |

When improving a parked branch, first reproduce the user-visible failure or missing workflow on the current base. Release only independently verified commits. Keep draft test-send, replay, and role preview work separate until their scope, idempotence, and old-state handling are proven.
