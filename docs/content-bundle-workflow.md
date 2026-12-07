# Content Bundle workflow

Use one Content Bundle when the same launch, event, or clip has several platform links. Give each link a useful label such as **Full video**, **Short clip**, or **Watch live**; designate the one members should open first.

## Assemble and send

1. Open **Content Bundles** in the server where you want to save the bundle. Start from a blank bundle or add a post from Creator Hub, an approved Creator Teams submission, or a Campaign Brief. A handoff fills a draft; it does not save or send anything. Opening another bundle or starting a blank one asks before discarding unsaved content.
2. Add two to six distinct content links and select the primary one. Move alternates earlier or later to change their order after the primary link. Use **Preview draft** to check the exact order and URLs without saving or selecting a channel. If a field blocks preview or save, correct the highlighted field. Then save the bundle.
3. Choose **Review send**, check the link order, and pick a writable Discord channel. No destination is inherited from a source post or another server.
4. Confirm the send. If confirmation is unknown, check the channel before resuming the same attempt. The saved bundle and the Discord message are separate records; deleting the bundle does not remove sent messages.

## Reuse the bundle in another server

In the source server, open **Blueprints**, choose **Content Bundle**, and export the saved bundle. Switch to the destination server and import and preview the JSON. Check the destination name and the exact URLs, including the primary link. The import creates a new version 1 bundle, with no channel selected and no send history. An identical existing bundle blocks the import; a shared title with different content does not overwrite anything.

Open the destination **Content Bundles** workspace to edit or send the imported copy. Changes in either server do not affect the other.

Portable files are intended for publicly shareable content. Keep unknown links with required private access or secret-bearing tokens out of exports. No provider lookups, polling, or recurring Cloudflare work runs during export or preview.
