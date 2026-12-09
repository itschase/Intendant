# Intendant product context for development agents

Intendant is a **Discord operating desk for community owners and creator teams**. It makes real Discord workflows easier to configure and recover, not just easier to generate. The core loop is **connect or select → configure → preview → test safely → save or publish → verify → repair**. Keep an effectful action separate from drafting, rehearsal, saving settings, and checking status.

Use this page to orient a new session, [project assessment](agent-project-assessment.md) to pick work, and [the docs index](README.md) for owning runbooks. Do not copy operating instructions into multiple agent files.

## Product decisions to preserve

- **Operator shortcuts, not fewer capabilities.** Prefill a valid choice when there is an obvious default. Pick actual server channels, roles, sources, or saved components rather than asking for IDs. Keep unusual controls under an explicit Advanced group. Call announcements “settings,” not “rules.” Put lasting operating issues in **Diagnostics**; use concise inline help or a toast when someone can act immediately.
- **Useful visual hierarchy.** Use the existing neutral shadcn system and dense, consistent controls. Make side-by-side preview genuinely useful: responsive sizing, independent scroll when applicable, and real output vs. simulation clearly distinguished. Keep wide graphics as wide as the Discord client allows, not a promise of full channel width. Preserve native lossless WebP for generated artwork and avoid unnecessary visible image descriptions; keep names, links, and controls accessible.
- **Shared message capabilities, separate ownership.** Prefer one Components V2-first message vocabulary and preview pipeline. Embed Studio owns standalone publishing; the feature owns its managed content. Change a Creator Hub in Creator Hub, an announcement in its event tab, and an alert in Social Alerts. Studio may link to those records without taking over their lifecycle. Preserve Classic compatibility; disclose what cannot convert.
- **A Hub is a living directory; an alert is a new event.** Keep individual social cards, native Discord buttons, reusable per-profile design, verified avatars or honest fallbacks, and the last good content on upstream failures. A link or photo check is not an authorized post feed. Normal refresh should update known message receipts in place, not repost or reping.
- **Real event delivery and authority matter.** Welcome, Goodbye, Boost, and Ban use event settings, not a digest schedule. Keep the deliberate Goodbye correlation guard for bans. Never infer Discord permissions from the owner’s view, bypass hierarchy, or change real roles while rearranging a draft. Default to a read-only comparison, an explicit preview, and bounded application with receipts.
- **Free-tier discipline is part of the product.** Use indexed reads, bounded retries and candidate batches, shared cache, and change-only writes. No permanent Worker/Durable Object socket, unbounded polling, or new recurring infrastructure merely to fill a view. Reject untrusted plugins, unsupported API workarounds, and live secret handling in agent outputs.

## Where to look first

| Concern | Evidence and entry point |
| --- | --- |
| Dashboard, navigation and fixture | [src/App.tsx](../src/App.tsx), [routing](../src/lib/routing.ts), [data adapter](../src/lib/data-adapter.ts), [fixture config](../vite.fixture.config.ts), [UI conventions](interface-conventions.md). Fixtures never make live Discord changes. |
| Shared contracts and payloads | [shared/types.ts](../shared/types.ts), [embed validation](../shared/embed-validation.ts), [EmbedPreview](../src/components/EmbedPreview.tsx). Clients must not become the authorization layer. |
| Worker and trust boundaries | [worker/production.ts](../worker/production.ts), [worker/index.ts](../worker/index.ts), [guild authorization](../worker/routes/guilds.ts), [interactions](../worker/routes/interactions.ts); verify authorization in the route that writes, not just guild selection in the UI. |
| Durable state and background work | [Wrangler configuration](../wrangler.jsonc), [migrations](../migrations), [quota guard](../scripts/check-cloudflare-quota.mjs), [Creator Hub budget](creator-hub-refresh.md). The retired DO remains bound for compatibility, not live event processing. |
| Gateway and Discord delivery | [External host](../scripts/community-gateway-host.ts), [Windows application](../desktop/windows/README.md), [announcement delivery](announcement-delivery.md). The Windows process receives events; the deployed Worker validates and handles eligible delivery. A gateway receipt is not a Discord message receipt. |
| Builds and releases | [Development and release](development.md), [branch workflow](branch-workflow.md), [release verification](../.github/workflows/release-verification.yml). Keep independent changes on named worktrees and verify lockfiles with their actual package managers. |

## What complete means here

1. Trace the normal workflow and its correct next action: entry point, valid resource discovery, permissions, edit/save, an exact preview or clearly marked simulation, test, publish, and recovery. Make an explicit applicability decision for undo, revision history, bulk actions, import/export, duplication, and administrative controls; do not add them to every feature by default.
2. Test the boundary that could hurt the operator: stale channel or scope, genuinely missing provider credentials, rate limits, concurrent edits, ambiguous delivery, draft/server switching, and migration overlap. Stay scoped to the event/server/record the user is operating on.
3. Verify the rendered entry point with a browser for meaningful UI changes. Compare 1920×1080, 2560×1440 if density is relevant, 768 px tablet, and ~390 px mobile; inspect keyboard/focus, scroll containers, loading/empty/error states, and overflow. Device preview is not a substitute for actual Discord-client testing when the request is about Discord.
4. Report separately: source present, fixture tested, CI passed, deployed revision verified, production feature configured, and real live receipt. Use a dedicated explicitly authorized destination for live side effects. “Build passed,” “connection ready,” and “Discord posted” are different findings.
