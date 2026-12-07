# Creator Hub daily refresh

The Creator Hub checks opted-in automatic sources at 06:25 UTC when due. Operators can choose daily, every three days, or weekly. The Refresh now action checks only the selected enabled Hub, no more than once per 15 minutes; a recently successful manual check lets the scheduled job skip the same work. Link-only and manually curated sections are not fetched. The dashboard shows the last successful refresh and the next scheduled check. Opt out from the Creator Hub instead of removing a channel message to stop source checks. Removing every automatic source also pauses future checks; add a supported source and explicitly resume to restart them.

After explicitly publishing a saved hub, its exact bot message receipt is bound to that hub. Routine refreshes update that message in place, with mentions disabled. Use Update Discord message to apply new saved layout settings to the verified post. A deleted message or a mismatched receipt is not edited or silently replaced. An incomplete provider check preserves that source's existing cards. The daily worker cannot create a message or update an unverified receipt.

## Curate automatic cards

Open **Curate posts** on an automatic profile. Pin up to two posts and reorder them above recent posts, leaving room for a recent item when one is available. Pinned posts retain their exact post URL and a saved card if they leave the feed. Unpin an older post to remove it from the Hub. Titles, captions, thumbnails and visibility are separate display settings; reset them without rewriting provider data. Past post settings stay attached to the exact link until cleared. The preview and published message both show at most three cards per account.

Editing doesn't call the provider or publish. Save the Hub, then use **Update Discord message** for changes to an already linked publication. Existing automatic checks keep the curation in the Hub and do not add extra fetches. A pin is an editorial choice, not proof the platform still hosts that media.

## Feed status and recovery

Each automatic account reports the most recent recorded result. A successful check can return no recent posts; an unavailable feed keeps its saved cards and last successful timestamp. If the provider is not connected, restore its connection before checking again. A deferred source could not be checked within the refresh budget. Opening the Hub reads recorded results without contacting providers. Use **Check Hub feeds** to retry the whole enabled Hub through the same 15-minute cooldown, after saving any pending edits. Previously cached provider identity alone is not a recorded health result.

## Resource bounds

One Cloudflare cron per day, one indexed due-row lookup if nothing is enabled, and up to four due hubs and 24 outbound requests per invocation. No always-on process, new Durable Object, live provider connection, or per-guild timer. Charges are limited to that scheduled Worker invocation and indexed queries/updates on candidates; the provider's transient errors are not immediately retried. Previously verified provider metadata is cached for up to seven days to keep routine feeds cheap. Oldest due work is selected first. If more than four hubs are due, or remote requests exhaust the cap, untreated hubs can carry over to the next run. At larger scale shard the work into explicit quota-budgeted batches; do not increase scan frequency without measuring available account capacity.

Production requires migration 0031 for the original queue and migration 0033 for cadence. YouTube can use a public profile link. Twitch public archives use configured app credentials; Kick, TikTok and Instagram remain profile links unless an authorized source is available. This scheduler does not start or change community announcements.
