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
