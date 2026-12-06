---
name: intendant-incident-triage
description: Diagnose an Intendant production or fixture failure using sanitized evidence from UI, Worker, D1, Gateway, Discord, or provider boundaries.
---

# Incident triage

Capture the user-visible symptom, observed environment and time band, relevant deployed commit, and one redacted correlation ID when available. Distinguish "not observed", "not configured", "denied", "queued", "failed", and "outcome unknown". In incident notes include only the minimum information needed; do not dump bindings, tokens, cookie state, or private payloads.

Walk backward from the operation to the first failing boundary using the current code and [Gateway readiness guide](../../../docs/community-gateway-readiness.md). Compare revision and role/channel checks before changing code. Use fixtures for repeated validation and one variable at a time for timing issues. A timeout after a Discord call is not proof it failed; examine existing readback before retrying. Use existing logs and tools; no Sentry, Datadog, or hosted tracing service is required. Report observed facts, confidence, remaining gap, and rollback or recovery if relevant.
