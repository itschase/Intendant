---
name: intendant-visual-quality
description: Critique and refine the rendered Intendant interface for hierarchy, dense layouts, visual consistency, preview fidelity, responsiveness, and accessibility; use for substantial UI polish or design review.
---

# Intendant visual quality

Start with [interface conventions](../../../docs/interface-conventions.md) and the closest good reference in the dashboard. Use [design implementation](../intendant-design-implementation/SKILL.md) for translating a supplied design, [browser QA](../intendant-browser-qa/SKILL.md) for selecting the fixture driver, and [banner quality](../intendant-banner-quality/SKILL.md) when validating generated image bytes. This skill is for rendered critique, not brand replacement.

1. **Capture the baseline.** Open the actual route in the fixture browser. Name the primary action and which content belongs above the fold. Start with one common desktop and one narrow viewport; add 1920×1080, 2560×1440, and tablet widths when layout behavior changes there. Reproduce any supplied screenshot width or state first. Compare equivalent fixture, theme, viewport, and scroll positions in before/after captures.
2. **Inspect four dimensions.**
   - **Hierarchy and density:** Make the task and its current state readable first. Remove repeated labels, oversized cards, unnecessary chrome, and ragged gaps; align along shared edges and keep advanced controls behind meaningful labels rather than hiding essential actions.
   - **System fit:** Use existing shadcn primitives, neutral token roles, coordinated typography, a consistent icon vocabulary, and comparable control sizes. Check dark/light if both are supported. Prefer one design adjustment at a time to adding decorative gradients, borders, or motion.
   - **Interaction:** Inspect keyboard/focus order, labels, contrast, touch targets, truncation, purposeful motion and reduced-motion handling, and visible feedback next to the action. Test long real-shaped values, empty/denied/error states, and keyboard reordering when available. Preserve copyable content.
   - **Preview fidelity:** Verify which settings change what is shown, that a saved/test result is distinguished from a sample, and that layout tells the truth about host limits. Distinguish CSS display width from native raster dimensions and dashboard approximation from Discord’s actual rendering.
3. **Correct and recheck.** Write the highest-impact findings with a visual or DOM observation; fix them using existing primitives. Compare screens again on the same fixture. Inspect overflow and clipped controls, visible focus, sticky panels and scroll traps, accessible notifications, and any breakpoint that collapses or moves content. Avoid introducing screenshot-only changes that regress actual interactions.

Report the observed route, state, viewports, and meaningful visual corrections. If a browser or a host client is inaccessible, state the exact limitation; typecheck and screenshots supplied by the user are not fresh rendering proof. Do not expose real guild IDs, names, or credentials in screenshots or test data.
