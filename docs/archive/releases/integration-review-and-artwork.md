# Integration verification: live-send review and banner accents

Status: verification candidate only. Main and the production Worker were not changed by this run.

- Production base: `a9c3667c993c726758342d30eddea87d255ce239` (PR #3).
- Tested runtime tree: `18db2fa0eaf5a66726df1f68f144448d95ee87c6`.
- `embed-studio` at `a5294f8b49b8dedfcc757399ef4b74c2ad5b3e0c`: live publish reviews the exact channel or thread, sender, published revision, and role mentions. It rejects a stale review and a second confirmation while a send is pending. Test send and schedules are separate.
- `announcements` at `ca8c1c51715d3dceb7f4c88b7dd184c13843d353`: a supported composed accent is retained if the atlas lacks an additional combining mark. It does not add support for the extra mark or general text shaping. Art remains lossless WebP.

## Evidence

- `npm test -- --maxWorkers=6 --reporter=dot`: 402 tests across 81 files passed. Diff checks, lint (three existing warnings), typecheck, production build (known size advisory) and Gateway build passed. Candidate client assets include the review and stale-input labels and exclude the example cases and synthetic tickets.
- In the desktop Alder fixture, open Embed Studio, select the available thread that belongs to a different channel, and verify the destination warning disables the live publish button. Choose **Post directly to channel** and open publish review. It shows **#announcements**, **Intendant (bot)**, **Server Announcement / v1**, and no allowed role mentions. Escape closes the review and restores focus to **Publish to Discord**. No message was sent.
- Studio mocks verify the exact thread and revision reach the callback, a changed destination invalidates review, and a pending confirmation starts only one attempt. The live Discord operation was not performed.
- Banner regressions verify the layout at 24 px and the 720 × 320 export at 68 px. The image keeps a supported acute accent, matches the pre-encoding pixels, and retains transparent corners. Exact rendering is tested through the compositor and WebP decoder, not the simulated browser preview.

## Release boundary

No change to dependencies, Gateway implementation, migrations, deployment configuration, activation, or data retention. Both feature refs are preserved. Before a deliberate release, verify the current base and candidate SHA, use the standard production PR, then verify the provider check, traffic version, bindings and served assets separately. No real Discord send or guild rollout change is needed for those checks.
