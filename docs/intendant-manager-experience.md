# Intendant manager experience

## Findings, audit activity, and notifications

The Issues view shows the selected server's current diagnostic findings. Each finding explains what Intendant observed, why it matters, and what the manager can do. The header bell counts findings on that server. Audit Activity remains the record of checks and actions the app captured.

1. **Save issue history.** Give each finding a stable identity scoped to the server, rule, and target. Record first seen, most recent verification, severity, evidence, and a suggested fix. Open, acknowledge, resolve, and reopen issues on distinct events. A failed or partial check keeps the last verified evidence and marks it stale. Confirm scope and access before marking an issue resolved.
2. **Connect findings to the audit trail.** An owner should be able to see when a check ran, who initiated it, what it found, and what happened after someone acted. Distinguish Intendant actions from Discord-native audit entries. Native entries have separate permission and retention rules. [Discord audit log](https://docs.discord.com/developers/resources/audit-log)
3. **Send the first manager digest.** Allow authorized managers to opt in a verified staff channel, send a test, select severity and frequency, and review delivery history. Use compact summaries with links to the authorized dashboard view. Recheck channel access and the subscription before sending. Keep mentions off by default and allow explicitly configured roles only. Rate-limit sends, deduplicate events, and reconcile uncertain delivery before another attempt. [Discord Create Message](https://docs.discord.com/developers/resources/message#create-message)
4. **Add urgent and personal notifications.** Notify on verified changes such as loss of Administrator or role placement falling below the approved level. Keep unavailable checks separate from confirmed failures. Add quiet hours, snooze, per-user subscriptions, and optionally opted-in DMs. Show delivery states and offer staff-channel or in-app alternatives when delivery fails. Never send confidential evidence or member data to an unverified audience.
5. **Make fixes reviewable.** Open the right settings, show the expected effect and required authority, and offer a recheck. Where the Discord API supports a change, preview the exact action for authorized confirmation, audit it, then verify the result against Discord. Start with read-only guidance for high-impact cases.

## Server identity and members

- **Server header and switcher.** Show live icons, supported server banners and splashes, and useful initials and neutral background fallbacks. Use compact preview cards for fast switching, and keep the selected server apparent on mobile. Current server icons use Discord's CDN with a shadcn/ui Avatar fallback. [Discord guild fields](https://docs.discord.com/developers/resources/guild#guild-object) · [Discord image formats](https://docs.discord.com/developers/reference#image-formatting)
- **Member directory and profile drawer.** Design for server-specific display names, member/global avatars, banners where available, role badges, and links to authorized audit entries. Provide search, filters, pagination, and partial-coverage states. Verify the data returned by each endpoint before exposing fields. Full member enumeration depends on the relevant Discord privileged intent. Keep presence, biography and effects out of live views until a supported data source has been verified. [Discord guild member object and endpoints](https://docs.discord.com/developers/resources/guild#guild-member-object) · [Discord user fields](https://docs.discord.com/developers/resources/user#user-object)
- **Native decorations and Intendant styling.** Render documented Discord avatar decorations only when their assets are available. Keep dashboard backgrounds, avatar frames, and Intendant-owned profile effects visibly separate from Discord account settings. Offer live preview, static fallbacks, reduced motion, keyboard access, and explicit save/reset for customizations. Treat controls that write Discord-owned data as distinct actions governed by the relevant endpoint and permissions. [Discord avatar decoration data](https://docs.discord.com/developers/resources/user#avatar-decoration-data-object)

## shadcn/ui component plan

| Workflow | Components to consider |
| --- | --- |
| Server switching and identity | Avatar, Avatar Group, Combobox, Command, Dropdown Menu, Sidebar |
| Issues and audit | Alert, Badge, Card, Data Table, Sheet, Tabs, Skeleton, Empty, Tooltip |
| Notifications and preferences | Field, Select, Switch, Checkbox, Calendar, Dialog, Alert Dialog, Sonner plus persistent feedback |
| Media and appearance | Aspect Ratio, Card, Dialog, Slider, Radio Group, Tabs, accessible file inputs and previews |
| Member navigation | Data Table, Combobox, Pagination, Avatar, Badge, Sheet, Separator |

Install editable components via the shadcn CLI when a workflow needs them. Design desktop and mobile around the same data and actions. Test the keyboard path, focus restoration, color contrast, error feedback, and reduced-motion and missing-media fallbacks. [shadcn/ui component catalog](https://ui.shadcn.com/docs/components)
