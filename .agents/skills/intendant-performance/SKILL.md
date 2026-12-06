---
name: intendant-performance
description: Measure Intendant dashboard, Worker, D1, Gateway, or banner performance before and after a targeted change.
---

# Performance

Define the actual symptom (loading, interaction, first delivery, render time, or data usage). Establish a baseline using the same fixture, build mode, viewport, input size, and network assumptions used afterward. Keep browser bundle/cascade, Worker CPU, D1 billed activity, and Discord latency separate. Compare representative large banners against the [banner Studio contract](../../../docs/announcement-banner-studio.md), including exact output, alpha, and memory constraints.

On React/Vite prioritize unnecessary serial requests, repeat fetches, and unstable rerenders before adding broad memoization. Do not apply Next.js or Vercel deployment advice to this checkout. On D1 read plans and witness counts before adding indexes; do not mix fixture timing and production quotas. On Workers observe known phase timings and sampling before diagnosing a remote limit. Write the input, metric, baseline, same-condition result, and any tradeoff.
