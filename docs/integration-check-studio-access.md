# Integration verification: Studio drafts, announcement access, and role audit

Status: candidate only. Not merged to production or deployed.

## Source and scope

Production base: `fa88fc6b50d5157faa37d75238eb83f9f108fd88`; before this run Cloudflare reported Worker `0503733c-7679-4920-a2e3-4c321917538d` serving 100% of traffic. Integrated source: `6a64689ffb6919391015ad935a83175665818572`. All three feature refs remain separate.

| Branch and tip | Operator change |
| --- | --- |
| `announcements` · `b63097c` | Close the editor and receipt history after definitive owner or session denial; verify access again before loading either. Temporary failures do not imply lost authority. |
| `embed-studio` · `f666ffd` (includes `2664bcb`) | Find unsaved drafts even while filters hide their templates. Leaving through the dashboard prompts before discarding local edits; saving is still required to keep an edit. |
| `roles-audit` · `746f6af` | Show named permissions granted or removed in supported historical Discord role updates. This is not a calculation of current or effective permissions. |

No new database migration, dependency, deployment configuration, Guild Gateway code, provider permission, retention rule, or production ticket feature. No live Discord posts, moderation, role changes, or server configuration writes were performed.

## Verification

- `npm test -- --maxWorkers=6 --reporter=dot`: 397 tests across 81 files passed on the integrated runtime.
- `git diff --check`, `npm run lint` (three existing warnings), `npm run typecheck`, `npm run build` (existing bundle size advisory) and `npm run build:community-gateway` passed.
- Browser fixture, Alder Community: in Embed Studio, edit **Message content above embeds**, select **Overview**, choose **Keep editing**, and verify the edit and focus are retained. Reopen the warning and choose **Leave and discard edits**; Overview loads and focus moves to main content.
- Browser fixture: under **Activity → Discord native audit**, a **Role updated** row shows **Granted: Manage Threads** and **Removed: Manage Messages**. In **Announcements**, turn on the fixture's **Access denied** state; the dashboard replaces the editor and history with a denial. This fixture tests the outer dashboard boundary; the targeted API denial or retry paths are tested separately with mocks.
- Production build assets contain the new Studio warning, role audit change labels, and the announcement access retry. Sample ticket, case-preview and fixture-persona labels are absent. These are local assets, not a deployed smoke test.

## Release and remaining checks

Recheck the remote base and candidate SHA before creating a production PR. Use the existing production deployment and verify its provider check plus Worker traffic and the newly served assets separately. Maintain the existing Discord activation boundary. No actual Discord announcement receipt, real account access denial, or real audit entry was verified in this integration pass.
