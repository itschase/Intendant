---
name: intendant-d1
description: Design or verify Intendant D1 migrations, deployment compatibility, backfills, tenant-scoped data access and SQLite query plans.
---

# Intendant D1 data changes

Check ordered SQL in `migrations/`, the existing schema and all affected Worker readers/writers. Keep deployed migrations immutable. Prefer additive changes when old and new Worker versions need to coexist. State the oldest supported schema, the minimum required schema for the new Worker, overlap behavior during rollout, and recovery path. Worker rollback leaves D1 schema and data in place.

After reviewing the bindings in `wrangler.jsonc`, apply the full migration chain with `npm run db:migrate:local -- --persist-to <disposable-directory>`. Run `npm test -- tests/community-upgrade.test.ts` for the existing 0005 preservation fixture. When a change targets another deployed schema boundary, test that upgrade too with synthetic rows. Check representative old rows and relationships, tenant isolation, defaults, and rerun behavior before treating a backfill as ready. A clean install alone gives no evidence about existing data.

For query tuning, run SQLite `EXPLAIN QUERY PLAN` on a representative tenant-bound statement with realistic fixture cardinality. Compare scans, index use and sort operations before changing the index. Check read gain against write overhead. D1 uses SQLite syntax and limits. Use Cloudflare's [migration reference](https://developers.cloudflare.com/d1/reference/migrations/) and [index guidance](https://developers.cloudflare.com/d1/best-practices/use-indexes/) for engine-specific behavior. Follow the production flow in the [README](../../../README.md) when separately authorized.
