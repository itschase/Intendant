# NOTI and Koya dashboard research

Research date 2026-12-06. Research-only run. Sources are the owner's signed-in Koya and NOTI test workspace. No messages were sent, configurations saved, roles changed, or code developed. Opening Koya Join and its advanced layout editor surfaced an unsaved-change bar; Reset restored the Classic layout and the disabled Join switch, but the bar persisted. Treat that as a navigation/state observation, not proof of a persisted configuration change.

## Evidence and coverage

Use these distinctions throughout implementation handoffs.

- Inspected means visible controls or a page were read in the authenticated dashboard.
- Listed means a module appeared in navigation. Its internal behavior remains unverified.
- Blocked means a premium dialog prevented deeper exploration.
- Proposed means an original Intendant requirement, with no claim about competitor implementation.

This is a first authenticated inventory, with deeper observation of announcements, notification editing, overrides, schedules, health and role lists. It is not a complete inspection of every form, dialog, provider or mobile layout. API reliability and event delivery cannot be established from rendered controls. Remote Intendant main was `bdc0a11` during this run; the local dirty checkout is older. Reconcile Google's pending changes before using local files as an implementation baseline.

## Koya navigation inventory

All entries below were listed in the authenticated sidebar.

| Group | Entries |
| --- | --- |
| General | Main, Settings, Premium, Custom Profile |
| Messaging | Announcements with Join/Leave/Ban/Boost subnavigation, Message Builder, Templates, Actions, Auto Responders, Auto Threads, Sticky Messages, Ticketing, Giveaways, Forms, Server Calendar |
| Commands | Custom Commands, Commands |
| Engagement | Levels, Leaderboard, Stats, Temporary Voice, Statistics Channels, Starboard, Birthdays, Social, Colors, Mini Games |
| Roles | Auto Roles, Reaction Roles, Temporary Roles, Persistent Roles, Tag Role, Factions |
| Moderation | Auto Nicks, Auto Mod, Honeypot, Moderation, Warnings, Moderation Cases, Logs |
| Feeds | YouTube, Twitch, Kick, Reddit, Bluesky, RSS, Artist Releases |
| Utilities | LoveCalc, Misc, Audit Logs |

The shell has server search/selection and an Open action, grouped navigation, a module search, language/theme menus, notifications and account menu. Intendant should retain its existing server routes and regular navigation. Its owner has explicitly rejected redundant quick switching, shortcut hints and copy-link chrome.

### Announcements and artwork — inspected

The overview presents independent Join, Leave, Ban and Boost switches. Join opens event-specific settings with channel selection, optional DM delivery, message mode, compatible template indication, message editor, Discord-style preview, and image controls. Leave/Ban/Boost internals were not inspected in this pass.

The message editor exposes Classic message/embeds versus Components mode, content and limits, embed enablement, accent swatches/custom color, author, title, description with limits, fields, image, thumbnail, footer and timestamp. Preview is alongside the authored content. Some toolbar buttons had no accessible name in the snapshot.

Artwork is grouped by purpose. Customization contains layout presets Classic/Text/Left/Right, advanced own-layout entry, avatar circle/square, font selector, background image URL, gallery, remove image, background fill toggle, overlay color and opacity slider plus numeric input, short message, and separate title/username/message/avatar-ring colors. Settings contains Automatic, Attachment, and In an embed placement with plain-language effects. Premium markers appear beside several controls. Intendant's equivalent controls must remain usable without commercial gates.

The advanced editor is a dialog titled Join image with close, Undo/Redo, zoom out/in, percentage, Fit, Snapping, Done, an Add Element rail containing Text/Image/Shapes/Emoji/Variables, and a property panel with Element/Layers tabs. Opening this editor changed the local layout selection, so it requires a reliable discard workflow in Intendant. No layer was added and no competitor artwork was copied.

### Role lists — inspected

Auto Roles shows usage count, explanatory text, Create Auto Role entry, and a separate Roleme multi-role selector. Reaction Roles shows usage count, search and creation entry. Creation forms, permission filtering, interaction delivery and persistence were not verified.

## NOTI navigation inventory

All entries below were listed in the authenticated sidebar. Most carry Beta labels.

Custom Bot, Social Notifications, Overrides, Influencer Panel, Auto Twitch Live Role, Birthday, Welcome/Leave, Boost Notifications, Giveaways, Starboard, Sticky Message, Drops Notifications, Badge Notifications, Kick Bounties, Roblox Notifications, Fix Links, Clipper Notifications, Scheduled Messages, Auto Roles, Sticky Roles, Reaction Roles, Clip Forwarding, Stream Roles, Channel Counters, Status Roles, Reposition Emojis and Server Health. The sidebar also links a Kick profile overlay tool, invite, docs and support.

### Social notifications — inspected

The platform landing page uses cards with provider name, event tags and Configure. Visible cards were Kick/live, Twitch/live, Rumble/live, TikTok/live+upload, YouTube/live+video+shorts, X/post+live, Instagram/post, Club/post, Whatnot/live, and Reddit/post. Reddit is explicitly Coming soon/In development. A displayed provider is not evidence of public API availability or delivery support.

Twitch uses Back to platforms, creator count, test and refresh, then Creators/General/Global Editor/Editor tabs. General and Editor were disabled without a selected creator. Creators provides Add creator and a name filter. Global Editor separates Live and Offline layouts, a random-message configuration entry, and structured message sections Webhook, Content, Author, Body, Fields, Images, Footer, Buttons. Preview shows sender identity, opening text, title/link, stream title, category, artwork and link buttons.

