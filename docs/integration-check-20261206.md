# December 6 integration check

**Status:** Local compatibility check only. Not merged to `main` or deployed.

The comparison started from production source `ac5fc06f40cc4e42080cb7f1dd52183e24dbdc45`. The 27 feature commits merged without Git conflicts. The tested source before this evidence note is `59c57b9443102fea32419ec21c1109db98009afd`.

| Lane | Checked tip | Commits |
| --- | --- | ---: |
| [Announcements](https://github.com/itschase/Intendant/tree/announcements) | `3d28d1a7b10fe00c5de38902a489d6ce5f1ea611` | 11 |
| [Embed Studio](https://github.com/itschase/Intendant/tree/embed-studio) | `c78758de57d15c43d6e4b2b4c895a326b16ca1f5` | 12 |
| [Roles & Audit](https://github.com/itschase/Intendant/tree/roles-audit) | `72bec9351a41b4a9a3bbffba5397e5e322a3ed50` | 4 |

## Verification

- All 364 tests across 78 files passed (`npm test -- --maxWorkers=6 --reporter=dot`). Typecheck, lint, client/Worker build, Gateway build and Git diff checks passed. Lint retained three existing warnings; Vite still reports a large client chunk. The built client did not contain the example ticket queue, case preview fixture marker or fixture notice.
- Alder Community fixture only: Announcements → Welcome → Review Welcome history opened the event-filtered history with the receipt lookup present; Embed Studio → Copy editor draft created an explicitly unpublished copy; Roles & Permissions → Review direct role changes opened the same guild’s Discord native audit with Direct role changes selected.
- A read-only metadata query against the configured D1 binding found the existing `announcement_deliveries_by_queued` index with the expected column order. It did not read delivery records. No schema, dependency lock, CI, or Worker config changes were included.
- The local fixture did not contact Discord. No deployment, production setting change, or live message, role, or moderation action was made.

## Handoff

When choosing an intentional release, confirm the exact commit set and re-run checks against the then-current `main` if a source or base changed. Verify the production build and the serving Worker version separately. Do not broaden guild scope or send live Discord smoke posts. The fixture ticket queue and case preview remain excluded from production.
