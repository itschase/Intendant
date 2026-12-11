# Intendant network implementation status

Protected `main` includes the first release from [PR #74](https://github.com/itschase/Intendant/pull/74) at `3259d8e105fac2c91454f7c438025c593aa6da6b`. The [pinned Linux verification](https://github.com/itschase/Intendant/actions/runs/48719929095) passed on candidate `5cccf23e7638a1d0d995df54cb61554745f37653`. The two commits have tree `7c028a6b75ea1af67ca49ab52f726c48d8d5abfa`. The [main verification](https://github.com/itschase/Intendant/actions/runs/48720678727) also passed. Cloudflare Workers Builds reports that main commit for live version `8f3f7e2a-eb44-415a-9177-d422220a8e44` at 100 percent traffic. The public home page rendered.

| Requested area | Repository coverage | Remaining |
| --- | --- | --- |
| Account | Account home loads a network portfolio automatically once an eligible server is verified. Counts include only peers for which current Discord OAuth verifies ownership or Administrator. Links open the explicit server workspace. Confirmed sign-out everywhere revokes the current user's sessions and clears their stored token material. | Redacted account export and a retention and ownership policy for account deletion. |
| Project settings | Network name, current workspace access, server permissions and connection controls. | Separate operator and bot locale, IANA time zone, update destinations and broader network pause controls. |
| Logging | Four metadata categories, private destinations, coalesced counts and last outcomes. Pausing suspends cross-server routes. Resumption checks current authority and the destination again. | Independent audit ledger, more metadata categories, filters and redacted export. |
| Network profile | Private display name, description and network accent. | Versioned public preview and publish, per-guild consent, reviewed invites and unpublish. |
| Server profile | Private profile and server card. | Per-guild bot identity overrides, field checks and apply receipts. |
| Branding | Server Brand Kits and Embed Studio. | Per-field network inheritance, override and resolved preview. |
| Channel mirror | Content-free routing rehearsal with audience, consent and exact receipt checks. | Approved content access, separate endpoint consent, verified audience, and create delivery before archive, reverse, attachment, edit or delete support. |
| Sticky messages | Scoped Node Gateway pilot with nonce-based readback and guarded cleanup. | Authorized disposable-server proof with real Gateway intake and Discord response. |
| Channel automations | Opt-in channel settings, up to five distinct reactions, independent fixed-name threads, persisted cooldown and individual receipts. | Authorized disposable-server pilot and longer activity history. |
| Roles | Reaction Roles, panels with caps, selected-member batch operations and Member Perks. | Grant provenance across features, timed expiry, fleet jobs, undo and verified Server Tag evidence. |
| Connections | One action for a verified dual Administrator, including old pending requests in either direction. Rechecks exact bot installations and current human authority, a retry is idempotent, and bilateral approval remains available. | Generalized per-feature consent records and authenticated end-to-end review. |
| Sync | Owner-approved one-way mappings, read-only individual preview, and explicit add-only apply with fresh checks and a bounded attempt ledger. | Drift review, bounded reconciliation and provenance-backed removal. |
| Role rules | Saved, versioned and inert rules for a currently verified pair, with the existing rule predicates, priority checks, conflict reporting and cycle validation. | Reviewed rollout, complete hierarchy and provenance checks for proposed decisions, and live dispatch. |
| Sub-servers | Server picker, topology, current permission lock and on-demand connection health for managed peers. | Deeper freshness and capability-specific remediation. |
| Network social alerts | Bounded fan-out with isolated delivery failures, saved target errors, destination history and route checks before delivery. | Per-target design/sender settings, richer readiness and recovery, and authenticated live proof. |

## Verification and rollout

Migrations `0051`–`0053` are additive. The upgrade fixture starts from the merged foundation schema and checks preservation of basic automation and its receipts. Inactive cross-server log routes are suspended under both Worker versions. The previous Worker pauses advanced automation settings. Rule drafts cannot run effects.

The continuation's local run passed 102 tests across 20 suites, including a schema upgrade. Lint, typecheck, both lockfiles, both budget checks, and the Worker, dashboard and Gateway builds passed. The available Windows Node is 26.13.1. The release verifier requires 26.15.0. The local test run excludes one Miniflare probe that cannot bind loopback sockets in this environment. The in-app browser could not reach the local dashboard fixture. Authenticated desktop and mobile walkthroughs remain open. The candidate requires exact protected verification on its review branch.

The continuation is on `codex/network-continuation`. No production migration, deployment, pilot activation, or real Discord effect was performed for this branch.