Visible placeholders include platform, live URL, streamer name, viewers, category, stream title, stream thumbnail, role ping, start time, random message and member. Save and test were disabled without a selected creator; explanatory text states the requirement. Clicking Offline opened a Server Premium dialog, so offline editing behavior remains blocked/unverified. No creator was created and no test notification was sent.

### Overrides — inspected, editing blocked

The page exposes ignore-unmatched notifications, keywords/phrases, filter types, platforms, post/event types, numeric priority where 1 is highest, creator scope, min/max duration, minimum followers, destination channel override, role ping override and additional action. Empty creator scope means all creators in the platform scope. Empty event scope has documented behavior. Opening the filter type picker led to a premium dialog. Filter options and additional actions remain unverified. The dialog contained a legacy-plan date that is already past; do not treat marketing text as current entitlement evidence.

Intendant should make precedence and inheritance explicit, preview which rule wins for a sample event, and explain unmatched handling before activation. Never infer that duration/followers are reliably available for every provider.

### Welcome/Leave — inspected

Welcome/Leave tabs, refresh, independent welcome enablement, destination, structured message editor and sample preview. The editor sections match the shared social editor. Available variables include guild name/icon/member count and user name/tag/mention/ID/avatar. A disabled-state wrapper explains that welcome must be enabled first. Footer actions include Reset, Save and Send test. There are multiple Save buttons for separate configuration areas, an ambiguity Intendant should resolve with clearly scoped actions.

### Scheduled messages — inspected

The creation form has channel, repeat (initial Once), timezone (America/New York), date/time, message editor, preview, placeholders for guild/channel IDs and names, next/last run and current date/time, and optional custom webhook identity. Webhook switch was disabled. Creation and existing schedules are distinct sections. Recurrence menu internals were not explored.

Intendant should preview the next three runs in selected timezone and UTC, describe DST behavior, distinguish catch-up from skipped downtime, preserve pinned revisions, and expose actual delivery receipts.

### Server Health — inspected

Overview/Error logs/Change log navigation, last checked freshness and Recheck; summary links for logs-channel status, creator capacity, recent problems and permissions. An optional problems channel explains what it sends and the consequence of leaving it off. Permissions by feature enumerates saved channels/roles, grouped into All good and Not set up. This is stronger than a single bot-wide permission badge. Successful checks of configured targets do not imply a working event receiver.

## Next inspection register

### Additional inspected pages

Koya Colors exposes module enablement, a placement anchor role, explicit provisioning readiness, a palette of twelve defaults with per-color enable/edit, bulk enable/disable/delete, custom color/name, and gates by allowed roles and minimum level. The page explicitly distinguishes Discord's Enhanced Role Colors server perk for gradients/holographic colors. No provisioning or deletion was performed. Intendant should preview a provisioning batch, adopt safe existing roles where intended, reconcile partial failures and never delete outside-owned roles. Existing 12 swatches are competitor content and should be replaced with an original palette.

Koya Statistics Channels lists a saved Members counter with editable enablement and a token format using kind/count, plus Add counter. Its description says these are voice channels with automatic member/role/boost counts. Creation options and live rename timing were not inspected. Koya Message Builder shows a searchable list, an All filter and Create Message with a usage count. Editor internals are still pending.

NOTI Reaction Roles creation is organized into Basics, How roles are given, Message, Roles and Options. Basics has name/channel and Buttons/Dropdown/Reactions. Assignment modes are Toggle/One at a time/Up to a number/Add only. Message is an optional embed; the page requires a description if used. Each role row supports drag, explicit move up/down, removal, role selection, display-name override, emoji and button color, with role-specific eligibility disclosure. Panel-level requirements include minimum account age, membership duration, messages, booster-only and logging destination. Custom webhook identity was disabled. Create/Cancel are separate. No panel was created. Intendant should preserve manual assignment ownership and validate stale published bindings, and should avoid imposing a mandatory description on a valid text-only or component message.

NOTI Channel Counters separates per-creator counters by Kick/Twitch/Rumble/TikTok/X/YouTube, with an independent formatting section. Format scope is platform versus Every platform, then Live/Offline/Follower count. Preview renders an example channel name. Empty platform format inherits the shared default; current resolution is explained. Changes apply on the next counter run and a Refresh Channel action can request an update. No counter was provisioned. Intendant should add a diff preview, last successful rename and drift protection, with separate private stats and public counter controls.

Desktop screenshots of the NOTI counter page and Koya Message Builder were visually inspected. Both use a distinct sidebar/content boundary, section headings, aligned search/action rows and spacious form surfaces. NOTI's long flat sidebar truncates several labels and repeats Beta badges; Koya's grouped hierarchy is easier to scan. Empty-list surfaces consume substantial space. Intendant should use concise empty-state text near the primary action and group navigation without duplicating marketing or status decoration.

Finish each listed module before marking its catalog complete. For every page, record URL, visible controls, nested creation/edit dialogs, dependencies, save/discard behavior, preview and test behavior, premium blocks, empty/error states and direct-entry behavior. Record desktop screenshots and at least one narrow viewport per shared workflow family. Avoid writes, new subscriptions, provider OAuth grants, test sends, role changes or moderation effects during research.

Priority depth passes are NOTI creator General and creator-specific settings, each provider's event controls, random messages, webhook sections, role panels, counters, streaming roles and clips; then Koya Components/Message Builder/Templates, reaction role creation, persistent roles/colors, Stats/counters, moderation, forms/tickets and calendar. Premium-blocked details need public documentation or an explicitly authorized account with access. Keep unknowns visible.

Source dashboards: signed-in Koya Announcements and NOTI Notifications. Private dashboard links are omitted.
