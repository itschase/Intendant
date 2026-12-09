---
name: intendant-product-opportunity-tree
description: Turn a broad Intendant objective into evidence-backed product opportunities, compare implementation options, and choose a small verification experiment before committing to a major feature.
license: MIT
---

# Product opportunity tree

Use for an ambiguous request, competing feature proposals, recurring operator friction, or a product area with several plausible solutions. Do not use for straightforward bugs, urgent production recovery, or a small clearly specified change.

## Inputs

- One intended outcome stated as an observable operator or member result.
- Current feature inventory, relevant product constraints, and bounded existing evidence such as support notes, screenshots, fixture runs, or consented user research.
- A decision deadline or evidence budget, when known.

## Procedure

1. Write the outcome and one success measure. Prefer task success, number of setup steps, correctness, or time-to-recovery over activity metrics. Separate current baseline evidence from a proposed target.
2. Group observed frictions into user problems, not preselected features. Record the source, affected actor, and confidence for each. Treat gaps in evidence as assumptions rather than filling them in.
3. Compare two or three distinct solutions for the highest-leverage problem, including one smaller reversible option. Note permissions, Cloudflare cost, reuse, delivery semantics, and operational downside before ranking.
4. Choose the cheapest honest test of the riskiest assumption: a fixed fixture journey, an opted-in usability session, a local benchmark, or a no-send rehearsal. Write what result would change the decision. No production mutation, outreach, tracking, or scheduling is implied by this skill.
5. Return a compact outcome → evidence → opportunity → alternatives → test → decision tree. If there is enough evidence and implementation is authorized, update the project backlog or proceed directly instead of writing a second plan.

## Verification

Confirm every recommendation traces to a known problem or labeled assumption, and that the proposed test distinguishes meaningful alternatives. State the most useful next decision and the strongest remaining uncertainty. This workflow does not replace authorization checks or release verification.
