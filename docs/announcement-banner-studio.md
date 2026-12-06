# Announcement Banner Studio

This release keeps Intendant's existing navigation, theme and shadcn primitives. Its main Announcements screen has a card and toggle for Welcome, Goodbye, Server Boost, and Ban. Each event saves its own destination, message, banner and enabled state. Existing additional rules remain available under Advanced rules and are never overwritten. An enabled toggle is separate from global event intake and dispatch. Editing or previewing a card never posts anything to Discord.

## Koya comparison

On the signed-in Chadders dashboard, the four event tabs expose a separate toggle, destination, message and image. Join and Ban also offer DMs in Koya; this release intentionally retains Intendant's channel-based delivery and private-channel validation for Ban. Koya supports classic or Components V2 messages, reusable templates, variables and preview. Its image editor has position and size controls, an image gallery, layout presets, text and color controls, overlay, border radius, opacity, rotation, shapes, layer order, lock, undo/redo, zoom, and snapping. The avatar is an actual profile image layer, not a monogram. No Koya settings were saved during inspection.

- [Koya Announcements](https://docs.koya.gg/en/dashboard/messaging/announcements/)
- [Koya announcement variables](https://docs.koya.gg/en/getting-started/variables/)

## Intendant behavior

- Configure one event without creating a named rule or publishing a message template. Write a direct message or select a Classic / V2 Embed Studio revision. The direct composer provides member, server and event variables; substituted mentions do not ping. Previewing and saving do not deliver an actual Discord message.
- Add a custom backdrop by uploading an image, importing a public HTTPS image when the source permits browser access, or selecting an already uploaded PNG from this server. Uploads are normalized to a bounded PNG on the browser; only the source image is stored. Animated uploads use a static frame. The final WebP (or PNG fallback) goes to Discord as part of the announcement, not to Intendant media storage. Source image deletion remains effective even when a Worker has a cached decode.
- Use the member's Discord profile picture in preset or movable avatar layers. Prefer verified server avatars when supplied by Discord, then global avatars, then Discord defaults. Profile names and image hashes come from the triggering event, so leave and ban cards do not depend on the user still being in the server. The preview uses the signed-in account’s photo and illustrative counts.
- Style background and avatar with crop fit, zoom, focal points, rotation, opacity, border and a linked or independent corner radius. The canvas itself supports transparent rounded corners. Add extra server-uploaded photo layers and rectangle, ellipse, triangle or diamond layers. Drag or arrow-key position, snap, lock, duplicate and reorder layers; undo and redo artwork changes.
- Customize title and subtitle separately in presets, or each text layer in custom mode. Adjust font family, pixel size, apparent weight, italic, letter spacing, line height, wrap, case, alignment, outline and shadow. The renderer uses bundled Noto glyph data (Latin, Greek, and Cyrillic coverage; unrepresented characters use a fallback). Open the rendered preview for the attachment-accurate version.
- Classic banners can appear inline in an embed or as a separate Discord attachment. Components V2 can place the generated media gallery before or after the authored message. Delivery continues to enforce Discord permissions and safe mention handling.

## Operational bounds

No feature here is subscription-gated. Pixel, layered rendering and upload size limits protect the Worker from oversized assets; they are separate from payment or plan controls. Link import runs in the browser, never an unrestricted Worker-side image fetch. Preview and send use the same renderer. This release does not enable real events or run a live Discord pilot.

## Verification

Renderer tests decode the generated attachment and check real background pixels, independently rounded avatar corners and transparent outer corners. Worker integration tests upload a private source, generate a preview, save a direct announcement and toggle it without posting. Chromium fixtures at 390 and 1440 CSS pixels exercise background upload, avatar radius, font controls, independent event toggles, and reopening saved settings.
