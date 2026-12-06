---
name: intendant-event-delivery
description: Design or verify Intendant Discord events, provider alerts, queues, replay, schedules, and production delivery diagnosis.
---

# Intendant event delivery

Keep Gateway events, verified provider callbacks, user interactions, and genuine schedules distinct. Eligible member events wake dispatch directly; a periodic pass recovers overdue work. For new providers, use official contracts for authentication, scopes, sampling, signature checks and subscription management; do not imply feature parity across providers or add subscription scopes unrelated to the module.

Inventory eligibility, guild ownership, rule revision, destination, durable event identity, attempted send and last accepted delivery. Explicitly handle restart, reconnect, duplicate input, rate limiting and uncertain acknowledgement. Never equate a connection badge, queued row, or mock success with a confirmed live post. Keep retry and backfill bounded with an explicit stop condition. Respect operator pause and persist it before changing live rules.

Use production-only rollout conventions and mock transitions for tests: join/screening, remove plus ban in both orders, applicable boost transitions, stale config, and definitive versus ambiguous Discord outcomes. Use worker/lib and route docs as the source of truth for the active architecture; no separate process is required unless evidence warrants it.
