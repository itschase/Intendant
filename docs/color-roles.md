# Color Roles

Open **Community → Role Panels → Color roles** in the server you want to manage. Choose existing eligible roles or review the colors from a preset before creating them. Palette order affects the picker, not Discord’s role hierarchy.

**Save draft** works before you choose a channel. Select a verified channel when you’re ready to publish. Saving never posts to Discord. Use the local preview to check the order and colors. **Preview exact WebP** requests the rendered Discord image on demand. After reviewing it, use **Download WebP** to save the same lossless image for that page without rendering it again. Changing the page or editing the palette hides the previous download. Publish to a verified channel where Intendant can send messages and attach files. The publish review shows the verified channel and lets you copy the checklist without sending anything. Use **Buttons** or **Dropdown**; eligible members can switch between colors in the same group without having unrelated roles removed. **Refresh Discord lists** loads new channels and roles without clearing your draft.

Use **Undo order reset** to restore your custom swatch order without undoing label edits. **Duplicate palette** copies the settings and swatches into an unsaved draft. Choose a channel and save it explicitly before publishing; the original palette and message stay unchanged.

Server owners can select their own color through the signed Discord buttons or dropdown. Intendant can only assign a neutral role below its own top role. A higher colored role can still control the member’s displayed name color.

New palettes default to ten larger, filled swatches per page. Switch between chip and filled tiles, choose up to four columns, and set how many colors go on each page under palette styling. Filled tiles use light or dark text based on the color. Buttons can show names, numbers, or both. Number-only buttons keep the number visible on the image and include a text key. Use **Update messages** to apply these changes to panels already on Discord. Discord controls the width of its message gallery; the uploaded palette remains lossless WebP.

Use **Add existing roles** to build from roles already in Discord. Swatch order is independent of Discord hierarchy. When creating preset roles, choose a placement role to insert the batch directly below it, in the displayed preset order. Intendant verifies the complete resulting order and won’t move protected roles or retry an unconfirmed move. If placement cannot be verified, the roles still exist; inspect their positions in **Roles & Permissions** before trying again.

Under **Discord post layout**, choose **One post with private pages** for a private Previous/Next picker, or **Show all cards in one post** to stack all the swatches with a dropdown below each card. Choose 10, 12, 15, 20, or, for dropdowns, 25 colors per card. **Fill rows** adjusts the card size to a whole number of rows when possible (for example, 15 becomes 16 in four columns). It centers the final partial row without adding repeats. Only the first card shows your description. **Show all cards** hides page labels and puts one **Clear color** action at the bottom. **Card shape** offers standard 1,024-pixel-wide artwork and **Fit Discord width**, which uses less padding and a natural height to avoid making Discord shrink the image. Saved Tall palettes use Fit Discord width after updating their messages. When updating an existing multi-post palette, Intendant reuses its first post and removes the extra posts it owns.

On a phone, use the floating **Preview** button to open the preview from anywhere in the editor. Closing it returns you to the same place. Save and error notifications appear without scrolling to the top.

If Discord says Intendant did not respond, verify the application’s **Interactions Endpoint URL** points to the deployed `/interactions` route. A running Windows Gateway does not receive these clicks. Publishing checks that an HTTPS interaction endpoint is registered; saving drafts does not need that check.

## Release checks

- Apply the additive `0034_color_roles.sql` migration to the correct D1 database before deploying a Worker that serves this feature. Verify all four `color_role_*` tables exist. Rolling back the Worker does not remove the tables.
- Reactions are unavailable for Color Roles in this version. The scoped Windows Gateway and the Worker need an explicit reaction capability and ordered event handling before reaction selections can safely change roles. Existing Reaction Roles are separate.
- Preview and mocked Discord tests do not prove a live Discord message was sent or a role was changed. A live test should use an authorized test server, two disposable roles below the bot, and a dedicated channel.
- If Discord may have accepted a publish request, do not blindly post again. The update flow should recover only a bot-owned message in the configured channel with this panel’s controls; otherwise inspect the channel before taking another action.
