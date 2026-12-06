---
name: intendant-banner-quality
description: Verify Intendant banner, attachment, font, WebP, transparency, or preview-to-delivery rendering changes.
---

# Intendant banner quality

Locate configuration in the banner studio, shared parsing and Worker compositor. Preserve saved styles, edited draft text, and legacy artwork compatibility. Existing photo uploads can remain PNG input; generated artwork and exact downloads are lossless WebP only. Do not change photo radius when the intended control is canvas radius.

Benchmark the compositor and the codec separately. Compare at 1:1 before browser resize: use an opaque sample and a photographic banner with transparent corners; compare decoded RGBA bytes with the pre-encoder pixels. Cover small and display text, weights, accents, wrapping, long labels, contrast, and intentional effects. Keep legacy pixel typography intentional, and do not remove authored shadows to paper over rendering issues. Make unsupported glyph or browser/editor differences explicit.

Run the targeted banner matrix in tests/banner-webp-lossless.test.ts and the applicable render, text-layout and preview-lifecycle tests. An authenticated no-save render can verify the live preview; use mocked Discord dispatch to prove the same type and file bytes can be attached. Do not validate by sending a real announcement unless separately authorized.
