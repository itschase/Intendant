# Intendant: research expansion

Planning snapshot, December 4, 2026. This builds on the [product proposal](./INTENDANT_PROPOSAL.md). These are opportunities to evaluate, not commitments or implemented features. The initial pilot remains the two-server isolation proof followed by one reusable announcement and one practical role or moderation action.

## A simple way to rank opportunities

For each idea, record **owner/member value**, **dependencies**, **risk**, **effort** and **learning** as low, medium or high, with one sentence of evidence. High value or learning can justify an early investigation; high risk, effort or unproven dependencies push live delivery later. This is an ordinal discussion aid, not a formula or a substitute for permission and privacy gates. Re-score after a test or when Chase's priorities change.

## Opportunity shortlist

Ratings are judgment calls from the research, not measured implementation costs. **Value** is expected owner/member value; **dependencies** and **risk** reflect how much must already work and what could go wrong; **effort** is relative; **learning** is the value of a small test. The order favors early evidence and practical use, without adding the opportunities to the initial pilot.

| Priority and phase fit | Opportunity and example | Value | Dependencies | Risk | Effort | Learning |
|---|---|---|---|---|---|
| **1 · Phase 0 gate** | **Pilot evidence:** rehearse two isolated servers, a removed manager, a signed interaction, an uncertain send and a restore before inviting anyone. [Evidence plan](./INTENDANT_PILOT_EVIDENCE_PLAN.md). | High | Medium | High if skipped | Medium | High |
| **2 · Phase 1–2** | **A useful workspace:** show only authorized servers, installation state and a small “needs attention” list. Search and history start within the selected server. [Workspace research](./INTENDANT_WORKSPACES_AND_PACKS_RESEARCH.md). | High | Medium | Medium | Medium | High |
| **3 · Phase 2** | **Permission-change review:** explain whether a known helper can see an event channel, compare a proposed overwrite and hand it to another manager. First version is read-only, with no Apply button. [Change-review research](./INTENDANT_CHANGE_REVIEW_RESEARCH.md). | High | Medium | Medium | Medium | High |
| **4 · After the private pilot** | **One scheduled recipe:** preview a Friday event reminder, see its next runs and an explanation of each outcome, and pause it. Start with a bounded, editable template rather than a general automation language. [Recipe research](./INTENDANT_AUTOMATION_RECIPES_RESEARCH.md). | Medium–high | Medium | Medium | Medium | High |
| **5 · After scheduling works** | **Move one existing reminder:** recreate one Koya or other bot schedule as a disabled draft, test it, pause the old sender, then transfer one occurrence with an explicit rollback plan. [Migration research](./INTENDANT_MIGRATION_RESEARCH.md). | High for migrating owners | Medium | High | Medium | High |
| **6 · Later community module** | **Game-night reservations:** use Discord Scheduled Events for discovery and let Intendant manage a capped roster and waitlist. Native “Interested” does not reserve a seat. [Events research](./INTENDANT_EVENTS_RESEARCH.md). | High for active communities | High | Medium | High | High |
| **7 · Later, after shared modules** | **Starter setup packs:** copy an announcement and ticket-settings draft into one server with explicit mappings. Imports are disabled and perform no Discord writes; publishing and activation remain separate. [Workspace and pack research](./INTENDANT_WORKSPACES_AND_PACKS_RESEARCH.md). | Medium–high | High | Medium–high | High | Medium |

The evidence gate is not a new feature bundle: the [pilot plan](./INTENDANT_PILOT_EVIDENCE_PLAN.md) proposes seven walkthroughs and an isolated D1 restore, with genuine Discord observations separated from simulated failure tests. Chase still chooses the first real write. Measured results, not this scorecard, decide readiness.

## Three directions worth exploring

1. **A trustworthy control room.** Combine independently authorized server views, current health, action history and plain-language permission explanations. A possible differentiator is a reviewable snapshot that says what is known, stale or unavailable. This begins read-only; a reviewer agreeing with a hypothetical change does not authorize a Discord write. Member enumeration and private-channel coverage remain open constraints.
2. **A community publishing toolkit.** Connect the existing Message Studio proposal to a small set of guided recipes, then consider event reminders, onboarding checklists and creator alerts. Show what triggered each run, which revision was used, and whether delivery succeeded, was skipped or is uncertain. Scheduling needs timezone and daylight-saving tests; member-event recipes wait for Gateway proof.
3. **A careful path from existing tools.** Offer a migration checklist and eventually portable setup packs, with explicit destination mappings and disabled drafts. Current research did not establish a general CloudMod or Koya settings-export schema; manual transcription of one approved rule is the realistic first experiment. A pack is not an executable script or a cross-server authorization grant.

## Decisions and unresolved questions

- Which two authorized pilot servers and first real write should be used? The reminder is a recommended **later** recipe, not a change to the existing pilot scope.
- For migration, does the old bot's feature-level pause also stop already queued messages? Test a due job and a rollback before promising a seamless cutover; a gap or duplicate remains possible.
- For permission reviews, what member and channel data can a focused installation actually access? Show checked coverage and **unknown** rather than asserting a complete server-wide impact.
- For setup packs, is an Intendant-authored single-server starter sufficient, or is early sharing between owners necessary? Sharing introduces independent consent, revocation, mappings and update review.
- For events, will members check “My RSVP” after a waitlist promotion, or is an explicitly opted-in notification needed? Test capacity races, cancellation and rescheduling before expanding.
- Which recurring workflow would owners actually use, and what retention and privacy choices should govern its activity history? Other proposed recipes—onboarding, Twitch alerts and moderator review—have their own dependencies and should not be assumed ready.

All six specialist research files were completed for this round and are linked above. Their recommendations are based on documented behavior and proposed tests, not live Intendant implementation. Next handoff: select the two test servers and first write, then turn the [pilot evidence plan](./INTENDANT_PILOT_EVIDENCE_PLAN.md) into an implementation-ready test specification; revisit the shortlist only after that proof.
