# Creator Hub

Creator Hub is a server-scoped editor for one managed Discord message, with no fixed social profile count. Paste a YouTube, Twitch, Kick, TikTok, Instagram, Facebook, X, or Snapchat profile URL to fill its platform, handle, color, and profile button automatically. Add a manual account only when you need other destinations. A TikTok link does not fetch recent videos; you can add TikTok posts manually. Drag profile cards to reorder them in the Discord preview or use Up and Down in the settings. Click a preview card to open its settings. The YouTube uploads card stays attached to its profile. Show up to three posts per account. Each account has a platform label, @handle, accent, optional cover and caption. Its native Discord link button defaults to the display name or handle followed by the platform name. Preview the Showcase, Individual cards, Thumbnail strip, and Text links layouts before sending. In dense hubs, Discord's component limit prioritizes authored covers and links before post thumbnails. Automatic accounts can pin and reorder up to two posts above the recent feed; per-post titles, captions, thumbnails and visibility can be changed without editing the source.

Use the desktop or mobile Discord preview, save the Hub, then choose **Publish to Discord** and select an eligible channel. For a linked Hub, choose **Update Discord message** to edit it in place or **Replace Discord message** to post a fresh one. A replacement is linked before the previous Hub post is removed. If the old post was pinned, Intendant pins the new one first. If cleanup fails, both posts remain and **Retry previous message removal** is available without sending again. This does not touch older, unlinked copies.

Open **Review outgoing posts** to see which content cards the current preview includes across accounts, what changed since the last save, and why other posts aren't visible. Use **Needs review** to find repeated post links or an account where all available posts are hidden. **Edit** opens the corresponding editor. This is a local comparison, not verification of a live Discord message.

Under an automatic profile's **Curate posts**, use **Edit multiple posts** to hide, show, unpin, or reset selected cards together. Compare the visible card order before applying to the draft. Undo the batch before making other edits to that profile, then save and update the linked Discord message separately when ready.

Use **Change source** on a configured account to preview a new profile before replacing the old one. A replacement keeps the slot, color and layout, but never carries the old account's posts, pins or profile-specific branding into a different source. You can also recheck a supported link-only profile for automatic posts. Failed checks leave the Hub unchanged. Applying the result changes only the draft until explicitly saved.

Use **Copy to Embed Studio** instead when you want its channel picker, sender controls, or a reusable template. The copy is an unpublished Components V2 draft, independent of the hub; changing either does not change the other.

See [Creator Hub refresh](creator-hub-refresh.md) for supported automatic sources, cadence, and pin behavior. Link-only accounts do not fetch posts. Saving uses a guild-scoped optimistic version and does not refresh a provider or send to Discord. Fixture editing stays in memory and cannot publish.

For an already published Hub, use **Publish additional profile cards** to post the second message in the same channel without reposting the original. **Update Discord message** keeps the linked messages current. To post a new pair in order, use **Replace Discord message**.

The Hub uses migration 0023 for saved layouts, 0031/0033 for refresh configuration, and 0035/0036 for verified replacements and linked companion posts. Editorial settings use the existing Hub data; they do not require a migration. Saving requires live guild authorization, same origin, and CSRF checks. Sending reuses the standalone publisher's live channel, bot permission, and idempotency checks.

## Creator front page

Set the primary creator name, a short introduction, and a cover image in **Creator header**. Turn off **Show hub title in Discord** to hide the title without deleting it or changing the creator name, artwork, introduction, or links. Add accounts without a fixed count. The first five get featured layouts. When Facebook, X, or Snapchat are added after those, Intendant can post their individual cards in a second message, with a profile photo where available and a Discord link button on every card. Other profiles can use compact rows and the **All profiles** directory. **Extra social links** are optional shortcuts, not profile cards, and never fetch from the linked platforms.

