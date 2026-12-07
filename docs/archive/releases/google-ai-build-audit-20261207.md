# Google AI Studio release audit: December 7, 2026

- Previous green source: `8e67899`. Direct Google AI import: [`4ba17f7`](https://github.com/itschase/Intendant/commit/4ba17f7e7a8003f2863d6f0a2b77e8757c5d8cbc).
- [Failed verification run](https://github.com/itschase/Intendant/actions/runs/47891105282): `npm run check:release-lockfiles` passed the npm root comparison, then Bun 1.4.4 rejected the frozen lock. Bun reported that `@fontsource-variable/geist` was not in the manifest. `package.json` did not change in the AI commit, yet both lockfiles did. The GitHub run stopped before lint, typecheck, tests and bundling; the preview was not evidence that the shipped configuration compiled.
- All 26 paths in the import were reviewed against the previous green range. A generated commit description is not feature evidence.

## Changed paths and disposition

| Changed paths in `4ba17f7` | What actually changed | Disposition |
| --- | --- | --- |
| `bun.lock`, `package-lock.json` | Lockfile rewrites without a dependency or font change in the manifest. | Restored both from the matching verified manifest. |
| `scripts/community-gateway-host.ts`, `shared/community-gateway-adapters.ts`, `shared/community-ingest-auth.ts`, `worker/lib/announcement-departure-wake.ts`, `worker/routes/community-ingest.ts` | Introduced a signed dispatcher wake for delayed departure work and resumed sessions. The host used one shared set for all pending guilds, so an earlier deadline cleared later guild or same-guild work. Resume dispatched concurrently to every keyed guild; key configuration also serves unrelated features. | Keep signed guild-bound wake and due-work checks. Preserve per-deadline guild targets, require explicit companion wake opt-in, serialize outbound wakes, coalesce repeat resume signals, reject stale wake stamps, and test staggered departures. Keep production automatic delivery off. |
| `src/App.tsx`, `src/fixture/fixture-adapter.ts`, `src/fixture/fixture-clients.ts`, `src/lib/community-stats-client.ts`, `src/lib/data-adapter.ts`, `src/lib/moderation-client.ts` | Moved synthetic Stats and Moderation clients out of production modules; changed adapter wiring; lazily loaded Overview and Setup; moved fixture banner. This is a refactor, not a feature. The optional fixture getter fallback could construct a live client from a misconfigured fixture adapter. | Keep the split and route loading, but fixtures now require their own clients and cannot fall through to live HTTP. |
| `src/components/AutoRolesCard.tsx`, `IssuesView.tsx`, `NotificationsView.tsx`, `OverviewView.tsx`, `ReactionRolesCard.tsx`, `SocialAlertsView.tsx`, `SocialDeliveryEditor.tsx` | Mostly operator-facing copy (“rule” to “setting”, “alert” or “check”). No sidebar reorganization, new editor, Settings/Diagnostics flow, or Role Panels. | Preserve the relevant copy cleanup; test the existing screens and align stale test wording rather than claiming new coverage. |
| `tests/auto-roles-ui.test.tsx`, `community-gateway-host.test.ts`, `member-announcement-delivery.test.ts`, `moderation-ui.test.tsx`, `social-delivery-history.test.tsx`, `ui-flows.test.tsx` | Updated copy/wiring assertions and added wake tests. The host test covered a same-window batch and abort, not staggered deadlines. | Add staggered two-guild and same-guild regression coverage, scoped opt-in and repeat-resume assertions. |

There was no change to migrations, the sidebar, the Embed Studio component, or the production activation configuration in the AI import. No existing Discord or provider delivery is assumed verified by a test or a source change.

## Comparison against the requested features

Status means **what this import implemented**, not what an earlier Intendant release already had.

| Work order | Finding |
| --- | --- |
| F01 Embed Studio | Not implemented. No new compose-to-send flow or Studio redesign. |
| F02 Creator Hub | Absent. No profiles, ordered platform sections, three cards per platform or publication flow. |
| F03 Role Panels | Absent. Existing Reaction/Auto Roles copy changed; no button/select panels or selection modes. |
| F04 Brand Kits | Absent. No versioned kit, placement upgrades or overrides. |
| F05 Fan Subscriptions | Absent. Existing Social Alerts copy changed; no member opt-ins. |
| F06 Content Bundles | Absent. No cross-platform bundle, merge/split, or single publication. |
| F07 Multi-Server Publishing | Absent. No batch preview or destination receipts. |
| F08 Networks & Directory | Absent. No network, approval, switches or directory. |
| F09 Role Sync | Absent. Announcement wake is unrelated to cross-server grants. |
| F10 Creator Teams | Absent. No creator-specific access or review roles. |
| F11 Member Perks | Absent. No eligibility, claim or redemption. |
| F12 Blueprints | Absent. No portable server configuration or apply/undo. |
| F13 Diagnostics | Not implemented. Existing Issues labels changed; navigation, issue producers and recovery are unchanged. |
| Dashboard navigation | Not implemented. Overview and Setup load lazily and the fixture banner moved; this is not the requested page structure or UI overhaul. |

**Next implementation order:** restore build parity first, then ship a real Compose → Sent vertical slice with a verified fixture route and an independently reviewable PR. Keep Creator Hub, Role Panels and Networks on their own lanes. Require acceptance proof for all 13 work orders rather than another general preview refresh.

**Production boundary:** an authorized external companion requires explicitly scoped guilds, D1 readiness and independently verified live event receipts. A best-effort wake is not durable delivery. This repair does not enable automatic announcements, introduce a cron, start a host, or prove live Discord delivery.
