---
name: intendant-architecture-review
description: Pressure-test an Intendant design, clarify domain terms, or write an architecture decision before a cross-boundary change.
---

# Architecture review

Inspect the related code, schemas, fixtures, and [community event contract](../../../docs/community-events.md) before asking about existing behavior. Use one concrete example to distinguish Discord user, bot identity, guild, guild member, role, and operator. Model permissions at request and delivery time separately. Define when an event or request becomes durable, who owns its identifier, and which outcome is visible.

Challenge the proposal with a second guild, revoked permissions, missing configuration, duplicates, a rolling Worker deployment, and a timeout after a possible Discord side effect. Resolve answerable assumptions from code. Ask only about remaining decisions that change the product or risk. Record accepted terms in the glossary only when they recur; record architecture rationale only for a durable tradeoff. Use the existing [branch workflow](../../../docs/branch-workflow.md) for implementation boundaries. A planning request does not authorize implementation or deployment.
