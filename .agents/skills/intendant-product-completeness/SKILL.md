---
name: intendant-product-completeness
description: Turn a broad Intendant feature objective into an implementable, verifiable operator workflow; identify logical dependencies, related capabilities, edge cases, and justified exclusions.
---

# Intendant product completeness

Use for a substantial feature, a broad product objective, or an existing workflow that feels incomplete. Skip this for isolated copy, styling, and mechanical defect fixes unless the defect reveals a missing workflow.

## Inputs and decisions

1. Read the current request, [product direction](../../../docs/product-direction.md), and the nearest existing entry point, related tests, and storage or delivery contract. Record what already works, what is missing, and what is only suspected. Use [evidence research](../intendant-evidence-research/SKILL.md) only when a meaningful competitor comparison or unfamiliar pattern will change a decision; confirm it against the current checkout before proposing parity work.
2. Write a short outcome statement: **operator + goal + real outcome + proof**. Trace the journey from discovering the feature to configuring it, checking a draft, applying it, seeing the result, and recovering from a failure. Name the state owner and the boundary between draft, saved settings, external effects, and receipts. Check neighboring entry points and existing builders, selectors, or settings before introducing a parallel system.
3. For each lane below, mark **required**, **already covered**, or **out of scope / not applicable** with a reason. Implement the smallest coherent end-to-end workflow within authorization, not a demo or an indiscriminate checklist.

| Lane | Questions that change the implementation |
| --- | --- |
| Configure | Can an operator choose the right server-scoped resources rather than paste IDs? Can they change, duplicate, restore, or transfer the setup where expected? Does validation point at the field to fix? |
| Operate | Is the effect clear before the action? Are drafts and tests truly separate from live effects? Are order, bulk selection, confirmation, and permissions handled where useful? |
| Recover | What happens when resources change, access is denied, requests fail, or a reload interrupts edits? Are retries safe and their outcomes visible? |
| Integrate | Which inputs, settings, and APIs are shared? What is feature-specific? Could this create contradictory state, redundant network requests, or unnecessary storage? |

Make reversible UX decisions independently using project conventions. Ask only when a consequential ambiguity remains, such as changing live behavior, exposing data, or introducing a paid dependency. Record material exclusions as specific follow-up work, not as shipped functionality.

## Outcome and proof

For each required workflow, state an observable acceptance check (entry point, operator state, action, expected result). Verify applicable normal, denied/unavailable, and recovery paths. Verify persisted behavior across a true reload when claimed and check external results separately from fixtures. A test draft saved locally does not prove Discord delivery.

Example: for announcement channel buttons, cover a searchable server-scoped channel selector and a custom URL, usable labels and ordering, unavailable/private targets, valid Discord component placement, and an unsaved test going to a distinct authorized test channel. Do not turn on delivery or change a live channel to prove a builder improvement.
