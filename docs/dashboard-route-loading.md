# Dashboard route loading

The dashboard loads Embed Studio and Social Alerts when the operator opens them. Other routes no longer download those editors at startup. The sidebar stays visible while a feature loads; direct links and the Studio unsaved-draft guard still work. If an editor chunk cannot load, the workspace offers a manual page refresh and leaves the sidebar usable.

Same lockfiles, Windows checkout, Node/Vite production build, HTML entry script:

| Build | Initial dashboard JS | Node gzip |
| --- | ---: | ---: |
| Feature wave baseline | 984,954 bytes | 263,257 bytes |
| Routes loaded when opened | 809,630 bytes | 219,892 bytes |

That is 43,365 fewer gzip bytes (16.5%) on initial load, not a measured latency or Cloudflare-usage reduction. The first visit to either editor fetches its separate chunk. No extra API requests, Cloudflare configuration, or Discord operations are introduced.

Run `npm test -- tests/embed-studio-dashboard-leave.test.tsx`, then `npm run build`. In the fixture dashboard, open Embed Studio or Social Alerts from the sidebar and by its direct URL. Confirm an unsaved Studio draft still prompts before leaving. Compare the generated script linked from `dist/client/index.html` with the baseline build.
