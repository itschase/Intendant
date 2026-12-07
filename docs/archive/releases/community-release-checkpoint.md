# Community release checkpoint: December 5, 2026

## Recovered scope

The Codex coordinator handed off an uncommitted multi-chat implementation based on production `56d1028`. The first goal is an owner-configured, screening-aware welcome rule that produces one Discord attachment. The current local implementation includes signed Gateway intake, rule and delivery stores, an Announcements UI, Classic PNG artwork, opt-in statistics plumbing, and an Auto Roles safety/store foundation. Do not describe it as full Koya parity: the production Gateway host/startup, intake and cron activation, editable rule versions, advanced canvas, actual Discord visual confirmation, live Auto Roles wiring, and stats producers are still separate work.

Known production baseline: Worker builds show `56d1028` active, D1 records migrations only through `0005`, and there are no Cloudflare cron triggers for Intendant. Never activate dormant modules simply by deploying. The community routines require explicit guild configuration and environment flags. Keep existing variables/secrets and the main-only/no-preview deployment flow.

## WebP versus PNG: local benchmark on the current renderer

All four cards were generated using the actual announcement renderer, with the same synthetic copy/initials and default palette. Medians are from 24 iterations after one PNG warmup. PNG timing covers full render/encoding in Node. WebP timing is local Pillow/libwebp encoding of the resulting already-decoded pixels, method 4; it does **not** include the raster paint, I/O, or Worker/WASM overhead. These are host wall times, not Cloudflare CPU measurements.

| Preset | Dimensions | PNG | Lossless WebP | WebP saved | PNG render median | Lossless WebP encode median |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Centered | 720×320 | 3,880 B | 734 B | 81% | 7.46 ms | 10.05 ms |
| Left | 720×320 | 3,723 B | 780 B | 79% | 7.70 ms | 9.37 ms |
| Right | 960×500 | 6,509 B | 1,010 B | 84% | 12.17 ms | 20.79 ms |
| Text only | 320×180 | 1,181 B | 326 B | 72% | 2.34 ms | 2.75 ms |

Lossless output matched all RGB pixels. Lossy WebP at quality 85 changed pixels and was larger than the existing PNG on three of these four flat cards. The Pillow figures are exploratory, not production settings.

**Implemented on the continuation branch:** Use lossless WebP by default using the bundled Worker-compatible codec at fast settings. Rules can explicitly choose PNG. If the codec fails, output fails validation, or initialization fails, render in-memory PNG before any Discord write. The dashboard exposes image format, layout, size and colors, a live layout sample, and an authenticated rendered sample that returns image bytes without publishing or persisting. Editing or re-enabling a rule preserves historical receipts, cancels stale pending deliveries and waits for new eligible events.

A separately bundled local Wrangler/workerd probe returned valid WebP (3,534 B) and PNG (3,988 B) for a single representative 720×320 card. Warm loopback medians were 24.08 ms and 19.07 ms respectively; this includes HTTP/host overhead and is **not** production CPU time. The production bundle emits a separate 281 KB compiled WASM module. Actual Discord client rendering and production burst cost still require the controlled live pilot. Generated artwork remains a Discord attachment, not a D1/R2 object.

Still outside this release: advanced layer editor and avatars/custom backgrounds, live role/panel/palette activation and persistent entitlements, and live message/voice statistics producers. The implementation resumes the roadmap rather than treating mocked readiness as parity.

## Release sequence

1. Verify the combined local tree (typecheck, tests, lint, build) and apply `0006`–`0011` on local D1 only. Rehearse upgrade from `0005` with representative stored data. Include the signed-ingest replay test and inspect its one successful Discord receipt, plus the ambiguous receipt with no automatic resend.
2. Before a live release, get an explicit decision on a dormant dashboard rollout versus a functioning pilot. The dormant release still needs additive production migrations before shipping routes that read them. Review D1 backup and rollback, and leave intake, schedules, stats collection and role writes disabled.
3. Before a functioning pilot, select a Gateway host and spending ceiling, configure required intents for an authorized test server, exercise durable checkpoint and scheduler behavior, then obtain authorization for a real Discord send in the selected channel. See [Gateway readiness](../../community-gateway-readiness.md). Never conflate mocked delivery with live activation.

## December 6 continuation

The stack now includes a shared server palette library, delayed screening protection, and separate role rules. See [branch review order](../../branch-workflow.md). Migration 0016 preserves existing role settings and receipts while giving every join/role pair its own claim. A rule can be disabled without affecting another rule or removing any Discord roles.

Discord [documents](https://docs.discord.com/developers/resources/guild#membership-screening-object) the pending join followed by the completed update. The Worker still requires fresh Discord evidence for the exact member, tenant, hierarchy, and join timestamp. A missing REST screening field remains a live-pilot gate rather than permission to grant. Discarding old join events and limiting the ready queue protect against unwanted retroactive activity. Verify burst capacity under live rate limits before enabling. Budget the tracked message and voice minutes on the reserved one-server pilot; measure D1 writes rather than assuming any aggregate collection is free.

No production resources changed. Remaining release gates include the actual Gateway and scheduler, an authorized live Discord pilot, and broader role, artwork, and statistics features. Do not merge early or claim parity.
