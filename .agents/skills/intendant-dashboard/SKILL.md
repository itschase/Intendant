---
name: intendant-dashboard
description: Change or verify Intendant dashboard workflows, including navigation, Announcements and editor previews, shadcn controls, accessibility and mobile fixture testing.
---

# Intendant dashboard

Read [interface conventions](../../../docs/interface-conventions.md). Inspect the closest existing control in `src/components/ui`, the navigation in `src/lib/routing.ts` and `src/components/AppSidebar.tsx`, and the adapter boundary before adding UI. If installed, use the shadcn skill to look up the current component API. Existing primitives and tokens set the design; a repository check does not require running a registry installer. Load Figma design-to-code guidance only when a task supplies the actual design and authorizes access.

For Announcements, follow both a dashboard click and the direct guild URL. Keep event drafts independent, distinguish sample and exact previews, and verify which operations persist through a reload. The fixture adapter may reset in-memory state on refresh. Use the persistence tests for saved settings and the browser for route and rendering behavior. Exercise the applicable denied, unavailable, or bot-absent fixture in addition to the normal path. Check keyboard focus, selection and labeled controls at desktop and narrow widths.

Run `npm run dev -- --host 127.0.0.1 --port 3000 --strictPort` and use only the fixture origin. Confirm the fixture banner. Use an already available browser or reviewed Playwright runner. Inspect browser errors and unintended off-origin requests if the tool exposes them. For Announcements, run `npm test -- tests/announcements-ui.test.tsx tests/announcement-preview-lifecycle.test.tsx`. For performance work, record a before/after measurement on the same fixture and viewport and distinguish development/HMR costs from production build evidence.
