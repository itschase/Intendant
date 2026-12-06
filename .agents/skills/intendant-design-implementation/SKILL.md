---
name: intendant-design-implementation
description: Implement an authorized Intendant design or run a visual, accessibility, and interaction review of an existing screen.
---

# Design implementation and review

Read [Intendant interface conventions](../../../docs/interface-conventions.md). Determine whether this is a new screen, a visual fix, or a fidelity pass against a provided design. Use upstream design critique as a lens, not a new theme. Prefer existing shadcn controls, spacing, neutrals, Discord language, and responsive patterns. Keep previews honest and do not let styling hide server state.

If a Figma file or node is supplied and access is authorized, map its tokens and interactive states to existing components before coding. Work from screenshots or existing styles when no Figma access is needed. Avoid external exporters and installing a design integration for a one-off reference. Check visible and semantic labels, contrast, focus, keyboard order, empty/error states, narrow widths and app actions. Report functional findings before aesthetic preferences.
