# Intendant release review: 2026-12-06

## Scope

This local review branch starts from GitHub main at 53a99e0. That revision changed both dependency locks without changing package.json. The candidate restores the locks from 9a24e66, whose manifest is identical. It carries the reviewed local operation-budget harness and intake measurements, Studio lossless export and preview QA, and the bounded, same-server onboarding guide helper. The guide is not wired for live messages.

No candidate commit changes Worker runtime code, dashboard wiring, dependency declarations, Wrangler settings, or D1 migrations relative to 53a99e0. No production actions were taken.

## Deliberately excluded

- Event-driven Welcome/Goodbye and private test-send branches still need separate runtime review. A passing test-send is not proof of real Discord event intake. Do not activate automatic delivery or add a cron as part of this promotion.
- Template Copy, Social Alerts replay follow-up, role-menu preview, moderation, tickets, and stats are not part of this release. Do not cherry-pick unrelated feature branches during promotion.
- The Studio preview fixture checks sizing behavior. It does not establish the cause of blur in the reported banner.

## Promotion checklist

1. Check GitHub main still matches the reviewed base, or rebase and rerun the gates. Open a normal PR to main and require the Verify release candidate workflow on Node 24 to pass.
2. Before merging, record the last known good Cloudflare Worker version and check that preview deployments, production bindings, secrets and announcement enablement remain unchanged. There is no new migration to run.
3. Once authorized to promote, merge only the reviewed PR. Check that Cloudflare built the merge SHA and routes traffic to that version. Run non-mutating health, sign-in and existing Studio preview smoke checks. Do not send a production Discord message during the smoke.
4. If health or preview regress, roll the Worker back to the previously recorded known-good version. No DB rollback is expected because this candidate has no migration.

## Worktree disposition

| Local work | Disposition and next check |
| --- | --- |
| Operation budget, 1123046 | Included. Mock-only measurements; not a reduction claim for production billing. |
| Studio render QA, 13ae070 | Included. Existing render export and preview checks, no UI/renderer change. |
| Onboarding links, d0fa3e7 | Included. Helper only; dashboard integration is separate. |
| Event-driven Welcome, 3dd0b61 | Hold. Built from an older main; reconcile with 53a99e0 intake changes, prove no unnecessary duplicate/disabled-event work, and cover Goodbye and host activation separately. |
| Announcement test send | Hold. Uncommitted service/route and fixture changes. Require executable tests, same-server test destination, no mentions, and uncertain-send handling. |
| Template copy, ca7fcd5 | Revert retained on its local branch; no feature to promote. Rebuild from existing clone code without replacing core files. |
| Social Alerts replay, 6b1aa7e + local edits | Hold. Offline decision work still in progress; verify route parity, source/destination isolation and ambiguity. |
| Role-menu preview, 9823f84 | Hold. Corrective feature branch needs full review of real eligibility and menu-added ownership; no live role mutations. |
| Persistent-role preview, c165402 | Hold. Align the preview with live eligibility for the exact screened membership lifecycle. |
| Moderation timeline, ba2de8b | Hold. Don't show expired or completed actions as active. |
| Ticket triage, ecca965 | Park. Tested offline planner, no live integration; lower current priority. |
| Community Stats freshness | Park. Local uncommitted helper and handoff; no schedules or stats-channel expansion. |
| Antigravity automation core, 2e96b5c | Hold. Offline alternative, not wired; 30-second Goodbye hold conflicts with product goal. Do not stack it with the current intake work. |
| Old Announcements, Embed Studio, Roles Audit and integration lanes | Historical references. Do not re-merge branch tips already ancestral to main. |
| Font expansion, 08f0a9a | Hold as a separate older Studio experiment; reconcile font/parity coverage before release. |
| Original and older artwork/project-skills checkouts | Preserve working files. Earlier comparison found many overlaps with newer main; no bulk commit or copy. |
| Lock-recovery precursor | Same lock repair reproduced on the verified remote base; no need to merge the old recovery worktree. |

## Verification results

Validated candidate code at f906d81; the follow-up commit recording these results changes documentation only. Clean npm ci installed 584 packages on Windows. The npm manifest check and frozen Bun lock check passed. TypeScript passed; ESLint passed with three existing warnings. Full Vitest run passed 460 tests in 88 files. Worker and client production builds passed; Vite reported its large-client-chunk warning. The fresh-install checkout also passed 44 focused tests. Git diff --check passed. GitHub Node 24 CI and production smoke were not run; they remain promotion steps.

Separate hold-branch checks: event-driven Welcome passed 13 local tests and role-menu preview passed 8 dry-run tests. These do not remove the integration, scope, or Goodbye gates above. Test-send ran five tests and failed four.
