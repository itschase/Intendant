---
name: intendant-worker-security
description: Implement or defensively review Intendant Worker API, Discord OAuth and sessions, guild authorization, signed intake, provider calls and Discord side effects.
---

# Intendant Worker and authorization

Start at `worker/index.ts`, the route, and the helpers it calls. For changes to Worker configuration, bindings or runtime, use installed Workers and Wrangler guidance when available, and verify against the actual `wrangler.jsonc` and lockfile. Keep fixture entry points out of the Worker and production SPA.

Trace the actor, guild/ticket/resource ID, action and side effect from request to query and Discord call. Follow existing OAuth state, cookie session and CSRF checks in `worker/routes/auth.ts` and their callers. Verify live Discord membership and operation-specific permission at the sensitive boundary. Scope D1 reads and writes by guild and check deferred jobs again before mutation. A bot token and channel access do not establish human authority. Preserve existing response codes and callers unless intentionally changing the contract.

For signed intake, verify the original bytes before decoding and prove retry/replay behavior with a synthetic fixture. Distinguish known refusal, retryable throttling, and uncertain mutation. Reconcile uncertain effects through the existing readback path. Keep secrets, auth headers, tokenized URLs and private content out of logs and test artifacts.

For a focused defensive review, list the affected trust boundaries and trace the current checks to the sensitive operation. Demonstrate coverage with existing or narrowly added mock tests for the changed boundary. Good starting points are `tests/worker-runtime.test.ts`, `tests/discord-authority-recovery.test.ts` and the feature-specific route tests. Use synthetic data, mocks and local bindings. Record observed outcomes and distinguish findings from untested hypotheses.
