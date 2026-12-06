---
name: intendant-browser-qa
description: Exercise an Intendant dashboard interaction in fixture browser QA and report exact routes, roles, errors, and observed UI states.
---

# Browser QA

Start from [the fixture boot and access conventions](../../../README.md) and the existing fixture adapter. Prefer the already available browser driver; do not install Playwright or a remote service simply to run a smoke check. Use a loopback fixture server and synthetic guild data. Verify the server responds before opening it. Production browser checks, if authorized, are distinct and read-only by default.

Pick the smallest behavior matrix that proves the fix: entry path plus direct route, correct/denied guild, loading/empty/error, narrow or keyboard access, and persistence across reload if promised. Use accessible names and wait for a meaningful state instead of a fixed timeout. Record route, fixture, viewport, browser observations and gaps; screenshots complement assertions. Never publish screenshots containing real identities, invite links, or private channels.
