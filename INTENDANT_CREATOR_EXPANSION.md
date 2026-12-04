# Intendant creator program: expansion research and roadmap

Research date: December 4, 2026. Planning proposal for Intendant, the bot, site and repository. No product features or integrations have been implemented or live-tested here. This extends the existing creator spotlight concept; member welcome cards and general engagement belong to the separate member-experience workstream. External product and platform references establish possibilities, not implementation guarantees.

## Direction

Give each server a creator program where people can introduce themselves, share work and participate in community events. A server can start with a staff-curated showcase and add creator submissions, a directory, rotations and live discovery as its needs grow. A creator's approved profile is the reusable source for spotlights, content posts, collaborations and alerts; each server retains its own approval, style, visibility and policies.

A profile with manually entered links is useful on its own. Staff approval, a connected account and verified ownership are distinct states; none implies the others. No creator must connect an account merely to be listed.

## Experiences: three examples

These are proposed interfaces and sample copy, not screenshots or current behavior.

### 1. A creator builds a profile

**Creator sees:** In Intendant, “Your creator profile — Draft” with display name, short bio, portrait, banner, ordered social links, disclosure text and a preview. They add `Twitch · twitch.tv/example` and `Art portfolio · example.com`, select a server-provided theme and press **Submit for review**. A confirmation says “Staff can see this submission. It is not public yet.” Later they see “Changes requested” with a reviewer message and can resubmit. After approval they see “Approved; not yet published” until staff publish it. **Edit profile** creates a new draft, preserving the approved version.

**Staff sees:** A private queue item showing the submitter, proposed profile, link domains, declared sponsorship, revision diff, destination eligibility and prior review. Staff can **Approve**, **Request changes** or **Reject**; approval alone does not publish. A separate authorized action publishes a selected revision to a chosen channel. Staff can suspend a profile, revoke creator editing or resolve ownership disputes.

**Member sees:** An approved, published Discord profile: “FEATURED CREATOR · Example,” a short bio, optional sponsorship disclosure and labeled **Twitch** and **Portfolio** link buttons. No badge implies that Intendant verified ownership unless supported by a recorded proof. A member can open the links without logging in to Intendant.

### 2. A creator submits a new video

**Creator sees:** “Submit content” with the approved profile, title, direct URL, short description, optional content warning and sponsorship disclosure. They choose from destinations staff has allowed and submit. Status is “Awaiting review”; a scheduled or rejected item displays its actual status and an optional staff explanation.

**Staff sees:** A review card with creator identity, content URL and domain, text, disclosures, intended channel and requested date; approve, request changes, reject, or approve and schedule. The reviewer previews exactly which approved profile revision and theme will be used, and any mentions are off unless explicitly authorized. Staff may publish immediately only if they also have publication authority.

**Member sees:** A Discord post with the approved creator name, video title, short description, a plain-language “Sponsored” disclosure when supplied or required by server policy, and a **Watch** link. The member can inspect the destination before leaving Discord. Editing the creator's draft later does not rewrite this historical post.

### 3. A community event and live board

**Creator sees:** A collaboration proposal with title, start time and timezone, participants and their consent states, description and event link. The creator submits it for review and can cancel a pending proposal. Separately, a “Live visibility” toggle shows whether an eligible source is monitored, the last check and any connection issue.

**Staff sees:** A collaboration review showing which named creators have accepted, time, destination, disclosures and conflicts; an approved event can be scheduled or canceled. The Live Now configuration lists eligible creator profiles, source and freshness, and any paused or failed integration. Staff choose whether the board is posted in a channel and whether updates or notifications are enabled.

**Member sees:** A concise board such as “LIVE NOW · Example — Streaming art · Checked 2 minutes ago · Watch,” or “Live status temporarily unavailable” if data is stale. An event post states the time in a clear Discord-supported timestamp, participating creators and **Event details**. Canceled or changed events are visibly updated when Intendant can edit the owned post.

## Feature map and permissions

