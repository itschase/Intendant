---
name: intendant-pr-ci
description: Triage an Intendant PR review thread, failed check, or build log while keeping review evidence and writes separate.
---

# Pull requests and CI

Identify the exact current branch, base, head, and failing check. Inspect linked logs read-only and distinguish GitHub Actions from Cloudflare build checks; do not add or assume an Actions workflow. Cite the failing command and smallest useful excerpt, then reproduce with the project command or fixture. For review threads, read surrounding code and prior decisions. Record accepted, already addressed, disputed (with evidence), and blocked.

Do not bundle unrelated cleanup into a CI fix. Verify the specific failure plus proportional impact; distinguish local build, remote check and deployed behavior. A request to inspect or prepare changes is not permission to post review comments, resolve threads, merge, or deploy. See the [branch workflow](../../../docs/branch-workflow.md) for publication.
