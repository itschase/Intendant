---
name: intendant-agent-execution
description: Coordinate a significant Intendant development assignment with scoped parallel work, efficient evidence gathering, durable checkpoints, and structured self-review through handoff.
---

# Intendant agent execution

Use when work spans multiple modules, roles, or sessions. For a small fix, follow the matching surface skill directly. Read [AGENTS.md](../../../AGENTS.md) and use the project skill routing; this skill does not grant permission to call services, deploy, or write outside the requested workspace.

1. **Establish the working set.** Identify the authorized outcome, base/branch, existing changes, affected surfaces, and proof required. Read the closest implementation and tests once, then track decisions and open questions in a compact checkpoint. Reuse current evidence unless code, environment, or scope changed.
2. **Route selectively.** Choose one primary skill for the affected surface; add product completeness for broad workflows, visual quality for rendering changes, or a domain specialist when crossing a real boundary. Select the verification lens separately when needed. A repository path, agent capability, or user request does not imply another runtime supports the same integrations. When no native tool exists, use a verified project-local alternative or report the limitation.
3. **Work in coherent slices.** Deliver one usable vertical path through UI, permission, persistence, and outcome before polishing broad variants. Separate independent lanes when authorized and worthwhile; assign non-overlapping files, explicit acceptance checks, and one integration owner. Keep shared contracts centralized. Avoid starting extra agents for sequential work or touching unrelated features, secrets, and worktrees.
4. **Budget effort without weakening proof.** Batch related reads and use narrow diffs and focused checks while developing; apply the release gates to the integrated result. Prefer existing dependencies, fixtures, components, and APIs. For runtime work, compare requests, queries, scans, storage growth, and CPU against the existing path; ensure preview activity does not masquerade as live traffic. Bound remote retries and stop when another attempt is unlikely to produce new evidence.
5. **Review before handoff.** Independently ask: Which likely user path is missing? Do defaults, permission failures, reloads, retry, and deletion/cleanup behave correctly? Is the UI harder to use, visually inconsistent, or reporting more than it knows? Are quota costs or hidden dependencies new? Correct repeatable findings within scope; label defects or capability limits that remain. Distinguish **changed**, **tested**, **merged**, and **live**.

Leave a reusable checkpoint with the branch/base, work completed, decisions, remaining risks, and exact commands/outcomes needed to resume. Use [review and release](../intendant-review-release/SKILL.md) for final gates and release boundaries. Do not equate code written, CI green, or an accepted API request with a proven user outcome.