| Feature | Who does what | Customization and safeguards | Required signals / dependency |
| --- | --- | --- | --- |
| Editable showcase | Staff create or invite a creator to claim a guild profile; the assigned creator proposes revisions; staff approve. | Bio, portrait, banner, ordered links, accessibility text, optional disclosures and theme; protected audit and ownership transfer. | Discord identity for delegated editing; guild membership/authorization; no external account needed. |
| Trust and disclosure | Staff record review and evidence; creator supplies sponsorship/affiliate disclosures and may request correction. | Explicit labels such as “Staff reviewed” and “Ownership verified on [platform/date]” only for supported proof; no generic verification checkmark. | Review record, verifier, scope, time and revocation state. A link or Discord association proves neither social ownership nor endorsement. |
| Content submissions | Creator submits a URL, title and disclosure; staff approve/reject/request changes and separately publish or schedule. | Per-server channels, categories, limits and moderation rules; report broken links, restrict mentions and private reviewer notes. | Approved profile revision, authorized submitter, URL, review decision, target and delivery record. |
| Nominations and rotation | Members nominate with a reason; staff review eligibility and creator consent. Staff configure a featured queue or schedule. | Manual ordering or transparent fair rotation, opt-out, cooldown, timezone, pause and missed-run policy; never auto-publish an unapproved nomination. | Nomination, eligible approved profile, consent, staff decision, schedule and audit trail. No popularity ranking by default. |
| Collaborations and events | Creators propose a shared promotion; each named participant opts in; staff approve destination and timing. | Templates, time zone, participation, cancellation, disclosure and accessible description; do not expose private contact information. | Participant consent, current approved profile revisions, event time and channel access; optional external event link. |
| Live Now and alerts | Staff opt profiles and platforms into monitoring; creators may opt out under server policy. Members view links and status. | Board layout, allowed sources, freshness indicator, alert channel and explicit ping rules. Preserve per-platform live status; do not assume a failed check means offline. | Provider-supported event or polling signal, timestamps, last success, source identifier, deduplication and permission/health state. |
| Server-local themes | Staff set presets; creators choose among allowed presets or propose overrides. | Accent, imagery, layout and ordering constrained by accessibility, asset rights and Discord limits. Theme changes are revisioned. | Tenant-scoped theme revisions and previews. Server A's styling and approvals do not grant access to Server B. |
| Shared profile reuse | Staff bind approved profiles to spotlight, directory, content, event and alert templates. | Resolve public fields only; pin approved versions by default, preview affected destinations, and require explicit update of existing posts. | Guild-scoped profile and template revision, use-case binding, approved data and delivery ledger. |
| Account connections | Creator explicitly chooses a provider and sees requested permissions and purpose, then may disconnect. Staff can monitor connection health without seeing secrets. | Least privilege, token encryption and rotation, withdrawal, retention/deletion, reauthorization and audit. Public monitoring may require application credentials even when the creator does not authorize a connection. | Provider-specific OAuth or other documented flow, verified identity mapping where supported, provider rules and current permission scope. |

## Verification, safety and data boundaries

- **Separate states:** `link entered` means a user supplied it; `staff reviewed` is a server decision; `account connected` means Intendant received provider authorization for stated permissions; `ownership verified` is a scoped assertion only when an appropriate provider identity flow establishes control. Show platform, method and date where appropriate. Expired or revoked evidence loses its verified status; an account connection never silently authorizes publication or impersonation.
- **Consent and disclosure:** A nomination is not consent. Obtain creator approval before publishing a nominated profile or listing them as a collaboration participant, unless the server has a documented lawful alternative. Offer withdrawal, correction and an accessible removal request. Require submitters to label paid partnerships and affiliate links when applicable; staff can request edits, without claiming Intendant gives legal advice or automatically detects every sponsorship.
- **Permissions:** A member can nominate or see public content only where enabled. An assigned creator can edit their own drafts and submit content, not approve or publish by default. Review, publishing, scheduling, integration management and ownership reassignment are separate server-scoped permissions; recheck at execution. Restrict review material and audit history to authorized staff and prevent cross-guild references.
- **Links and assets:** Accept HTTPS, reject embedded credentials, show destination domains, and have a reviewer open links to check the intended page; reachability is not identity verification. Apply SSRF-safe validation to any server-side fetch, restrict redirects, sizes and media decoding, and respect creator image rights. Do not embed private or unapproved material in public previews.
- **Abuse and lifecycle:** Rate-limit nominations and submissions, detect duplicates, support report, block, suspend and appeal workflows, and minimize retained personal data. Explain collection, access and retention; remove or anonymize according to policy and applicable obligations. On suspension, archive or uninstall, stop new automation, surface affected bindings and offer authorized removal/update of owned posts; external copies and inaccessible/deleted messages cannot be guaranteed removed.
- **Publishing reliability:** A review decision uses an expected revision to prevent concurrent overwrites. Record event and delivery IDs, requested revision, outcome and audit actor. Revalidate destination, profile approval and permissions at execution. Treat a timeout after Discord accepts a request as uncertain; reconcile instead of blind retries. Send and edit with explicit mention policy, defaulting to none.

