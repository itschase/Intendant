# Creator spotlight: use case and design proposal

Status: proposed use case for the shared message system; the bot and dashboard are not yet implemented. This extends `EMBED_SYSTEM_RESEARCH_AND_PLAN.md`.

## Experience

A server administrator creates a reusable profile for a streamer, artist, musician or other creator and publishes a polished spotlight in a chosen Discord channel. The spotlight gives members a clear introduction and direct access to the creator's own destinations. Support one featured creator or several independent profiles per server, without assuming the creator is the server owner.

A possible Discord layout:

```text
FEATURED CREATOR                         [portrait]
Creator name · Short tagline
A short introduction in the creator's own voice.

[banner or featured artwork]

Find me elsewhere
[Twitch ↗] [YouTube ↗] [Instagram ↗] [Website ↗]
```

The representation is illustrative, not a pixel-perfect Discord mockup. Provide three starting presets: **Editorial** (portrait, introduction, social links), **Creator showcase** (large banner or artwork, concise introduction, links), and **Minimal links** (compact profile and buttons). Each uses the same underlying profile and supports an accent color, optional images, reorderable sections, button labels and emoji, and optional short supporting text. Admins can duplicate a preset and adjust it without editing JSON. Preview both desktop and mobile and check actual Discord output in a test channel.

## Dashboard workflow

1. Choose a preset and enter display name, optional pronouns/tagline, biography, portrait, banner and optional Discord member association. No field other than a display name and one useful destination should be required for an initial spotlight.
2. Add, label, reorder, hide and remove social links. Offer familiar platform presets and a custom HTTPS link; show the destination before publishing. Support multiple links for one platform without forcing an account connection.
3. Adjust accent, image visibility, text and section order. Offer readable defaults, meaningful image descriptions where the chosen Discord component supports them, and keyboard-accessible reordering. Preview long names, missing images and links on narrow screens.
4. Select a destination, preview, test-send without mentions, then publish. Show draft versus published status and the target channel. Save independently of publication.
5. Explicitly update an existing bot-owned post or publish another post. Show the affected channel and posts before updating; handle deleted messages, revoked permissions and missing media with actionable errors. Keep prior published revisions available for rollback.

A link should work directly as a Discord link button; do not require members to open a dashboard or authenticate to reach it. Present a useful text link fallback when the selected format or limits prevent buttons. Avoid an oversized wall of buttons: organize or abbreviate links and validate the final layout against Discord's limits. Link buttons should remain usable if the bot is offline.

## Message system integration

Define `creator.spotlight` as a use case in the existing registry, with guild-scoped creator profiles and pinned immutable message revisions. Profile data and presentation are separate: name, biography, media and ordered links form the profile; presets and template revisions control presentation. Define an explicit publish/update action so editing a profile does not silently change previously posted messages. Use the existing authorization, delivery ledger, asset handling, audit and mention-suppression policies. Allow multiple posted instances per profile and record their channel, message ID, format and revision.

