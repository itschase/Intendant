# Creator Hub

Creator Hub is a server-scoped editor for one Discord message with up to four social accounts. Paste a supported profile URL or add a manual account. Order accounts separately and show up to three posts per account. Each account has a platform label, @handle, accent, optional cover and caption. Automatic accounts can pin and reorder up to two posts above the recent feed; per-post titles, captions, thumbnails and visibility can be changed without editing the source.

Use the desktop or mobile Discord preview, save the Hub, then choose **Publish to Discord** and select an eligible channel. Sending creates a new message and returns a Discord link. Repeating the same saved version and channel uses the same send key rather than creating a duplicate. For a linked automatic Hub, use **Update Discord message** after saving a new layout or editorial changes.

Open **Review outgoing posts** to see which content cards the current preview includes across accounts, what changed since the last save, and why other posts aren't visible. Use **Needs review** to find repeated post links or an account where all available posts are hidden. **Edit** opens the corresponding editor. This is a local comparison, not verification of a live Discord message.

Under an automatic profile's **Curate posts**, use **Edit multiple posts** to hide, show, unpin, or reset selected cards together. Compare the visible card order before applying to the draft. Undo the batch before making other edits to that profile, then save and update the linked Discord message separately when ready.

Use **Change source** on a configured account to preview a new profile before replacing the old one. A replacement keeps the slot, color and layout, but never carries the old account's posts, pins or profile-specific branding into a different source. You can also recheck a supported link-only profile for automatic posts. Failed checks leave the Hub unchanged. Applying the result changes only the draft until explicitly saved.

Use **Copy to Embed Studio** instead when you want its channel picker, sender controls, or a reusable template. The copy is an unpublished Components V2 draft, independent of the hub; changing either does not change the other.

See [Creator Hub refresh](creator-hub-refresh.md) for supported automatic sources, cadence, and pin behavior. Link-only accounts do not fetch posts. Saving uses a guild-scoped optimistic version and does not refresh a provider or send to Discord. Fixture editing stays in memory and cannot publish.

The Hub uses migration 0023 for saved layouts and 0031/0033 for refresh configuration. Editorial settings use the existing Hub data; they do not require a migration. Saving requires live guild authorization, same origin, and CSRF checks. Sending reuses the standalone publisher's live channel, bot permission, and idempotency checks.