## Public platform evidence and integration research

Discord supports message components including link buttons, sections, thumbnails, media galleries and containers. Components V2 has format and limits distinct from classic embeds; assess actual desktop/mobile output, and don't promise arbitrary layout or in-place conversion back. [Discord component reference](https://docs.discord.com/developers/components/reference).

[Twitch EventSub](https://dev.twitch.tv/docs/eventsub/reference/stream) documents online and offline events for a specified broadcaster. These event types say no broadcaster authorization is required, but transport and application credentials still follow the relevant EventSub requirements; monitoring a public broadcaster is not evidence the creator connected or owns that account. Webhooks need signature verification and replay handling; subscriptions and live state require health checks and reconciliation. [Twitch webhook handling](https://dev.twitch.tv/docs/eventsub/handling-webhook-events/).

[YouTube's authorization guidance](https://developers.google.com/youtube/data/live/authentication) distinguishes public-data API key access from OAuth required for private user data or changes. Do not generalize this to every YouTube endpoint: research each planned endpoint's quota, terms, permitted refresh and required scopes before choosing an integration. Other providers require independent feasibility and policy review; no universal scraping or access promise.

[Noti's product changelog](https://noti.bot/changelogs/4-new-features-and-more) describes a creator social-entry panel and Live Now board, useful product inspiration. It does not establish Intendant's review, consent or authorization model. [Discord's Cloudflare sample](https://github.com/discord/cloudflare-sample-app) is an official reference for interaction handling, not a creator platform or a production security guarantee. Review its current license, dependencies and Worker compatibility before adopting code.

## Phases and acceptance

1. **Foundation and staff showcase:** Guild-scoped profiles, manual links, a few theme presets, draft/approved revisions, explicit publish/update/remove and audit. No account connections or live detection. Acceptance: two guilds remain isolated; draft changes never alter live messages; every button opens its intended destination; missing channel or permissions is visible; desktop and mobile Discord renders are reviewed, with labels, readable text, keyboard access and image alternatives where supported.
2. **Creator submissions and moderation:** Invite/claim with scoped ownership, profile edit requests, private review queue, content submission, consent and disclosure fields. Acceptance: applicant cannot approve their own submission unless independently authorized; simultaneous reviews cannot overwrite each other; withdrawal, rejected edits, revocation and appeals work; private review notes never appear publicly.
3. **Discovery and participation:** Directory, nominations, opt-in rotation and collaboration/event promotion. Acceptance: only eligible approved and consenting creators are surfaced; time zones and DST, cancellation, missed schedules, duplicate jobs and deleted posts have documented results; members can navigate with keyboard and mobile clients.
4. **One integration and live board:** Choose one provider after a policy and cost review; establish supported event transport, verified signatures, health, freshness and reconciliation before alerts. Acceptance: test duplicate and out-of-order signals, stale/unknown status, provider outage, revoked credentials, multiple platforms, missed events and reauthorization. No false verified label and no claim of complete real-time delivery.
5. **Expansion:** More providers and flexible shared-profile bindings only after actual usage and operational measurements justify them. Keep explicit revision and update policies; test removal and audit across every consumer.

## Decisions for the owner

Choose the initial pilot server and reviewer roles; whether member nominations and public web directory are enabled; whether all creator edits need approval; who can publish and schedule; proof and dispute standards for ownership; disclosure rules, retention and opt-out policy; rotation fairness; first provider and acceptable freshness/cost; and whether future alerts use pinned or explicitly opted-in latest approved revisions. None blocks a small manual staff-curated showcase.
