# Appearance request budget

Appearance now gets sender webhook choices from its own authorized workspace request. A cold visit previously loaded both Appearance and the entire Embed Studio workspace just to populate that select. It now loads only Appearance: no unrelated templates, scheduled publications, media archives, channel discovery, or extra Discord authorization for Studio.

The existing server authority check is unchanged. The choice list contains only the stored ID and display name for the authorized server. It never reads webhook credentials and does not call Discord to populate the select. The source remains the same saved webhook list; the change does not edit or send a message.

Verify with `npm test -- tests/embed-studio-dashboard-leave.test.tsx` and the **supports Embed Studio CRUD** Worker-runtime test. Those checks cover the cold route, skipped Studio request, same-server choices, absence of webhook credentials, and denied cross-server access. This is a verified request-count reduction, not a prediction of account spending.