Under **Customize** for each featured account, choose how many posts to show and use showcase artwork, individual cards, an ordered thumbnail strip, or text links. The strip uses current post thumbnails automatically when the feed supports them. YouTube uses a stand-alone profile card and a separate **Recent YouTube uploads** card when there are videos. A custom strip image is fixed artwork inside recent content, separate from both the creator cover and the account cover. Use it for a designed banner or collage; clear it to go back to live thumbnails. A custom avatar overrides provider artwork without changing the stored provider profile. Set **Profile only** to hide posts without removing fetched or curated content.

Connected profiles without automatic imports can still show hand-picked posts and thumbnails. No source is checked merely because it was added as an extra social link. The existing daily job checks opted-in automatic accounts, updates the thumbnail strip and post links in the same Discord message, and leaves the last known good content in place when a source fails. The editor does not generate images or add new Cloudflare jobs.

## Design a profile cover

Under **Customize** on a profile, open **Design cover**. Choose a background. The matching platform mark is selected by default; switch marks or add your own files if you want. Drag a logo or set exact positions, change its size or transparency, and add glow. Use the original colors for official stock marks, or tint a logo you upload. Transparent logo images give the cleanest edges.

**Use as cover** stores one flattened WebP through existing Guild Media and adds it to the current draft. Save the Hub to keep that cover. Only the composite is uploaded. The editable recipe stays on this browser, scoped to your account and server; covers made elsewhere remain flattened here. The cover is served by a public asset link for Discord. Uploading or saving artwork does not send a message, and automatic feed updates do not rebuild it.

For a different server or browser, use **Transfer logo style** in **Design cover**. Copy the style code, then paste and apply it to the selected logo in the other cover. The code carries only position, size, opacity, tint, and glow. It never includes uploaded images, links, or account information.

[Copy the Hub or open a one-time Embed Studio draft in another server.](creator-hub-transfer.md)
**Save logo style** keeps the selected layer’s positioning, size, opacity, tint, and glow for reuse on a different cover in the same browser and server. Applying a saved style keeps that cover’s own logo. In the default YouTube Showcase layout, the latest video gets one wide image and a **Watch video** button; earlier uploads stay linked below it, separate from the profile’s permanent cover.

### Refresh and design a featured post

**Refresh photo and thumbnails** repairs available provider artwork for the selected account in the draft without changing the chosen posts or replacing custom artwork. **Refresh now** checks saved automatic feeds, even when scheduled updates are paused. For draft changes, save and use **Update Discord message** to apply them to the original post.

Use **Design post preview** beside the featured post. Load its current supported thumbnail or choose a local image. Adjust the 16:9 crop, then drag a platform mark or upload your own logo. By default the editor saves one lossless WebP for that post only. A fixed custom post strip still takes priority until cleared. Use an uploaded square photo or a public avatar URL for platforms that don't provide a verified avatar.

Instagram can import a verified public profile photo without an account connection. Automatic recent posts still require a connected professional account; manual post links and images do not. See [creator feed and photo setup](creator-hub-refresh.md).

### Logo artwork that follows the feed

Open **Design post preview** for an automatic profile. Position the logo, set its size and opacity, and adjust the glow and its color. Use an official variant as-is or upload your own mark to use a custom tint. Select **Apply this logo style to future uploads**, then **Use this logo style** and save the Hub. Use only with artwork you have permission to customize.

The selected layers and effects are rendered into the featured image, not into a separate Discord block. The renderer only makes a new lossless WebP when the featured thumbnail or style changes. If it cannot make the image, the original is shown. When a new post becomes the featured one, the feed keeps its original title and link while applying the saved artwork. A hand-designed individual thumbnail or fixed post strip takes priority. Use **Stop reusing logo** to remove the reusable artwork; use **Update Discord message** to apply saved changes to an existing post.

Stock artwork comes from the [YouTube Brand Center](https://brand.youtube/youtube-logo), [Twitch Brand](https://brand.twitch.com/), [Kick Brand Toolkit](https://about.kick.com/brand), and [Meta Instagram Brand Center](https://www.meta.com/brand/resources/instagram/instagram-brand/). Bundled copies are resized without crop or recolor. TikTok is text-only until its [required written permission](https://developers.tiktok.com/doc/getting-started-design-guidelines/) is in place.
