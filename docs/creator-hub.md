# Creator Hub

Creator Hub is a server-scoped editor for one Discord message with up to four social accounts. Order the accounts and up to three curated posts per account separately. Each account has a platform label, @handle, accent, optional profile link, and caption. Posts have their own title, optional caption, and link-button label.

Use the desktop/mobile Discord preview, save the hub, then choose **Publish to Discord** and enter the Discord text channel ID. Sending creates a new message and returns a Discord link. Repeating the same saved version and channel uses the same send key rather than creating a duplicate. Changing the hub does not edit an existing post.

Use **Copy to Embed Studio** instead when you want its channel picker, sender controls, or a reusable template. The copy is an unpublished Components V2 draft, independent of the hub; changing either does not change the other.

Post links are entered by an operator. There is no platform verification, scheduled refresh, polling, new provider, or new Durable Object. The editor requests its guild's single row when opened; updates use an optimistic version and do not refresh Discord or any social site. Fixture editing stays in memory and cannot publish.

Release: apply additive D1 migration 0023 before serving the new route. Previous Worker versions ignore the new table; a rollback should retain it. Saving is scoped to the server and requires the existing live guild authorization, same origin, and CSRF checks. Sending reuses the standalone publisher's live channel, bot permission, and idempotency checks.
