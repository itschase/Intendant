---
name: intendant-dashboard-typography
description: Review rendered Intendant dashboard typography and repair hierarchy, wrapping, truncation, numeric jitter, or sparse font coverage without changing the product's design tokens or fonts unnecessarily.
license: MIT
---

# Dashboard typography

Use when editing visible text styles, row labels, dense control layouts, live previews, or a typography defect. For generated announcement artwork, use the separate banner-quality workflow; dashboard CSS verification does not verify exported WebP glyphs.

## Inputs

Start from design tokens and loaded font declarations. Identify a route and realistic content: long Discord names, numeric counters, a localized label, an emoji, and a mixed-direction sample where relevant.

## Procedure

1. Assign text by purpose before choosing sizes: page and section headings, labels, input values, help, status, and code. Reuse existing token roles and avoid inventing weights. Inspect a real rendered label with its controls, not just isolated sample text.
2. Compare computed font family, weight, optical size where applicable, and line height. Prefer semantic CSS properties where supported, not hardcoded font-axis settings. If fallback rendering differs, verify the exact weight/character and avoid downloading new families unless the task explicitly calls for that.
3. Keep dense copy readable without enlarging everything. Use unitless line height for scalable text, short natural wrapping for control groups, and bounded measure for longer prose. Preserve full values behind truncated names through an accessible disclosure or editable field; don't rely on a mouse-only tooltip.
4. Give changing numeric columns tabular figures where the chosen font supports them. Check mixed-direction identifiers with isolation where needed. Keep code, tokens, and pasted identifiers verbatim. Avoid decorative anti-aliasing overrides that make system high-contrast behavior worse.
5. Compare a narrow and wide rendered view, then zoom and exercise keyboard navigation. Confirm labels, errors, tabs, and controls remain legible without forced horizontal scrolling. Check that mobile keyboard focus doesn't make the layout unusable.

## Verification

Record the component, its measured typography, two representative text cases and what changed. Say whether the browser was used; distinguish font-file or screenshot evidence from a source-only review. Respect existing design system, accessibility requirements, and user copy constraints over generic typography heuristics.
