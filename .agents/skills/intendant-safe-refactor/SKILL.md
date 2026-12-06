---
name: intendant-safe-refactor
description: Map an Intendant boundary-spanning refactor, split it into reversible changes, and verify behavior stays the same.
---

# Safe refactors

Read the call sites, fixtures, and relevant recent history before proposing new structure. Use Git history to spot areas that change together, but not as proof of complexity or owner identity. Write an invariant for each boundary affected. Typical examples: same-guild authorization, no duplicate Discord effect, same stored artwork and WebP output, and old/new Worker migration overlap.

Keep mechanical movement separate from behavior changes. Prefer an incremental adapter or compatibility read over a flag day. Add a regression fixture for the target contract, run it on the baseline when useful, and keep scope small enough to revert. Do not introduce a framework, orchestrator, or global linter to move code. Document each transition and stop after the agreed cutover.
