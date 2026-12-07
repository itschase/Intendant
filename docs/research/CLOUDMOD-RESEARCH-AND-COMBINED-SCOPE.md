# Cloudmod research and combined Intendant scope

Authenticated research, 2026-12-06. Source is the owner's signed-in Cloudmod project. Also continues inspection of the owner's NOTI and Koya dashboards. This is documentation only. No configuration was saved or activated and no Discord effect was invoked. New-rule, mirror and form editors were opened to inspect controls. Competitor behavior below is described from UI evidence, not source-code or delivery verification.

Read alongside [NOTI/Koya evidence](NOTI-KOYA-DASHBOARD-RESEARCH.md) and the [UI handoff](INTENDANT-UI-OVERHAUL-HANDOFF.md). All three services contribute to scope. This document does not replace their separate option inventories.

## Product direction

The intended feature scope is the combined feature set of all three services and useful extensions. Commercial tier caps do not apply to Intendant. Discord capability, data privacy and actual resource limits need explicit behavior. Every discovered module belongs in the coverage ledger even if an API, account permission or reference paywall prevents full inspection. Product completion requires a working workflow and evidence, not an enabled switch, empty page or navigation entry.

## Cloudmod navigation inventory

| Group | Listed modules |
| --- | --- |
| Home | Overview, Health & Setup, Team, Statistics, Commands, Bot Status & Updates, All features |
| Network & Sync | Sub-Servers, Role Rules, Sync settings, Connections |
| Moderation | Anti-Spam, Verification Gate, Mod Guard, No Ping, Word Filter, Bans, Cases, Mod Tools |
| Community | Welcome, Leveling, Giveaways, Birthdays, Starboard, Suggestions, Events, Invite Tracking, Reputation, Counting |
| Roles | Role Picker |
| Support | Tickets, Applications |
| Notifications | Twitch, YouTube, Spotify, Kick |
| Automation | Auto-Responses, Channel Automations, Sticky Messages, Reminders, Stats Channels, Temp Voice, Channel Mirror |
| Profile & Branding | Branding, Server Profile, Network Profile |
| Logs & Insights | Logging |
| Other | Project settings, Partner, Wiki, support, bug reporting |

The shell has a project/network selector and visible main-server context. Most navigation entries show Off when disabled. A grouped sidebar keeps network administration distinct from a single-server tool. The Overview has goal-oriented onboarding, a setup checklist, health, network counts, rule summary, a bounded recent-event window and recent activity. The UI can report excellent health with zero active role syncs; Intendant must distinguish configured, operational and demonstrated execution.

## Inspected Cloudmod workflows

### Network rules and ownership

Role Rules has Rules, Classic links and Test tabs. A rule list displays name, condition count, action count, target server, priority and Edit. New rule exposes name, one or more AND conditions and actions. The visible predicate menu includes at least one/all roles, missing at least one/no roles, and exact/at-least/at-most/more-than/fewer-than role counts. Each condition selects its source server and roles. Actions initially add roles on a selected target server, support multiple actions, and have enablement and priority. The UI explicitly says larger priority wins conflicting decisions. The other action types and Test tab internals remain unverified.

Connections is a separate relationship between separately managed servers. An invitation is created by one party and accepted by the other. Both need authority on their own server; the recipient releases an explicit role subset. Either party can terminate it. The UI says the connection does not share subscriptions or project slots. No invitation or permission expansion was performed.

Sync settings exposes dry run, main-origin ban/unban propagation, nickname synchronization with optional main-to-sub only mode and per-sub opt-out, and membership-anchor cleanup. The page explains that a sub-server-only ban stays local, owners cannot have nicknames changed by bots, and leaving one branch can revoke multiple dependent roles if the anchor is enabled. These statements need independent runtime validation before implementation.

Intendant improvements should include an affected-member/role/server preview, a conflict explanation, provenance for each entitlement, cycle and oscillation detection, scoped grants, audited recipient consent and per-rule pause. Terminating a connection needs a preview of retained versus revoked entitlements and must preserve independent manual assignments. Network ban propagation needs its own approval and recovery flow, separate from harmless profile sync.

### Anti-spam, review and verification

Anti-Spam has Scam Guard, Honeypot, Account Age and Raid Alerts tabs. Scam Guard exposes sensitivity, mass-mention threshold, cross-channel duplicate flood channels/time window/action, character-wall length/share thresholds, scam domains, main action, timeout duration and optional notice DM. The page claims admins/whitelisted members are exempt and different images do not trigger duplicate-image flood detection. Image detection internals are not verified.

Account Age provides minimum days, action with a review-role mode, review role/channel, auto-setup, optional sub-server coverage, DM and custom message. Its workflow withholds Auto Roles, role rules/sync and welcome while a member is pending review. Approval catches up roles/sync and intentionally skips the original welcome. The displayed review action has Approve/Kick/Ban/Note controls in Discord. A review role alone changes no channel permissions. No auto-setup or member action was invoked.

