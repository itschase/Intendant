# Announcements and Banner Studio

## Two different workflows

- **Embed Studio** is the manual publishing workspace. An authorized operator builds a message, chooses a Discord channel, and sends it. Existing templates, publishing and history are unchanged.
- **Announcements** is for automatic member events. Welcome, Goodbye, Boost, and Ban are four tabs in one page, with one on/off switch, one Discord channel, an inline message editor, and an optional banner per event. No rule name, conditions, or published manual template is required. Turn the banner off without losing its design. Changes stay in their own event tab until saved, and switching tabs preserves unfinished edits. Saving and previews do not post to Discord.

## Workflow review

The signed-in Koya guild dashboard was used to inspect and capture all event choices, inline Classic and Components V2 builders, gallery and image presets, visual font selection, and the full-screen canvas, tools, and inspector. No Koya settings were saved. [Koya Announcements](https://docs.koya.gg/en/dashboard/messaging/announcements/) and [variables](https://docs.koya.gg/en/getting-started/variables/) describe the event-specific flow. Original Intendant Codex plans likewise distinguished manual channel sends from lifecycle events; their earlier shared authoring concept is retained without requiring a reusable manual template revision.

## Editing a message

For artwork reuse, open the destination event, then **Banner → Import design from another event**. Select a saved source such as Welcome. **Design only (keep wording)** preserves compatible text, while **Design and source wording** imports the complete canvas. This only changes the banner draft: it neither attaches the banner nor changes the posting destination or message. Turn on attachment separately if desired.

Use **Import or export layout** under Message to move a draft between event tabs or servers. Review pasted JSON, choose replacements for server channels and uploaded images, then apply to the draft. Exported layouts omit private image-access tokens. Banner design, destination, and delivery settings stay in the current tab. Applying a layout does not save or send it.

For a Classic draft, open **Import or export layout → Review Classic to V2**. Check the Discord preview and accept any layout changes before applying. Some Classic settings have no V2 equivalent and must be adjusted first. You can undo the conversion before making further message edits.

- Compare Plain, Classic embed and Components V2 formats with a Discord-style preview. Classic supports message text, embeds, author/title/description, fields, thumbnail and image, footer, timestamp, and link buttons. Components V2 supports text, separators, sections, galleries, link buttons and containers. Variables are filled with member, server and event values on delivery, and available fields enforce Discord’s limits.
- Use the banner’s automatic placement, attach it after a message, embed it inside a Classic message, or place it directly in a Classic image or V2 gallery with the generated-banner option. Where the banner is referenced explicitly, there is no duplicate generated attachment display.
- Ban announcements require a private Discord destination explicitly hidden from @everyone. Mention notifications remain off. Sending requires the destination and the bot's permissions to still be valid when the event is processed.

- For a native Discord link button, choose **Server channel** to search this server or **Custom URL** for another destination. The editor flags targets a member with only @everyone cannot open; members with assigned roles may have access.
- Choose **Role picker** to link a native Discord button to an existing published Role Panel or Color Roles message in this server. It opens the message; it does not grant a role. The destination must be visible to the member. For an existing support message that Intendant does not manage, paste its Discord message link under **Custom URL**.
- To use the widest supported banner placement, select **Wide HD (1400 × 400)** in Canvas and **Add wide banner** in Components V2. That adds a top-level gallery rather than an image inside a Classic embed. Discord controls the final display width. The lossless WebP is generated at the selected dimensions and attached to the Discord message, not retained as a separate Intendant file.

At the bottom of the page, **Test announcement** sends the current unsaved draft to a separately selected channel. The test uses your own profile and sample counts, includes a test label, and never pings or sends DMs. It does not prove automatic delivery from a Discord event.

To manage the current test, use **Open test in Discord**, **Replace with latest draft**, or **Delete test** on the current test. The receipt lasts one hour in the open editor. Replace posts a fresh test in the original channel with the current draft, even if the format changed. Intendant deletes the old test only after Discord confirms the new one and links the previous post if deletion fails. The test-channel picker names missing Attach Files or Embed Links permissions.

Check the destination and preview before saving an enabled announcement. Use the [announcement delivery runbook](announcement-delivery.md) for receiver, intake, and delivery status.

## Editing the banner

- Use the member’s Discord profile photo with a custom background. Upload a supported image, select an already uploaded image from this server, or import from a public HTTPS URL whose host allows browser access. GIF inputs use a static frame. Only the original bounded image asset is stored; the processed art leaves Intendant as a Discord attachment or an explicit download.
- Adjust fit, zoom, focal point, rotation, opacity, individual corner radii, borders, blur, darken, exposure, contrast, saturation, and tint overlays. Image effects are independent of text and the separate avatar layer. Use adjustment presets, canvas sizes, or copy another saved event’s banner design without its message or destination.
- Choose from twenty-five bundled, licensed typefaces grouped by style, plus the legacy Pixel option. Unbounded Semibold, DM Serif Display, and Lilita One use matching packaged faces for the editable preview and lossless WebP rasterization. Each dropdown option includes a live type sample. Adjust weight, size, spacing, line height, opacity, wrapping, style, outline and shadow independently for each text box. Edit titles directly or position, reorder, duplicate, lock and drag custom layers on the canvas. Native script coverage differs by font; extra faces fall back to the bundled Noto glyphs when needed. See [font licenses](announcement-font-licenses/README.md).
- Undo and redo artwork changes. The immediate canvas simulates the output; Render exact shows the same image bytes as the download and uses the same pipeline as Discord. Use 1:1 to inspect the current exact image at its native size, or Phone width to check readability at 320 CSS pixels. The phone view adds no rendering request. If your selected background is enlarged, the Images tab identifies the stored source size. After edits, the simulated canvas is shown until those exact pixels are ready; the editor adds no rounding to the exact image. See [banner quality checks](banner-quality-checks.md). Appearance options do not require a paid plan.

Under **Banner → Canvas**, use **Apply this appearance to other announcements** to copy styling and layout into selected event drafts while keeping each event's banner wording, message, destination, and delivery settings. Custom banners must use matching layout modes and text-layer counts. Review and save each draft separately; later style edits are not automatically shared.

## Rollout

The editor uses a dedicated resources endpoint. Inline messages are kept as immutable, guild-scoped internal snapshots using the existing schema; they do not become operator-visible manual templates. Prior canonical event settings can be reopened and saved into an inline message. Historical extra rules, if present, are not edited or replayed by this interface and do not qualify for dispatch. Their delivery receipts are retained. No schema changes or Cloudflare variable changes are needed, and the release does not enable intake, scheduling, dispatch, or any individual event.

The wider studio groups Layout, Text, Images, and Layers. Typical text presets include Name leads, Event above name, Event leads, and Script + bold name. Text order, alignment, inset, spacing, edge opacity, and typography are independent. Open **Text → Fine positioning** in a preset banner to nudge the title and subtitle separately; the avatar stays in place. The preview defaults to the same rendered attachment used for download. Visible previews refresh after edits settle; Edit canvas is available for snappy layout changes and direct layer manipulation. The canvas uses the same focal point, fit, and frame geometry as the attachment. The Text panel offers separate title and subtitle colors, editable hex codes, and one-click palettes.

The Layout panel adds a dedicated rounded canvas frame, with thickness, color, and opacity. Both edges use concentric quarter circles when the radius is wider than the border. Rounded transparency uses the same geometry. Large lettering in selected display fonts uses higher-resolution glyph coverage, and shadows and outlines follow the actual lettering rather than stamping offset copies. Shapes and photos can have independent borders and photo shadows; the frame and shadows stay inside the final canvas edges. Use a coordinated portrait preset, or adjust each property with a keyboard-accessible slider and numeric input.

Text boxes accept line breaks. If a name is too long to fit, the attachment wraps where possible and adds an ellipsis for omitted text. Extra weight and matching-color outlines preserve small openings in compact display letters such as A. The editor and render use the same sample name, date and initials; the exact attachment is the final check, including on phone screens.

Avatar preview failures do not block the export. If the Worker cannot load or decode the Discord picture, the editor can reuse the already displayed Discord avatar as a bounded, one-time PNG. It is neither stored nor used for actual announcements. If neither source works, the exact preview renders initials and labels the fallback.
