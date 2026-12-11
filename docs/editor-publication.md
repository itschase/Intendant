# Publish public pages

## From the editor

**Publish page** saves the current draft and prepares only that page. Unpublished edits to other pages and global layout, navigation, or redirects are not included. The editor stages the same package on both Pages sites, checks the previews, promotes it, and verifies both public sites before updating Intendant’s live pointer.

If the browser is closed or Pages needs more time, reopen the editor and choose **Resume publication**. An unconfirmed provider write can require manual reconciliation. Never remove a pending journal or retry another release until the reported provider deployments have been verified.

While the direct publisher is not connected, choose **Prepare page release**, download its archive, and promote that exact package to both configured hosts using the operator workflow. **Verify and activate** then verifies the already deployed package; it does not upload anything.

The **Service administrator public card** is saved separately under Site access. Saving it updates Intendant’s live site without publishing page drafts. Standalone static sites retain the card from their verified snapshot, including during outages.

## Deployment setup

1. Apply the additive `0043_site_editor_publication.sql` to the Intendant database. Keep the existing verified live release and distinct, standard `*.pages.dev` targets.
2. Deploy `wrangler.site-publisher.jsonc` as a separate Worker. Keep public routes, `workers.dev` and preview URLs disabled. Configure `PAGES_ACCOUNT_ID`, `PAGES_PRIMARY_PROJECT`, and `PAGES_FALLBACK_PROJECT` for the two Intendant Pages projects only.
3. Provision `PAGES_DEPLOY_TOKEN` **only on that isolated Worker**, with Pages Write in the intended account. Cloudflare scopes this credential to the account, not to individual Pages projects; the isolated Worker itself permits only the two configured project names. Do not put the token in the app Worker, the browser, Git, or build logs.
4. Add a service binding named `SITE_RELEASE_PUBLISHER` pointing to `intendant-site-publisher` in the Intendant app deployment configuration only after the isolated Worker exists. Persist the binding in the deployed Wrangler configuration so future builds keep it.
5. Visit `/api/admin/pages/publisher` while logged in as the owner. It checks both current Pages deployments against the active release without uploading or changing anything. Use synthetic Pages projects for first live transport verification, including staging, production promotion, and rollback. On production, confirm the last verified release manifest on both hosts before attempting a real page change.
