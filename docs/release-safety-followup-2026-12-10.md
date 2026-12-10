# Release safety follow-up — 10 December 2026

Production deployment and access cutover remain on hold. No remote migration, deployment, secret change, branch-rule edit, merge, or Discord message was performed.

## Review base and working location

This follow-up starts at recovered commit `2a09a99715ec358f58bf980015d38d0977664514`, which includes the work from draft PR #67 at `411c218`. Both the original Codex checkout and `D:\Platforms\intendant-takeover-candidate` were preserved. The D: candidate is readable but is outside this task's writable sandbox. Changes are in a separate allowed checkout at `C:\Users\Chase\Documents\ChatGPT\ef-watcher\.takeover\Intendant-release-safety`, branch `review/site-release-safety`. Its Git alternates points to the existing Intendant object store; preserve that store until this branch is made self-contained. Dependencies were copied from the existing checkout; that is not a clean locked install.

## Changes

### Provider-aware readback

`shared/site-target-verification.ts` builds a deterministic plan for the actual HTTP contract. HTML is checked at `/` and canonical directory routes such as `/features/`, with the corresponding artifact's exact bytes. Raw `index.html` paths are tested as redirects, not assumed to return HTML. A deliberately unmatched route must return the exact custom 404 bytes with HTTP 404. Authored redirects must return their configured status and a same-origin expected destination. MIME type, `nosniff`, asset cache lifetime and digest are checked. Redirects are never followed silently. Responses are streamed with the expected byte length as a hard limit.

`_headers` and `_redirects` remain validated export inputs; they are not fetched as public resources. Provider-shaped fixtures implement canonical routing and evaluate the exported header rules separately from the verification plan.

Package verification also rejects executable/private build artifacts, including `_worker.js`, `_worker.bundle`, Functions directories, JavaScript, source maps and Wasm, even if an unsigned inventory is recomputed. Artifact paths cannot traverse symbolic links. This prevents the operator runner from silently converting the intended static deployment into a runtime deployment.

The original `_headers` had overlapping global and asset cache instructions. Pages combines matching rules, so assets could inherit both a one-year lifetime and `max-age=0`. Global security headers are now separate from asset/page cache rules.

### Bounded activation

Migration **0041** adds `site_release_verification`. It is additive and has not been applied remotely. Each owner-authorized activation request performs at most 16 planned probes plus two final manifest checks, keeping this feature at no more than 18 fetches per request. Progress and target contract belong to the server. A request token serializes each step; the existing release claim prevents another release from advancing the same parent.

Incomplete work returns HTTP 202 with `pending: true`; it never advances the live pointer. The live adapter continues the explicit verification operation in bounded requests and can resume a paused release. Both manifests are rechecked after all chunks. Only then does the existing atomic D1 promotion run. Failures discard the owned progress and require fresh verification. A crashed request can retain its claim and requires deliberate recovery after checking which job is active; no automatic lease expiry is introduced.

The larger fixture creates 40 extra pages. It verifies more than 50 probes overall through multiple requests, asserts no request exceeds 18 fetches, and asserts that the app's live pointer stays unchanged until completion.

### Staging and promotion boundary

`shared/site-promotion.ts` implements a journaled publication protocol behind explicit target adapters. It stages and fully verifies immutable candidates on both targets before it can invoke either public promotion. A production hold (`approvePromotion: false`) ends at `candidates_verified`. Before each promotion it checks the prior deployment identity. A known partial promotion can be compensated and the previous artifacts reverified. An unidentified remote outcome is reported as `reconciliation_required`; it is never blindly overwritten.

`scripts/pages-publication-adapter.mjs` wires that protocol to the installed Wrangler Pages uploader and documented Pages project/deployment/rollback APIs. `scripts/site-promote.mjs` defaults to stage-and-verify only. It validates the previous deployment and archive at each public target, rechecks the candidate package before uploads, resolves the immutable upload URL against provider metadata, and records current and per-job recovery journals. It has no automatic upload retry. Unknown outcomes retain the publication lock for reconciliation.

The adapter is **not provisioned or verified against real deployments**. The isolated environment still needs a narrowly scoped `CLOUDFLARE_API_TOKEN`, persistent journals/backups, and one enforced exclusive publication lane across all runners/hosts. A local lock file is not a distributed lock. Do not wire the explicit promotion flag to an ordinary page save or treat a prepared rollback as completed rollback. Pages preview deployments are not valid production rollback targets; retain real prior production deployments.

The operator runner accepts `--config <private-publisher-config.json>`. The config names `accountId`, `candidateDirectory`, `journalDirectory` and exactly two `targets`, each with `project`, `publicOrigin`, `previousDeploymentId` and `previousDirectory`. No token belongs in that JSON. Both projects must already have a retained, verified baseline; initial provisioning/bootstrap is a separate staging operation. Do not run `--approve-promotion` while the production hold is active.

