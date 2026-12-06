# Intendant community customization audit

Release assessment. This is not a parity or production sign-off.

| Workspace | Available on the continuation branch | Remaining product or platform constraint |
| --- | --- | --- |
| Join / leave / ban / boost | Independent rules per event, channel choice, screening, pinned Embed Studio revisions, duplicate/edit/disable, paginated rules and delivery receipts. No subscription or per-guild rule-count gate. | Event delivery awaits an operating Gateway and delivery clock. Ban destinations must hide the channel from @everyone; an owner must authorize configuration. Studio uploads are not yet supported by this dispatch path. |
| Announcement artwork | Classic attachment or Components V2 gallery; WebP preferred with PNG fallback, four layouts, canvas dimensions, three text scales, two badge shapes or none, optional directional gradient, independent text alignment, configurable procedural texture (pattern, color, spacing, opacity), independent palette and accent placement, tokenized or blank title/subtitle. V2 card can precede or follow the authored components. Preview and dispatch resolve the same variables. | 480,000-pixel raster budget, fixed bitmap font, no full Unicode font coverage, avatar layers, remote or custom backgrounds, or arbitrary placement. A V2 gallery occupies one of Discord’s 40 components. |
| Private stats | Owner opt-in per module, exclusions, 24-hour through 90-day aggregation and CSV, separate coverage for activity, no raw content in exported data. Optional bounded message and voice Gateway producers enable for explicitly listed guilds. | Collectors fail closed across outages and high loads; voice waits for a fresh full snapshot. A live Gateway is required. |
| Statistics channels | Save multiple independently configured locked voice counters, each with preview/apply and a separate cooldown. Removing a binding does not touch the Discord channel. Supports member, online, and boost templates. Existing channel protections, write throttles and owner checks remain. | Optional per-channel refresh from 15 minutes to 24 hours. Renames stop on changed owner, unsafe channel, a manually changed name, or uncertain write. Measure Discord limits during the pilot. |
| Role automation | An owner configures independent add-only participation role rules in Roles & Permissions. Dispatch is separately off by default, uses screened join evidence, fresh Discord reads, and durable receipts. Deferred screening can match the same join within inbox retention; bounded delivery grace starts at the first eligible screening update, not the original join. | Verify live routing, screening field availability, rate limiting, and restart recovery before enabling. Add-only reaction grants and explicit persistent enrollments have separate pilot requirements; automatic whole-server snapshots and reaction-driven removals are not included. |

| Shared color palettes | Server owners can save, edit, or remove named background, text, accent and optional gradient colors with no per-guild count cap. Apply to announcement artwork or copy the accent into a classic embed, Components V2 container, or social alert rule. Authorized managers can apply presets in their drafts. | Palette values are copied, never linked to historical designs. Existing posted alerts are not changed by edits to the rule or palette library. |

The pagination change replaces the former 100-rule and 50-receipt display ceilings with indexed pages. Those page sizes are query boundaries, not limits on how many rules an owner can configure. Retain tenant, authority, delivery-budget, resource, and privacy safeguards; explain them separately from subscription/feature restrictions.

## Release rules

* Keep production on main with existing secrets and variables. No staging deployment is required; local fixtures and mocked Discord are not one.
* This branch is not release complete. Do not merge on a mocked green build alone. Keep an end-to-end readiness checklist that includes live WebP/V2 rendering, owner-approved destinations and role behavior, verified retention and coverage, D1 usage and Discord throttles.
* Migrations through 0019 are required for the combined community release. Do not activate Cron, setting flags, Gateway or guild intake simply because the database is compatible.
* Discord documentation: [Components reference](https://docs.discord.com/developers/components/reference#media-gallery), [Gateway lifecycle and intents](https://docs.discord.com/developers/events/gateway).

## Verification on this branch

- Local Chromium fixture layouts for Announcements, Stats, and Statistics Channels checked at 390 and 1440 CSS pixels. Expanded card options and the new report/counter controls fit without horizontal overflow.
- D1 migrations 0012 and 0013 applied locally. An in-memory upgrade protected an existing counter's name, cooldown and uncertain outcome, accepted a second counter for the same server, and passed SQLite foreign-key validation.
- Typecheck, lint (no errors; three existing unrelated warnings), Worker and host builds, and production dependency audit passed.
- Automated Discord tests use synthetic accounts and mocked REST. No Discord message, role, server or channel was changed for verification.

A definite Discord throttle during role verification or assignment leaves the join eligible for a later tick after the durable backoff. That tick must repeat screening, membership, role safety, and configuration checks. An ambiguous assignment is not retried automatically.

Persistent Roles now lets an owner explicitly remember an already-held ordinary participation role for one screened member, for 1–90 days. The owner can renew or forget it without changing Discord roles. A newer verified ban cancels it. A later screened rejoin reloads current Discord state, rejects privilege changes or staff roles, and shares a single join/role claim with Auto Roles. The feature remains separately paused unless Gateway intake and COMMUNITY_PERSISTENT_ROLES_ENABLED are both active. With intake paused, do not rely on it to observe a ban; forget the enrollment before later enabling delivery if needed.

Reaction Roles supports multiple normal Unicode or custom emojis on Intendant-authored text and announcement messages. Copy the message link to configure a rule without sending or editing the message. It verifies the member still reacted before applying a normal participation role. Unreacting, clearing one emoji, and clearing all reactions stop pending grants but do not remove assigned roles. Staff roles, webhook-authored messages, old reactions, and Super Reactions do not grant. Rule pages have no subscription cap; jobs expire, and inactive reaction work is cleaned by maintenance. Grant-only is explicit: Discord does not supply enough provenance to safely undo an assignment a moderator or unrelated feature may also own.
