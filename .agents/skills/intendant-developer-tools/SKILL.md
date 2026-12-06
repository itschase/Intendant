---
name: intendant-developer-tools
description: Design a narrow Intendant developer CLI, fixture generator, or verification script with a safe local default.
---

# Developer tools

Before adding a CLI, check existing npm scripts and fixtures. Prefer a small local command with explicit input, deterministic output, documented exit codes and a useful error. Support dry-run by default if it can affect anything beyond fixture files. Validate paths, use a disposable directory when needed, and keep research caches and scratch outputs out of the repo.

Test with small synthetic samples, invalid input, and repeated execution. Avoid toolchain churn, global installs, Shell credential dumps and automatic publishing. Add a script only if future runs are measurably cheaper or less error-prone than a documented command. Preserve the project's existing language and lockfile when possible.