Verification Gate provides channel, verified/unverified roles, withholding Auto Roles until verification, editable message/title/button/color, templates, an optional introduction quest channel/role, an unverified deadline and a setup checker. It states that saving an enabled configured gate posts a message. Intendant should use explicit publish confirmation for that effect and show channel access analysis before activation. Review gates, Discord membership screening and a verification button must have a clear shared state model so one workflow cannot bypass another.

Mod Guard counts per-moderator bans, kicks, timeouts, warns and channel/role deletions over 1–1440 minutes. It has global and per-role limits, a documented most-generous matching role rule, exempt roles and configurable alert/removal outcomes. UI warns that it reacts after a threshold is exceeded and needs audit-log and hierarchy access. Intendant should start in alert-only mode, record evidence, preview removable roles and expose controlled restoration rather than guessing a culprit from nearby events.

No Ping protects role holders and role mentions, has bypass roles, warning threshold/expiry, timeout/kick/ban selection and optional deletion. Emergency handling claims to remove the strike, undo timeout/unban, and explicitly acknowledges a kick cannot be undone. Intendant needs a reversible incident model and deliberate review around destructive actions. A warning cannot retroactively prevent a notification.

Word Filter has substring/pattern input, optional quarantine role and custom DM, bypass normalization, and optional native Discord AutoMod execution. UI describes unsupported patterns remaining in the bot filter and managed native-rule edits being overwritten. Intendant should preview normalized matches and false positives, bound regex execution, show engine compatibility per rule and expose native-rule drift ownership.

### Mirrors, channels and scheduling

Channel Mirror has named rules with one source and multiple targets. New mirror includes internal note, source server/channel, target servers/channels, attachments, embeds, internal-log semantics, both directions and active pause. Attachments are described as CDN URLs. Internal mirrors retain edits/deletes as log entries rather than modifying the archived copy. Bidirectional mirrors return target posts to source, not all sibling targets. No mirror was saved.

Intendant must define loop prevention, origin correlation, duplicate webhook suppression, edit/delete mapping, visibility and retention explicitly. Copying a private source into a broader channel needs an access review. Avoid promising perpetual attachment URLs. Pause must retain settings and provide an intentional backlog policy.

Channel Automations exposes per-channel auto-reactions and optional per-post threads. Sticky Messages describes replacing the previous bottom message after new activity. Auto-Responses supports keyword matching, random responses and all/subset network scope; custom commands are separate. Reminders expose DM availability, per-member limit and upcoming work. The page states disabling deletes queued reminders. Intendant should offer pause with preserved work and a separate reviewed cancel operation. Never turn an undeliverable private reminder into a public message automatically.

Stats Channels uses voice counters, approximately ten-minute updates, target category, new counter and one-time milestone announcements surviving restart. Intendant should add sample rendered names, freshness, unchanged-name suppression, ownership/drift checks and per-counter pause. Public channel counters and private collection remain separate.

Temp Voice has multiple join-to-create lobbies, owner control panel, owner-leave policy, category, name variables, user limit, locked/hidden defaults. Controls include rename, limit, lock, hide, kick, permit, claim and transfer. The page describes cleaning empty channels in a dedicated category. Intendant should delete only channels with recorded ownership, never arbitrary pre-existing empty channels.

### Support and engagement

Tickets provides private channels, claim/close/transcripts and metrics for open/closed, first response, resolution and rating. Templates cover user report, bug, feature request, ban appeal, partnership and staff application. Creation includes posting destination. The page shows transcript expiry after 90 days and member/role blocklist with reason. Template questions, lifecycle dialogs and actual transcript permissions need further inspection.

Applications describes up to 25 questions, Discord windows paginated in groups of five, slash-command submission, server/dashboard review and approval-linked role assignment with network propagation. Forms and Submissions are separate views. Intendant must keep submission visibility, reviewer actions, entitlement approval and network effects independently authorized.

Events provides an event-manager role, optional native Discord event, built-in/custom line-ups, role-specific signup buttons, local Discord timestamps, bench promotion and departed-member removal. Intendant should support capacity/waitlists, reminders, timezone preview, attendance and safe role integration with an audit trail.

Suggestions exposes channel, automatic voting reactions, custom up/down emoji, persistent submit button, dedicated reviewer roles, self-decision restriction, discussion thread, pre-publication moderation and vote thresholds for automatic decisions. Intendant should track status history, abuse-resistant votes, merge duplicates and publish a visible decision reason.

Invite Tracking exposes fake-account age cutoff, original-inviter attribution, leave/return accounting, stats/who/leaderboard/bonus commands. The page's universal matching claim requires caution: Intendant must show unknown or ambiguous attribution when Discord evidence cannot identify one invite, plus retention and deletion controls.

Reputation exposes eligible recipient role, giver/recipient cooldown, conditional public leaderboard, network aggregation and destructive reset. Counting supports multiple channels, reset-on-mistake, consecutive-user policy, reaction feedback, end-of-streak/milestone messages, custom tokens and role rewards. Intendant should add audit/recovery for accidental resets and keep rewards behind the shared safe-role policy.

