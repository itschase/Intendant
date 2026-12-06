# Intendant skill expansion: source audit

Audited December 6, 2026. This supplements [the original skill decisions](project-skills.md). The four articles are candidate lists, not installers or proof of safety. The fifth link is a pinned catalog; the review covers every entry in its named skills list and the preface’s orchestrator mention, not the repositories recursively linked from those pages.

## Installed as project files

| Skill | Pinned source | License |
|---|---|---|
| [create-plan](../.agents/skills/create-plan/SKILL.md) | [composio-community/awesome-codex-skills/create-plan](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/create-plan) | [Apache-2.0](../.agents/skills/create-plan/LICENSE.txt) |
| [frontend-design](../.agents/skills/frontend-design/SKILL.md) | [anthropics/skills/skills/frontend-design](https://github.com/anthropics/skills/tree/c82f95bc9d46711013adb11f692bcd915f559ce0/skills/frontend-design) | [Apache-2.0](../.agents/skills/frontend-design/LICENSE.txt) |
| [handoff](../.agents/skills/handoff/SKILL.md) | [mattpocock/skills/skills/productivity/handoff](https://github.com/mattpocock/skills/tree/f72828b1963140a33111a18bb3c4c64ebac305bc/skills/productivity/handoff) | [MIT](../.agents/skills/handoff/LICENSE) |
| [verification-before-completion](../.agents/skills/verification-before-completion/SKILL.md) | [obra/superpowers/skills/verification-before-completion](https://github.com/obra/superpowers/tree/22f0b463e7a5e579904dd6211a520321035526f7/skills/verification-before-completion) | [MIT](../.agents/skills/verification-before-completion/LICENSE) |
| [stop-slop](../.agents/skills/stop-slop/SKILL.md) | [hardikpandya/stop-slop/root](https://github.com/hardikpandya/stop-slop/tree/8da1f030185bdfe8471220585162991eaeb970e9) | [MIT](../.agents/skills/stop-slop/LICENSE) |

These five imports are instruction/reference files copied into the project, with their license notices. The other additions are original Intendant workflows rather than copied third-party packages. No global Codex settings, automated hooks, new npm dependencies, account connections, or production configuration were changed. The [pin and file manifest](project-skill-upstreams.json) uses SHA-256 of LF-normalized bytes.

## [Firecrawl](https://www.firecrawl.dev/blog/best-codex-skills)

| Candidate | Intendant disposition |
|---|---|
| Firecrawl CLI / web research | Use [intendant-evidence-research](../.agents/skills/intendant-evidence-research/SKILL.md). Use existing search rather than adding credentials or spending. |
| Grill Me | Use [intendant-architecture-review](../.agents/skills/intendant-architecture-review/SKILL.md). The upstream alias now delegates to a separate skill; the local version checks the repo first. |
| Handoff | Installed [handoff](../.agents/skills/handoff/SKILL.md). Keep sanitized temporary drafts out of Git. |
| CLI Creator | Use [intendant-developer-tools](../.agents/skills/intendant-developer-tools/SKILL.md). Prefer the existing CLI contract and no global installer. |
| Karpathy guidelines | Use [intendant-safe-refactor](../.agents/skills/intendant-safe-refactor/SKILL.md). Apply small diffs, stated assumptions, and testable goals. |
| gh-address-comments | Use [intendant-pr-ci](../.agents/skills/intendant-pr-ci/SKILL.md). |
| Yeet | Use [intendant-review-release](../.agents/skills/intendant-review-release/SKILL.md). Do not chain stage/commit/push/PR without the intended publication scope. |
| gh-fix-ci | Use [intendant-pr-ci](../.agents/skills/intendant-pr-ci/SKILL.md). |
| migrate-to-codex | Only for a separate harness migration; evaluate settings and permission scope via [intendant-skill-intake](../.agents/skills/intendant-skill-intake/SKILL.md). |
| Finishing a Development Branch | Use [intendant-review-release](../.agents/skills/intendant-review-release/SKILL.md) plus [verification-before-completion](../.agents/skills/verification-before-completion/SKILL.md). |
| MCP Builder | Use [intendant-integration-design](../.agents/skills/intendant-integration-design/SKILL.md). |

## [Composio article](https://composio.dev/content/top-codex-skills)

| Candidate | Intendant disposition |
|---|---|
| Composio CLI and skills | No multi-app connection added. Use [intendant-integration-design](../.agents/skills/intendant-integration-design/SKILL.md). |
| Impeccable | Available on the desktop; use for a scoped polish pass following [intendant-design-implementation](../.agents/skills/intendant-design-implementation/SKILL.md). No hook or global installer added. |
| Remotion / video | Adapt demo evidence through [intendant-evidence-visuals](../.agents/skills/intendant-evidence-visuals/SKILL.md); add video tooling only for a requested deliverable that needs it. |
| Frontend Design | Installed [frontend-design](../.agents/skills/frontend-design/SKILL.md); Intendant conventions remain binding. |
| Web App Testing | Use [intendant-browser-qa](../.agents/skills/intendant-browser-qa/SKILL.md). |
| Grill Me | Use [intendant-architecture-review](../.agents/skills/intendant-architecture-review/SKILL.md). |
| Handoff | Installed [handoff](../.agents/skills/handoff/SKILL.md). |
| Excalidraw / diagrams | Use [intendant-evidence-visuals](../.agents/skills/intendant-evidence-visuals/SKILL.md). Use an existing diagram tool or SVG; no new integration. |
| Frontend Slides | Use existing presentation tooling for a requested deck; not a dependency of the dashboard. |
| Record and Replay | Use [intendant-browser-qa](../.agents/skills/intendant-browser-qa/SKILL.md). Record redacted fixture steps and do not replay production mutations. |
| MCP Builder | Use [intendant-integration-design](../.agents/skills/intendant-integration-design/SKILL.md). |

## [Medium article](https://medium.com/@unicodeveloper/9-must-have-skills-for-codex-in-2026-b5124b375eec)

| Candidate | Intendant disposition |
|---|---|
| WarpGrep | Use repository reads, rg or Git search; no remote code index/API key added. |
| Valyu | Use [intendant-evidence-research](../.agents/skills/intendant-evidence-research/SKILL.md). Existing search and primary sources cover the current scope. |
| create-plan | Installed [create-plan](../.agents/skills/create-plan/SKILL.md). |
| gh-fix-ci | Use [intendant-pr-ci](../.agents/skills/intendant-pr-ci/SKILL.md). |
| gh-address-comments | Use [intendant-pr-ci](../.agents/skills/intendant-pr-ci/SKILL.md). |
| frontend-skill | Use Apache-licensed [frontend-design](../.agents/skills/frontend-design/SKILL.md) as implementation guidance, not another overlapping bundle. |
| stop-slop | Installed [stop-slop](../.agents/skills/stop-slop/SKILL.md) with its MIT license and three reference files. |
| Superpowers | Installed its standalone [verification-before-completion](../.agents/skills/verification-before-completion/SKILL.md); use [intendant-safe-refactor](../.agents/skills/intendant-safe-refactor/SKILL.md) and [intendant-incident-triage](../.agents/skills/intendant-incident-triage/SKILL.md) for relevant process ideas. No plugin, hooks or agent fan-out installed. |
| Codex Security | Use [intendant-worker-security](../.agents/skills/intendant-worker-security/SKILL.md) for defensive checks. Hosted scanning is not a project skill or a prerequisite. |

## [Zima article](https://shop.zimaspace.com/blogs/tech-ai-hub/top-10-codex-skills-every-ai-builder-should-install)

| Candidate | Intendant disposition |
|---|---|
| computer-use / Playwright Interactive | Use an existing browser surface behind [intendant-browser-qa](../.agents/skills/intendant-browser-qa/SKILL.md); do not install a second desktop automation package. |
| review-loop | Bound review to meaningful findings and applicable proof via [intendant-pr-ci](../.agents/skills/intendant-pr-ci/SKILL.md) and [verification-before-completion](../.agents/skills/verification-before-completion/SKILL.md). |
| product-photography | Use [intendant-evidence-visuals](../.agents/skills/intendant-evidence-visuals/SKILL.md). Use only approved assets and no automatic upload. |
| grill-me / domain-modeling | Use [intendant-architecture-review](../.agents/skills/intendant-architecture-review/SKILL.md). |
| hyperframes-audio | No audio or video-production dependency in Intendant; separate an explicit media deliverable. |
| prisma-client-api / Supabase | Not the project stack; use [intendant-d1](../.agents/skills/intendant-d1/SKILL.md) and SQLite query plans. |
| ai-research-explore | Use [intendant-evidence-research](../.agents/skills/intendant-evidence-research/SKILL.md). No AI research suite needed for current product source evidence. |
| lark-base / hatch-pet | Outside the application’s stack and not needed for development. |
| skill-creator | Already shipped with Codex. Use [intendant-skill-intake](../.agents/skills/intendant-skill-intake/SKILL.md). |
| gh-fix-ci / gh-address-comments | Use [intendant-pr-ci](../.agents/skills/intendant-pr-ci/SKILL.md). |
| security-best-practices | Use [intendant-worker-security](../.agents/skills/intendant-worker-security/SKILL.md). Use narrowly scoped defensive review. |
| Sentry | Use [intendant-incident-triage](../.agents/skills/intendant-incident-triage/SKILL.md). No monitoring account or data destination added. |
| Vercel Agent Skills | Use transferable React/a11y ideas in [intendant-performance](../.agents/skills/intendant-performance/SKILL.md); skip Next.js and Vercel deployment instructions. |
| Cloudflare Skills | Official Workers/Wrangler/Durable Objects and Web Perf skills are already available on the desktop. Use for matching work; [intendant-d1](../.agents/skills/intendant-d1/SKILL.md) supplies repo-specific checks. |
| n8n | No external workflow service yet. Use [intendant-integration-design](../.agents/skills/intendant-integration-design/SKILL.md). |

## [Awesome Codex Skills catalog](https://github.com/composio-community/awesome-codex-skills/blob/0930e1373789d2eda449039f7ac154b33031de89/README.md)

The links below preserve the catalog source; where a capability was adapted or excluded, this row is a fit decision, not approval to run that linked package.

| Catalog candidate | Intendant disposition |
|---|---|
| [Bernstein](https://github.com/chernistry/bernstein) | Do not add a full orchestration/hook suite. Use [intendant-review-release](../.agents/skills/intendant-review-release/SKILL.md). Keep review bounded. |
| [brooks-lint](https://github.com/hyhmrright/brooks-lint) | Use [intendant-safe-refactor](../.agents/skills/intendant-safe-refactor/SKILL.md). Do not run its external diff or hook workflow. |
| [bringyour-migration-auditor](https://github.com/unitedideas/bringyour-mcp/tree/main/skills/bringyour-migration-auditor) | Only for a requested agent-harness migration; use the read-only inventory from [intendant-skill-intake](../.agents/skills/intendant-skill-intake/SKILL.md). |
| [codebase-migrate](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/codebase-migrate) | Use [intendant-safe-refactor](../.agents/skills/intendant-safe-refactor/SKILL.md). No automated git-history collector or broad rewrite. |
| [codebase-recon](https://github.com/yujiachen-y/codebase-recon-skill) | Use [intendant-safe-refactor](../.agents/skills/intendant-safe-refactor/SKILL.md). No automated git-history collector or broad rewrite. |
| [create-plan](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/create-plan) | Installed [create-plan](../.agents/skills/create-plan/SKILL.md) from the pinned catalog entry. |
| [deploy-pipeline](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/deploy-pipeline) | Wrong deployment/storage stack. Use [intendant-review-release](../.agents/skills/intendant-review-release/SKILL.md). Do not replace Cloudflare. |
| [Emdash Skills](https://github.com/megabytespace/claude-skills) | Workers/D1 concepts useful; the Angular/Hono/Stripe bundle is a different architecture. Use [intendant-d1](../.agents/skills/intendant-d1/SKILL.md). Use official Cloudflare skills when a specific job needs them. |
| [gh-address-comments](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/gh-address-comments) | Use [intendant-pr-ci](../.agents/skills/intendant-pr-ci/SKILL.md). No Composio auto-fix, external comment write, or GitHub Actions assumption. |
| [gh-fix-ci](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/gh-fix-ci) | Use [intendant-pr-ci](../.agents/skills/intendant-pr-ci/SKILL.md). No Composio auto-fix, external comment write, or GitHub Actions assumption. |
| [mcp-builder](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/mcp-builder) | Use [intendant-integration-design](../.agents/skills/intendant-integration-design/SKILL.md). Reassess the full builder if an MCP server is actually planned. |
| [pr-review-ci-fix](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/pr-review-ci-fix) | Use [intendant-pr-ci](../.agents/skills/intendant-pr-ci/SKILL.md). No Composio auto-fix, external comment write, or GitHub Actions assumption. |
| [sentry-triage](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/sentry-triage) | Use [intendant-incident-triage](../.agents/skills/intendant-incident-triage/SKILL.md). Do not send telemetry or connect a service that is not configured. |
| [webapp-testing](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/webapp-testing) | Use [intendant-browser-qa](../.agents/skills/intendant-browser-qa/SKILL.md). Uses the existing fixture server and a browser already available. |
| [AuraKit](https://github.com/smorky850612/Aurakit) | Do not add a full orchestration/hook suite. Use [intendant-review-release](../.agents/skills/intendant-review-release/SKILL.md). Keep review bounded. |
| [Vibe-Skills](https://github.com/foryourhealth111-pixel/Vibe-Skills) | Do not add a full orchestration/hook suite. Use [intendant-review-release](../.agents/skills/intendant-review-release/SKILL.md). Keep review bounded. |
| [polywave](https://github.com/blackwell-systems/polywave-codex) | Do not add a full orchestration/hook suite. Use [intendant-review-release](../.agents/skills/intendant-review-release/SKILL.md). Keep review bounded. |
| [connect](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/connect) | Do not connect a multi-app gateway by default. Use [intendant-integration-design](../.agents/skills/intendant-integration-design/SKILL.md). Use the existing direct tool if one is needed. |
| [connect-apps](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/connect-apps) | Do not connect a multi-app gateway by default. Use [intendant-integration-design](../.agents/skills/intendant-integration-design/SKILL.md). Use the existing direct tool if one is needed. |
| [issue-triage](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/issue-triage) | Use [intendant-issue-triage](../.agents/skills/intendant-issue-triage/SKILL.md). Work from authorized reports; no customer data transfer. |
| [linear](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/linear) | Only when that tool is in scope and connected. Local research/backlog needs use [intendant-evidence-research](../.agents/skills/intendant-evidence-research/SKILL.md) or [intendant-issue-triage](../.agents/skills/intendant-issue-triage/SKILL.md). |
| [meeting-insights-analyzer](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/meeting-insights-analyzer) | Not a repo dependency. Use existing document/meeting tools only for an actual meeting with authorized material. |
| [meeting-notes-and-actions](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/meeting-notes-and-actions) | Not a repo dependency. Use existing document/meeting tools only for an actual meeting with authorized material. |
| [internal-comms](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/internal-comms) | Use [intendant-release-notes](../.agents/skills/intendant-release-notes/SKILL.md). No automatic publication or email. Changelog entry has no license file in the reviewed folder, so no verbatim copy. |
| [invoice-organizer](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/invoice-organizer) | Outside Intendant development; prefer a separate task if needed. |
| [notion-knowledge-capture](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/notion-knowledge-capture) | Only when that tool is in scope and connected. Local research/backlog needs use [intendant-evidence-research](../.agents/skills/intendant-evidence-research/SKILL.md) or [intendant-issue-triage](../.agents/skills/intendant-issue-triage/SKILL.md). |
| [notion-meeting-intelligence](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/notion-meeting-intelligence) | Only when that tool is in scope and connected. Local research/backlog needs use [intendant-evidence-research](../.agents/skills/intendant-evidence-research/SKILL.md) or [intendant-issue-triage](../.agents/skills/intendant-issue-triage/SKILL.md). |
| [notion-research-documentation](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/notion-research-documentation) | Only when that tool is in scope and connected. Local research/backlog needs use [intendant-evidence-research](../.agents/skills/intendant-evidence-research/SKILL.md) or [intendant-issue-triage](../.agents/skills/intendant-issue-triage/SKILL.md). |
| [notion-spec-to-implementation](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/notion-spec-to-implementation) | Only when that tool is in scope and connected. Local research/backlog needs use [intendant-evidence-research](../.agents/skills/intendant-evidence-research/SKILL.md) or [intendant-issue-triage](../.agents/skills/intendant-issue-triage/SKILL.md). |
| [support-ticket-triage](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/support-ticket-triage) | Use [intendant-issue-triage](../.agents/skills/intendant-issue-triage/SKILL.md). Work from authorized reports; no customer data transfer. |
| [file-organizer](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/file-organizer) | Use [intendant-developer-tools](../.agents/skills/intendant-developer-tools/SKILL.md). No generic automatic cleanup or file relocation. |
| [paperjsx](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/paperjsx) | Use existing document tools if an artifact is needed; do not add another MCP runtime to this project. |
| [skill-share](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/skill-share) | Use [intendant-skill-intake](../.agents/skills/intendant-skill-intake/SKILL.md). Reuse the built-in creator/installer for authorized changes; no duplicate bootstrapping. |
| [Taisly Agent Kit](https://github.com/taisly/agent) | Outside implementation QA; product demos use [intendant-evidence-visuals](../.agents/skills/intendant-evidence-visuals/SKILL.md) without automatic posting or downloading. |
| [codex-sms-verification](https://github.com/virtualsms-io/codex-sms-verification) | Not required; account verification belongs to the user and this project authenticates via Discord. |
| [email-draft-polish](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/email-draft-polish) | Use [intendant-release-notes](../.agents/skills/intendant-release-notes/SKILL.md). No automatic publication or email. Changelog entry has no license file in the reviewed folder, so no verbatim copy. |
| [changelog-generator](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/changelog-generator) | Use [intendant-release-notes](../.agents/skills/intendant-release-notes/SKILL.md). No automatic publication or email. Changelog entry has no license file in the reviewed folder, so no verbatim copy. |
| [content-research-writer](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/content-research-writer) | Use [intendant-evidence-research](../.agents/skills/intendant-evidence-research/SKILL.md). Keep cited release notes and draft copy separate. |
| [diasporic-intelligence](https://github.com/MinistaJazz/diasporic-intelligence) | Specialized lineage/attribution workflow; not part of Intendant. Keep existing attribution and rights rules. |
| [novel-writing](https://github.com/wgwtest/novel-writing) | Outside Intendant development; prefer a separate task if needed. |
| [tailored-resume-generator](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/tailored-resume-generator) | Outside Intendant development; prefer a separate task if needed. |
| [unslop](https://github.com/MohamedAbdallah-14/unslop) | Use [stop-slop](../.agents/skills/stop-slop/SKILL.md) when prose polish is requested instead of installing another CLI/MCP service. |
| [spreadsheet-formula-helper](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/spreadsheet-formula-helper) | Use spreadsheet tooling only for an actual audit workbook, not in product runtime. |
| [competitive-ads-extractor](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/competitive-ads-extractor) | Optional separate marketing work; no new tooling in the repo. Capability comparison stays in [intendant-evidence-research](../.agents/skills/intendant-evidence-research/SKILL.md). |
| [datadog-logs](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/datadog-logs) | Use [intendant-incident-triage](../.agents/skills/intendant-incident-triage/SKILL.md). Do not send telemetry or connect a service that is not configured. |
| [developer-growth-analysis](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/developer-growth-analysis) | Would require separate authorization for private Codex history; not needed to improve this repo. |
| [lead-research-assistant](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/lead-research-assistant) | Optional separate marketing work; no new tooling in the repo. Capability comparison stays in [intendant-evidence-research](../.agents/skills/intendant-evidence-research/SKILL.md). |
| [domain-name-brainstormer](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/domain-name-brainstormer) | Optional separate marketing work; no new tooling in the repo. Capability comparison stays in [intendant-evidence-research](../.agents/skills/intendant-evidence-research/SKILL.md). |
| [raffle-winner-picker](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/raffle-winner-picker) | Relevant only when designing the giveaway feature. Start with the auditable rules and fixtures in [intendant-architecture-review](../.agents/skills/intendant-architecture-review/SKILL.md); do not select/send a real winner in tooling setup. |
| [langsmith-fetch](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/langsmith-fetch) | No matching AI tracing, market-data, or news integration in Intendant. |
| [helium-mcp](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/helium-mcp) | No matching AI tracing, market-data, or news integration in Intendant. |
| [brand-guidelines](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/brand-guidelines) | Use [intendant-design-implementation](../.agents/skills/intendant-design-implementation/SKILL.md). Use Intendant branding, not borrowed visual tokens. |
| [agent-deep-links](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/agent-deep-links) | Use ordinary GitHub or app links by default; add a deep link only for a requested handoff with a known target. |
| [canvas-design](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/canvas-design) | Use [intendant-design-implementation](../.agents/skills/intendant-design-implementation/SKILL.md). Use Intendant branding, not borrowed visual tokens. |
| [image-enhancer](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/image-enhancer) | Use [intendant-banner-quality](../.agents/skills/intendant-banner-quality/SKILL.md). Do not replace exact rendered output with generated or upscaled artwork during verification. |
| [slack-gif-creator](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/slack-gif-creator) | Outside implementation QA; product demos use [intendant-evidence-visuals](../.agents/skills/intendant-evidence-visuals/SKILL.md) without automatic posting or downloading. |
| [theme-factory](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/theme-factory) | Use [intendant-design-implementation](../.agents/skills/intendant-design-implementation/SKILL.md). Use Intendant branding, not borrowed visual tokens. |
| [video-downloader](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/video-downloader) | Outside implementation QA; product demos use [intendant-evidence-visuals](../.agents/skills/intendant-evidence-visuals/SKILL.md) without automatic posting or downloading. |
| [template-skill](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/template-skill) | Use [intendant-skill-intake](../.agents/skills/intendant-skill-intake/SKILL.md). Reuse the built-in creator/installer for authorized changes; no duplicate bootstrapping. |
| [skill-installer](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/skill-installer) | Use [intendant-skill-intake](../.agents/skills/intendant-skill-intake/SKILL.md). Reuse the built-in creator/installer for authorized changes; no duplicate bootstrapping. |
| [skill-creator](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/skill-creator) | Use [intendant-skill-intake](../.agents/skills/intendant-skill-intake/SKILL.md). Reuse the built-in creator/installer for authorized changes; no duplicate bootstrapping. |
| [composio-skills](https://github.com/composio-community/awesome-codex-skills/tree/0930e1373789d2eda449039f7ac154b33031de89/composio-skills) | Do not connect a multi-app gateway by default. Use [intendant-integration-design](../.agents/skills/intendant-integration-design/SKILL.md). Use the existing direct tool if one is needed. |

## Maintainer checks

- From this repository, run `npm test -- tests/project-skills.test.ts` before publishing an update. It checks AGENTS links, local skill references, and pinned file digests.
- Read the exact source and license again before changing a pin. Do not auto-update third-party workflow text, or add queued jobs, scoped tokens, or external write access as an installation side effect.
