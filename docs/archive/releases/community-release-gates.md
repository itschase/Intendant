# Historical community release gate evidence

> This is the earlier 0005–0020 verification record, not the current schema, artwork behavior, or rollout authority. Use the [current release gates](../../community-release-gates.md).

## Verified locally

- Automated checks passed for a production-schema upgrade, signed intake and replay, real WebP/PNG output, rule persistence, role screening, tenant isolation, Discord 429 recovery, statistics schedules and uncertain role readback. Discord mutations were mocked.
- Typecheck and Worker, client, and Gateway bundles passed. Lint reported no errors and three pre-existing warnings.
- Desktop and mobile browser fixtures (1440px and 390px) opened announcements, roles, and statistics channels. Edited layers updated the sample and did not overflow. Production Discord was not contacted by the browser fixture.
- Wrangler applied all 20 migrations locally. An independent 0005-to-0020 Miniflare upgrade preserved synthetic published templates, revisions, social rules and delivery history exactly, confirmed no orphaned references, and left all new Community tables inactive. The owner must choose a consistent application-and-schema rollout; never deploy code that assumes a missing migration.

## Deliberate product boundaries

- Artwork has shareable palettes, four preset layouts and an editable stack of shapes, variable text, and initials. Generated cards are never stored as hosted assets: Discord receives the final WebP attachment (PNG fallback). Avatar photos, uploaded backgrounds, rotation, and complete Unicode typography are not implemented by this editor.
- Auto Roles is add-only after verified screening. Persistent Roles is an explicit enrollment with an expiration and not a server-wide snapshot. Reaction Roles is grant-only on Intendant messages; removals cancel pending work and never revoke roles Discord cannot prove Intendant alone owns.
- Statistics collection remains opt-in; reporting uses aggregate observations. Automatic channel refresh is separate and pauses after a manual rename, authority change or ambiguous response. Resource and privacy guards are not subscription tiers.

## Before production

1. **Confirm the live pilot location and permission.** Identify one owner-approved test guild/channel and a designated ordinary role; do not use staff roles or a public production announcements channel. Approve the test effects separately: one welcome attachment, a controlled role assignment or restoration, and a dedicated counter rename if tested. Do not enable enabled-by-default collection or broad sends.
2. **Choose an always-on Gateway host and confirm its limits.** Keep one Intendant Gateway owner, a persistent checkpoint and only explicitly scoped guild keys; the host never receives the root key. Do not add a paid service, change existing Worker secrets, or start a second process without authorization. Confirm Discord intents, reconnect/replay behavior, recovery following a lost receipt and operator pause controls. The local Node entry point is ready for a bounded pilot, not proof of live hosting.
3. **Rehearse the upgrade and measure.** Verify the checkpoint, live rendering, exact reaction lookup, stale-reaction handling, Discord rate limits, runtime CPU and D1 use at restricted pilot volume. Confirm observability and retention before collecting for any real guild. Production read-only check on December 6: 100% on the existing Worker version, no Community flags or cron schedules, database at migration 0005, and main unchanged.
4. **Release only after the above gates pass.** Take the appropriate D1 backup, prepare additive migrations through 0020, use main as the production deployment source, keep preview URLs off, preserve variables and secrets, and verify the actual build and version. Disable the specific dispatch gates to stop activity if any safety check fails. Do not replace or drop production tables as rollback.

### Host recommendation

For a bounded pilot, run the existing single-process Node companion on an already available machine with egress and persistent storage. For continuous service, one always-connected Cloudflare Durable Object is not automatically inexpensive: at the documented 128 MB billing size it would consume about 11,059 GB-seconds per day if continuously metered, about 85% of the 13,000 GB-second Free daily allowance before other projects use it. Outbound Gateway WebSockets do not use incoming WebSocket hibernation. Confirm headroom and lifecycle behavior before selecting this design rather than assuming shared free capacity. [Cloudflare pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) · [Cloudflare Durable Object lifecycle](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/)

Join grants with interrupted or uncertain responses have a separate read-only follow-up for the original membership. A visible current role does not prove which actor added it. The original receipt is retained, and no repeat Discord mutation is made.