Leveling exposes image rank cards with text fallback, font/background/upload, XP min/max/cooldown, quadratic curve, level announcements, voice XP, temporary multipliers, role multipliers, reward roles, highest-reward-only, excluded channels/roles, leaderboard and reset. Birthdays exposes timezone/hour, leap-day behavior, temporary role, message, embed/color/image, advance notice and registration count. Starboard exposes target/threshold/emoji. Giveaways list and creation entry were inspected, but draw/entry settings were not.

### Team, health and logging

Team starts a seven-stage wizard covering welcome, team role, ranks, rights, channels, extras and review. It says nothing activates until the last step. Later stages were not entered. Intendant should provide per-feature staff rights without silently handing out Discord Administrator.

Health Check exposes scored sections for bot permissions, role hierarchy/security, channel access, sync setup and security configuration. It explicitly says the main check covers enabled-plugin server permissions while channel-specific blocks and sub-server coverage are limited. It recommends a command on each server for deeper verification. Intendant's dashboard should expose coverage and freshness directly and link each problem to a fix without allowing a score to imply live receiver success.

Logging routes categories to individual channels with project-default inheritance. Categories span role sync/autorole/buttons/mass roles/panel admin/drift, moderation, Scam Guard/honeypot/account age/raids/Mod Guard, tickets, join/leave/kick/nick/name/avatar/roles, message edits/deletes/bulk delete, channel/role/server/emoji/sticker/invite changes, voice join/leave/move/mute/deafen and configured bot actions. It distinguishes content logging into Discord from dashboard database storage. A role-change log cooldown targets presence flapping while keeping the dashboard audit complete. Intendant should make content logging opt-in, define cache visibility and gaps, redact sensitive values and separate notification throttling from durable incident accounting.

## Additional NOTI evidence

Stream Roles hands out every matching rule, provides logs and cleanup for missed offline events/restart, and states currently live members retain roles. Creation was gated by the observed plan. Clip Forwarding has Twitch/Kick selection, creator username and destination with per-provider lists and add-on capacity. Actual clip ingestion was not tested.

Influencer Panel has General, Platforms, Panel, Live now board, Webhook and Members tabs. General includes eligible contributor roles, creator-manager approval roles, log/review channel, creator capacity per member, live and verified roles, member mentions, approval requirement and member-authored opening text. Platforms has independent event destinations and role pings for live/video/posts. A platform needs a channel before enablement.

The member panel has configurable message and a distinct Post panel action requiring saved destination. Live now board describes one updated message listing live creators, platform filter and refresh, with a sample preview. Webhook identity supports member/creator/platform variables, member avatar and a creator override taking priority. Members has Pending/Active/Paused/Denied. Intendant should provide explicit identity ownership verification, revision approval, creator entitlement cleanup and safe mention controls without commercial caps.

## Additional Koya evidence

Templates and Actions each have a searchable library and create entry; Actions describes reuse by buttons/select menus. Persistent Roles describes save-on-leave and restore-on-return. Temporary Roles describes expiry/restoration after duration. Tag Role has one role picker linked to representing the server tag. Factions is a searchable create/list page. Temporary Voice has a lobby creation entry. These pages' nested editors remain incomplete inspections.

Stats offers 7/14/30/60/90/custom ranges, settings, server/member/message/voice pages, activity-by-day, messages/voice heatmap, top members and top channels with detailed links. Empty charts are not evidence of collection behavior. Koya AutoMod presents proprietary filters, Discord-native rules and escalations; a feature notice advertises known-scam-image detection. Classification accuracy is unverified.

Koya Forms creation has Form and Ban appeal modes, name/Markdown description, reordered questions, access, availability, posting and permissions. Access includes members-only, allow-role gating, one submission and cooldown. Posting includes destination, reviewer pings, reactions, thread and anonymity. Permission scopes separate read-only submission viewers from managers who can delete/export. The empty editor was inspected without submission or save; availability scheduling internals and question-type menu remain pending.

## Coverage completion register

Full coverage means every listed module is represented and every relevant nested editor is inspected or recorded as blocked. The current navigation union is captured across this document and the NOTI/Koya catalog. Several nested editors, mobile flows and provider-specific pages remain pending. Do not label this research complete or claim proven parity from this inventory.

Next depth work must cover Cloudmod Sub-Servers loaded state, Statistics, Commands, status/plugin catalog, bans/cases/tools, team stages, settings/branding/profiles, giveaway creation, notification provider editors and role picker; NOTI all provider editors and General/creator overrides, live-role rule creation, custom bot, birthday/boost/giveaway/starboard/sticky, drops/badges/bounties/Roblox/link fixing/clippers/status roles/emoji tools; Koya detailed actions/templates/components, role creation, levels, moderation rules/cases/logs, tickets, calendar, games, social and each provider.

For each item record route, prerequisites, complete field options, defaults, validation, side effects, save/discard, restore, search/pagination/bulk behavior, preview/test, accessibility/mobile findings, resource/API constraints and a concrete Intendant improvement. Research may open editors but must not save, post, provision, grant new access or change production settings.
