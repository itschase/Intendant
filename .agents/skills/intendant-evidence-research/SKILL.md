---
name: intendant-evidence-research
description: Compare candidate products or public repos for Intendant, verify pinned implementation facts, and turn findings into scoped acceptance tests.
---

# Intendant evidence research

Separate public product claims, search results, fetched source, manually verified behavior, code in Intendant, and observed live behavior. For an implementation claim keep a repository, commit, path and line range. Show what the cited lines do not establish. Confirm the current Intendant source before labeling a feature missing or proposing a duplicate.

For each candidate pattern state prerequisites, state ownership, permissions, failure/recovery, project fit and one concrete acceptance check. Favor useful comparisons across implementations over repeating candidate counts. Record discovered/inspected/verified counts separately; GitHub search is capped and not a census. Keep logs, private IDs, credentials, and unnecessary source copies out of the public report.

Evaluate license, maintenance, runtime/cost fit and capability boundaries before reuse. Prefer reimplementing a useful pattern when licensing or runtime fit is unclear. Do not run third-party bot code or bundle plugins, hooks or externally hosted actions merely for research. Use the existing documented project release and test conventions for any recommendations.
