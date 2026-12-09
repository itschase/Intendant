# Creator Hub daily refresh

The Creator Hub checks opted-in automatic sources at 06:25 UTC when due. Operators can choose daily, every three days, or weekly. The Refresh now action checks only the selected enabled Hub, no more than once per 15 minutes; a recently successful manual check lets the scheduled job skip the same work. Link-only and manually curated sections are not checked for posts. A link-only profile can opt in to public photo checks. The dashboard shows the last successful refresh and the next scheduled check. Opt out from the Creator Hub instead of removing a channel message to stop source checks. Removing every automatic source also pauses future checks; add a supported source and explicitly resume to restart them.

After explicitly publishing a saved hub, its exact bot message receipt is bound to that hub. Routine refreshes update that message in place, with mentions disabled. Use Update Discord message to apply new saved layout settings to the verified post. A deleted message or a mismatched receipt is not edited or silently replaced. An incomplete provider check preserves that source's existing cards. The daily worker cannot create a message or update an unverified receipt.

## Curate automatic cards

Open **Curate posts** on an automatic profile. Pin up to two posts and reorder them above recent posts, leaving room for a recent item when one is available. Pinned posts retain their exact post URL and a saved card if they leave the feed. Unpin an older post to remove it from the Hub. Titles, captions, thumbnails and visibility are separate display settings; reset them without rewriting provider data. Past post settings stay attached to the exact link until cleared. The preview and published message both show at most three cards per account.

Editing doesn't call the provider or publish. Save the Hub, then use **Update Discord message** for changes to an already linked publication. Existing automatic checks keep the curation in the Hub and do not add extra fetches. A pin is an editorial choice, not proof the platform still hosts that media.

## Feed status and recovery

Each automatic account reports the most recent recorded result. A successful check can return no recent posts; an unavailable feed keeps its saved cards and last successful timestamp. If the provider is not connected, restore its connection before checking again. A deferred source could not be checked within the refresh budget. Opening the Hub reads recorded results without contacting providers. Use **Check Hub feeds** to retry the whole enabled Hub through the same 15-minute cooldown, after saving any pending edits. Previously cached provider identity alone is not a recorded health result.

## Resource bounds

One Cloudflare cron per day, one indexed due-row lookup if nothing is enabled, and up to four due hubs and 24 outbound requests per invocation. No always-on process, new Durable Object, live provider connection, or per-guild timer. Charges are limited to that scheduled Worker invocation and indexed queries/updates on candidates; the provider's transient errors are not immediately retried. Previously verified provider metadata is cached for up to seven days to keep routine feeds cheap. Oldest due work is selected first. If more than four hubs are due, or remote requests exhaust the cap, untreated hubs can carry over to the next run. At larger scale shard the work into explicit quota-budgeted batches; do not increase scan frequency without measuring available account capacity.

Production requires migration 0031 for the original queue and migration 0033 for cadence. YouTube can use a public profile link. Twitch public archives use configured app credentials; Kick and TikTok remain profile links. Instagram can import posts for one explicitly authorized professional account in one configured Discord server; other Instagram profiles remain links. This scheduler does not start or change community announcements.

## Instagram professional-account pilot

This integration is off until the operator configures all four values in the Worker environment. Use [Instagram API with Instagram Login](https://www.postman.com/meta/instagram/documentation/6yqw8pt/instagram-api?entity=request-23987686-44282184-4e45-416a-97df-37f581b8679b) and authorize a Creator or Business account with the read-only `instagram_business_basic` scope. Do not request publish, messaging, or comment permissions. Personal profiles and accounts that have not opted in stay link-only.

| Binding | Value |
| --- | --- |
| `CREATOR_INSTAGRAM_GUILD_ID` | The one Discord server approved to import this creator's posts |
| `CREATOR_INSTAGRAM_USERNAME` | The exact lowercase Instagram username, without `@` |
| `CREATOR_INSTAGRAM_GRAPH_VERSION` | The Graph version enabled for your Meta app, using the `vNN.0` format |
| `CREATOR_INSTAGRAM_ACCESS_TOKEN` | The Instagram user access token. Set as a **Worker secret**, not a plain variable, frontend setting, or repository value. |

Add or reselect the profile in Creator Hub after authorization, verify the imported cards, and save. The provider checks the token's username first, then reads at most one small page of recent media; the Hub shows up to three public post links. Photo and carousel previews use the provided cover, and videos use their thumbnail rather than the video itself. CDN image links may expire; each existing feed refresh renews available URLs. The token is never stored in the Hub or put into a request URL. There is no new timer or automatic token renewal; rotate or revoke the secret with the approved Meta app workflow. If a check fails or the account does not match, the last saved cards are preserved.

### YouTube alert recovery and usage

YouTube uses signed push subscriptions. The Worker registers and renews leases for enabled upload settings. A five-minute reconciliation trigger checks at most four due sources per run, limiting active leases to one fallback feed read per 15 minutes. It can attempt at most four deliveries per run and uses the same upload IDs as push. Only public videos published in the last two hours are eligible for this automatic catch-up, and only for settings that already existed when the video was published. No paid API, new Durable Object, or historical backfill.

### Public profile photo without connecting an account

Instagram, Facebook, X, Snapchat, Twitch, and Kick can import a verified public avatar without a connection. For an existing link-only Twitch or Kick profile, use **Refresh profile photo** and save once to opt in. Add the profile URL or use **Refresh profile photo**, then save. Intendant reads the requested profile’s native public avatar metadata without signing in; site logos and share-card images are not used. It checks the photo on the Hub’s existing refresh schedule, stores a new image only when it changes, and keeps the last successful image if the platform becomes unavailable. This does not read posts or start another scheduler. Use **Stop refreshing photo** if you no longer want automatic photo checks.

For Facebook, paste the full profile URL with its numeric ID (a `/people/Name/ID/` link, a `/p/Name-ID/` link, or `/profile.php?id=ID`). Share links and individual posts are not photo sources.

There is no fixed profile count. The main message keeps the first five featured layouts and fits more profile rows within Discord's component and text limits. **All profiles** opens a private, paginated directory in Discord when the main message fills. Photo checks share the existing scheduled request budget and rotate through older checks when a directory is large.
