# Browser smoke: Intendant dashboard

Use the fixture for visual and keyboard checks. It uses Alder and Birch sample servers and does not sign in, send a Discord message, or write to Cloudflare. Treat an exact WebP render or live delivery as unverified unless tested separately.

## Run

1. From the worktree, run `npm run dev -- --host 127.0.0.1 --port 4191 --strictPort`. If using a prepared Windows checkout, reuse trusted dependencies on D: rather than reinstalling them to a cache on C:. Put temporary files and screenshots on D: outside Git.
2. Open `http://127.0.0.1:4191/app/servers/100000000000000001/announcements` in a fresh connected Chromium tab. Confirm the fixture notice and Announcements heading before interacting.
3. Test 390×844, 768×1024, 1920×1080 and 2560×1440 CSS-pixel viewports. Use the browser viewport capability, or a tab-scoped DevTools device-metrics override if the browser capability applies to a different selected tab. Check the effective size in the audited tab before each capture, then clear the override. At each width, inspect the rendered hierarchy and sticky actions, and compare `document.documentElement.scrollWidth` with the viewport width. Screenshots may omit browser chrome and scrollbar gutters.
4. At phone width, open **Toggle Sidebar** using Enter. Initial focus should enter the drawer. Press Escape; focus should return to the header trigger. Repeat with the visible **Close** button and check its bounds against nearby header controls. Reopen and keyboard-activate **Overview**; the drawer should close and focus should land on the destination main content, not the document body.
5. Reopen the drawer and select Birch Workshop from the server picker using the keyboard. Confirm the URL and heading identify Birch and destination focus is restored. Check browser Back and Forward for the correct Alder/Birch routes and content. Open the operator menu with Enter; Escape should restore focus to its trigger. The fixture sign-out command must remain disabled.
6. On Announcements, edit Welcome with sample text. Move to Goodbye with the arrow key, verify its independent value, then return to Welcome and confirm the original draft remains. Toggle the optional banner; find the editable canvas, sample selection, zoom, and Save controls. Inspect the preview at phone and desktop sizes. Confirm a missing channel prevents saving. Do not press any live action on a production domain.
7. Save evidence in a D: folder outside Git. Log the checked branch, viewport, route, action, expected and actual result, and screenshot filename. Distinguish browser evidence from unit-test results. A visual spot check is not automated WCAG or visual regression coverage.

## First run (December 9, 2026)

Brave fixture, framework worktree based on `80660d5` with the sidebar focus fix applied. Screenshots were inspected on the connected browser and exported to D: outside Git. The test server, screenshot storage and capture transfer were loopback-only.

| Surface | Result | Screenshot |
| --- | --- | --- |
| Announcements at 390×844 | Event tabs, on/off state and channel choice fit without page overflow. Banner controls and preview also fit. | `mobile-announcements.jpg` |
| Mobile sidebar at 390×844 | Escape and Close return focus to the header trigger. The Close control occupies its own space. Overview and server selection close the drawer and focus main content. | `mobile-open-sidebar.jpg` |
| Announcements at 768×1024 | Header, tabs and editor stay within the document width. | `tablet-announcements.jpg` |
| Announcement banner at 1920×1080 | Canvas controls and example preview are side by side. Preview is clearly labeled as simulated. | `desktop-banner.jpg` |
| Announcements at 2560×1440 | No page-level horizontal overflow. | `xl-announcements.jpg` |

Before the sidebar fix, entering Overview or switching from Alder to Birch closed the drawer but left keyboard focus at the document body. Both now land on `#main-content`. Browser Back and Forward restored the expected routes; the account menu returned focus to its trigger on Escape. Event tab arrow keys switched to Goodbye, and returning to Welcome preserved independent unsaved text. No real channel delivery, exact WebP, production permission changes, or automated contrast scan was verified.