Prototype both a classic embed with link buttons and a separate Components V2 version. V2 provides containers, sections, thumbnails, media galleries, separators and text displays, which are promising for a richer profile. It replaces traditional message content and embeds and cannot have its flag removed after sending; do not promise conversion back in place. An action row permits up to five buttons, and the full V2 message has a component limit. Validate the chosen payload against current Discord rules and test it in real clients. [Discord component reference](https://docs.discord.com/developers/components/reference) · [Components overview](https://docs.discord.com/developers/components/overview).

## Trust and accessibility

- Validate destination URLs and permit HTTPS only by default; show recognizable domain names, and reject credentials embedded in URLs. Custom links are administrator-provided and are not implicitly verified or endorsements.
- Require an authorized guild manager for editing and publishing. A creator association does not automatically grant dashboard access; delegated creator editing and approval are future choices.
- Keep profiles private to their guild until published. Use only images and information the server has permission to share; make it easy to remove a spotlight and its associated stored assets under the platform's retention policy.
- Use text labels alongside icons, avoid relying on accent color alone, and provide descriptions for images where supported. Ensure links remain comprehensible without artwork.
- Validate externally hosted media and apply the existing asset/SSRF policy; handle unavailable images gracefully. Do not fetch arbitrary URLs from the server without the existing protections.

## Delivery and acceptance

Include a basic creator spotlight as a candidate early message-system pilot, with V2 richness gated on the V2 proof rather than delaying the classic version. Initial acceptance: create two guild-isolated profiles; publish a classic spotlight; verify each link, accessible labels and desktop/mobile presentation; update one owned post explicitly; recover from a deleted post or missing channel access; verify mentions remain suppressed; and confirm editing a draft does not change live posts. Separately test a V2 preset against Discord's current component limits and actual clients.

Later phases are detailed in the creator program roadmap below; none are prerequisites for the manual spotlight.

## Creator program roadmap

The profile is the shared identity for a guild's creator program. Start with staff-curated spotlights, then add submissions, discovery and live integrations in stages. The guild owns the publication decision; a creator can be represented without a Discord association or an external account connection.

**First release — staff-curated spotlight.** Authorized staff create and edit guild-private profiles, choose an Editorial, Creator showcase or Minimal links preset, preview and test-send a classic embed with link buttons, then publish to a selected channel. Support explicit updates to a bot-owned post, revision history and removal. Reuse the existing message system's draft, authorization, asset, delivery and audit mechanisms; do not require external account integrations, creator onboarding, automatic rotation or V2. A profile can have a name, biography, images and social links without any verified identity claim.

**Next — submissions and ownership.** Offer an optional Discord application panel or dashboard submission, with the applicant's Discord identity, proposed profile and links; show applicants what is submitted and who reviews it. An authorized reviewer sees a private queue, submission diff and audit history, and can approve, reject or request changes with an optional explanation. Concurrent reviews use version checks so one decision cannot silently overwrite another. Approval creates an approved immutable profile revision; it does not automatically publish or change any existing post. A claimed or assigned owner may propose edits only to their own profile; staff review changes before they become approved. Guild admins can revoke ownership, resolve disputes, suspend or archive a profile, and reassign it after verification. A Discord identity association alone is not proof of ownership of any external social account. Define withdrawal, retention, notification and appeals policies before launch; never require automatic roles or public reviewer notes.

**Then — discovery and themes.** Add a searchable, paginated directory of approved profiles and an optional featured rotation with explicit inclusion, ordering, schedule/timezone, pause and missed-run behavior. Directory entries link to profiles or destinations and remain useful on mobile; do not rely on automatic rotation to make a profile discoverable. Expand the shared theme system with reusable branded presets, media, accent and section controls, while keeping profile content separate. Preview changes and show their affected bindings; changing a theme or profile never silently rewrites an existing message. Before a scheduled publish, revalidate guild authority, destination and profile eligibility, and handle missed or uncertain sends using the delivery ledger.

**Later — integrations and live surfaces.** For a platform that permits it, explicitly configure a monitored channel or connect an account with the minimum required permissions. A public username can be sufficient for some monitoring; OAuth is not universal and neither proves ownership unless that platform's flow establishes it. Show per-platform health: configured identity, enabled events, last successful check, last event, reconnect/reauthorization or permission errors, rate limits and paused status. Avoid exposing tokens. A Live Now board and per-creator alerts use source-specific live signals, timestamps and a visible unknown/stale state; never infer offline merely from a failed check. Define freshness thresholds, multi-platform simultaneous streams, deduplication, retries and recovery before enabling live automation. Support explicitly permitted mention targets only. Source availability, polling, latency, permissions and costs are platform-specific and must be verified before promises are made.

## Shared profiles, approvals and updates

Store a guild-scoped profile identity, draft, immutable approved revisions, separate presentation revisions, ownership assignments and audit records. Every consumer binds to a profile and an approved revision or an explicitly selected approved-update policy. Spotlight posts, directory entries and alert templates may reuse approved name, images and social links, while alerts add their own event data and destination settings. Record which revision produced each delivery; user-submitted drafts never appear in public output. New messages can opt into the latest approved revision only when a manager enables that policy. Existing published messages change only through an explicit authorized update with an impact preview; past alerts are historical records by default.

When a profile is suspended, archived, deleted or loses approval, stop new automated use and show affected bindings and posts to authorized staff. Do not promise removal of already delivered Discord content: offer explicit removal/update of bot-owned posts where permissions and message ownership permit, and report failures or externally owned copies. Recheck permissions at execution and isolate every profile, asset, review, integration and binding by guild.

## Link checks and account status

A profile link is a destination entered by a person, not a connected account, verified creator identity or assurance that content is safe. Check HTTPS syntax, disallow URL credentials, show the final domain and let a reviewer inspect each destination before approval/publication. A manual test should open every published button and confirm it reaches the intended creator page; a successful HTTP response alone does not prove identity or content. Automated reachability checks, if later introduced, must be optional and SSRF-safe, constrain redirects and response sizes, handle blocked requests and stale results, and report unknown rather than labeling an unreachable link malicious. Explicitly distinguish **link entered**, **staff reviewed**, **connection active/error**, and **ownership verified** only where the applicable proof has been established.

## Acceptance gates

- **First release:** In two unrelated test guilds, staff create profiles and cannot read or alter one another's data. Staff publish and explicitly update a bot-owned spotlight; draft edits do not alter live posts. Verify every link's visible label, displayed domain and actual destination, including custom links and redirects. Invalid URLs, removed channels, lost permissions and deleted posts produce actionable outcomes; sends and edits suppress mentions by default.
- **Discord desktop and mobile:** Test real Discord clients, not only the dashboard preview, using long and short names, missing images, multiple links and narrow widths. Confirm text and buttons remain readable and usable, images crop acceptably, destinations open correctly, and layout stays within actual platform limits. Check keyboard navigation and screen-reader labels where supported; use meaningful link text and image descriptions, and do not rely on color or emoji alone. Test with the bot offline to confirm link buttons still navigate.
- **Submissions:** Exercise approval, rejection, requested revision, simultaneous reviewers, ownership revocation, unauthorized edits, profile withdrawal and cross-guild access. Only approved revisions reach public surfaces; audit records identify the decision without exposing private review notes.
- **Discovery and automation:** Test directory pagination, disabled/suspended profiles, rotation time zones and missed runs, previewed update scope, Discord delivery failures, duplicate or uncertain sends, revoked access and message deletion.
- **Integration and live:** Test valid and expired credentials, provider outages and rate limits, stale status, overlapping live streams, duplicate events and recovery. A failed check displays unknown/stale rather than a false offline state. Confirm notifications and boards reuse only approved profile revisions under the configured policy.

## Reference points and open decisions

[Noti's changelog](https://noti.bot/changelogs/4-new-features-and-more) describes an Influencer Panel for creator-submitted socials and a Live Now board; use these as workflow inspiration, not evidence that their review or ownership model matches this proposal. [Noti's TikTok guide](https://noti.bot/guides/tiktok-notifications-discord) illustrates separate live and video destinations, optional role settings and customizable notification presentation. [CloudMod's application forms](https://cloudmod.io/application-forms) illustrate an in-Discord form, private review channel and dashboard review; apply the review-queue concept without assuming its role automation is appropriate here.

Owner decisions for later phases: who may submit and review; whether creators may self-edit without review; whether a public directory lives in Discord, on the web, or both; rotation fairness and scheduling; which integrations to support first; alert revision policy; profile/asset retention and removal; and how ownership disputes are resolved. These decisions do not block the staff-curated first release.

