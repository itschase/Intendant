---
name: intendant-accessibility-audit
description: Audit and improve a rendered Intendant dashboard workflow for keyboard, focus, semantics, contrast, zoom, and responsive barriers using evidence and WCAG 2.2 references.
license: MIT
---

# Accessibility audit

Use for a new or changed dashboard task, dialogs and pickers, drag interactions, form recovery, or an accessibility complaint. Do not treat this workflow or an automated result as a conformance declaration.

## Inputs

Identify a fixture URL, actor role, interaction to complete, target browser, and reproducible dataset. Use fixture accounts and sanitized content. Use an existing browser or installed local tooling only; this skill does not grant access to protected data or authorize tool installation.

## Procedure

1. Exercise the exact workflow by keyboard. Trace starting focus, Tab and Shift+Tab order, selection, activation, Escape, dismissal, and focus restoration. Verify editable previews and pickers have clear names and states. Check that sticky panels or toasts do not cover focused controls.
2. Inspect the rendered accessibility tree when available. Check control names, roles, labels, live feedback, contextual error recovery, meaningful heading order, and decorative versus meaningful image alternatives. Use native controls and project primitives first.
3. Test at 200% zoom and narrow width for reflow, clipped labels, overlapping controls, and horizontal scrolling outside legitimate data views. Check reduced motion and non-drag alternatives. Verify WCAG 2.2's minimum 24 × 24 CSS-pixel targets or an applicable exception; choose larger spacing where density allows.
4. Measure contrast from actual computed colors in the relevant states: default, interaction, focus, and error. WCAG AA uses 4.5:1 for normal text and 3:1 for large text (18pt regular or 14pt bold, approximately 24px or 18.7px), with distinct criteria for non-text indicators. Avoid broad overrides that would hide focus or color-only error signals.
5. When an already configured Lighthouse or axe tool is available, use targeted output to locate regressions and pair it with manual checks. Preserve evidence before and after: route, viewport, interaction, failing node or screenshot, and re-test. Never infer full coverage from a score.

## Verification

Report affected user action, reproducible inputs, evidence, targeted fix, and an explicit list of unavailable browser, screen reader, or automated checks. Use [WCAG 2.2](https://www.w3.org/TR/WCAG22/), [Understanding WCAG 2.2](https://www.w3.org/WAI/WCAG22/Understanding/), and [WAI-ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/) as the primary technical references.
