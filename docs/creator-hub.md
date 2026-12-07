# Creator Hub

Creator Hub is a server-scoped editor for one Discord message with up to four social accounts. Order the accounts and up to three curated posts per account separately. Each account has a platform label, @handle, accent, optional profile link, and caption. Posts have their own title, optional caption, and link-button label.

Use the desktop/mobile Discord preview, save the hub, then **Copy to Embed Studio** for channel, sender, and publication controls. The copy is an unpublished Components V2 template, independent of the hub; editing one does not change the other or a message already posted. To replace an existing post, use Embed Studio's existing publication controls; Creator Hub does not post or refresh a message automatically.

Post links are entered by an operator. There is no platform verification, scheduled refresh, polling, new provider, or new Durable Object. The editor requests its guild's single row when opened; updates use an optimistic version and do not refresh Discord or any social site. Fixture editing stays in memory and cannot publish.

Release: apply additive D1 migration 0023 before serving the new route. Previous Worker versions ignore the new table; a rollback should retain it. Saving is scoped to the server and requires the existing live guild authorization, same origin, and CSRF checks. Publishing via Embed Studio uses its separate channel access and bot permission checks.