The owner dialog now explains staging, explicit promotion and subsequent public verification rather than instructing an unverified upload over a live hostname.

`scripts/site-targets.mjs` is a native-Node, read-only verifier outside the Worker request budget:

```text
node scripts/site-targets.mjs --dir <verified-export> --primary https://<immutable-target-a> --fallback https://<immutable-target-b> --out candidate-readback.json
```

It first verifies the package's integrity inventory, then executes the provider-aware HTTP checks. The receipt is labeled `static-readback-only`; it is not a deployment or promotion receipt and is not accepted as a substitute for backend activation checks.

### Public outage behavior

The SPA no longer substitutes starter pages after a cold public API failure. It displays an unavailable state with an explicit retry. Loading without a page is handled before dereferencing the document. The regression test rejects the initial API request and verifies that retry loads the actual supplied publication.

This corrects a misleading fallback; it does **not** establish availability during a Worker/database outage. The current production host remains the existing Worker host. Exact public host routing and independent static publication still require an approved design and real staging proof.

## Read-only Cloudflare findings

The connected account returned no Pages projects at inspection time. The `intendant` Worker settings reported `usage_model: standard` and compatibility date `2026-10-01`. Binding names were inspected without printing values. `MASTER_ADMINISTRATOR`, `DB`, existing Discord/auth secrets, the retired Gateway binding and existing service bindings were present. No `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `SITE_PRIMARY_ORIGIN`, `SITE_FALLBACK_ORIGIN` or `SITE_ACCESS_ENFORCEMENT` binding appeared in the returned list. This does not prove a D1 gate setting or migration state; neither was mutated or inferred.

The combined account/subscription read required a reconnection. After the accepted reconnect, Pages and Worker settings were read separately. Billing/plan entitlement and the account's actual package limit remain unverified; `standard` alone does not prove the paid limit.

## Evidence and limits

- Ten targeted suites passed together: **55 tests**, including provider-shaped verification, the larger resumable release, production-hold and cold-outage recovery, static export/restore, access/decision safety and the base publish UI suite.
- **12 Node tests** passed for publication-adapter mocks and the existing quota/budget guards. The publisher adapter tests are included in CI and the local release verifier; no existing verification stage was removed.
- Direct Vite production Worker/dashboard build passed. At that checkpoint the Worker JS was 7,083.69 kB / 4,526.63 kB gzip. These figures are not deployment acceptance or the complete provider upload size.
- Dashboard budget passed at 625,978 bytes / 184,215 gzip bytes initial JS. Cloudflare quota guard and npm manifest/lock comparison passed. Dependency manifests, both lockfiles, runtime pin, Wrangler configuration and CI workflows were not changed.
- Local Node is 26.13.1; pinned release CI requires 26.15.0. Local dependency reuse is not clean-install evidence; the PR's pinned gate provides that separate check.
- Draft PR #68 requests the pinned gate. Its first run (`48643228529`) passed installs, typecheck, guards and lint, then reported 1,165 passing tests and one sign-in test failure caused by querying a header before the asynchronous public shell existed. The test now waits for the visible banner before checking sign-in routing; this does not change the expected link or weaken the assertion. Check the PR's latest pinned run for the final result.
- The fixture server started, but the connected browser timed out reaching `127.0.0.1:3013`. No authenticated rendered browser walkthrough is claimed.
- No two isolated HTTPS deployments were created or verified. All new promotion/rollback evidence is mocked. No production-host outage proof exists.

## Release blockers still open

1. Provision and rehearse the isolated static upload/promotion adapters under a durable exclusive lock. Verify the same artifact at two immutable HTTPS candidates, test partial outcomes and compensate only identified deployments. Keep a durable portable backup outside authoring D1. The executable runner is source work, not a deployment receipt.
2. Prove exact public-host routing continues serving the last verified HTML, media and redirects with the app Worker and storage blocked, from a cold browser with JS disabled. A fixture origin, warm cache, availability message or prepared bundle does not satisfy this requirement.
3. Run pinned full GitHub verification on the eventual PR. Rehearse migrations 0039–0041 against both an existing populated schema and an empty isolated database, including historical Discord preservation and interrupted verification recovery.
4. Finish authenticated browser checks for owner/applicant paths, save conflicts, prepare/verify/resume/rollback and responsive keyboard behavior. Verify test CAPTCHA, private review destination, open-session revocation and Discord receipts only in staging.
5. Confirm exact build/deploy configuration, account package limits, backup retention and rollback receipts. Keep access staged/off and require a separate explicit production release and later access-cutover decision. Do not merge to auto-deploying main while these blockers remain.

References: [Pages route matching](https://developers.cloudflare.com/pages/configuration/serving-pages/#route-matching), [immutable preview URLs](https://developers.cloudflare.com/pages/configuration/preview-deployments/#preview-aliases), [Pages rollback restrictions](https://developers.cloudflare.com/pages/configuration/rollbacks/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/).
