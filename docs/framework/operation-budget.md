# Offline Intendant Operation-Budget Replay Harness

The offline operation-budget replay harness provides a deterministic simulation of delivery queues, retries, and budget limitations without making network calls or using production credentials.

## Scenarios

- **Idle**: Periodic scheduled checks advancing the simulated clock without generating rate limits or errors.
- **Idle gap**: Pure elapsed wall time with no scheduled events. Asserted to produce zero adapter calls, requests, modeled rows, retries, backlog, and modeled duration. Kept explicitly separate from the scheduled polling comparator.
- **Burst**: Rapid event bursts that trigger bucketed rate limitations when exceeding single-window maximums.
- **Duplicates**: Replayed event payload streams containing duplicate event identifiers. Unique event processing occurs once.
- **Outage & Recovery**: Temporary delivery failure periods where events record outage status until recovery timestamps.
- **Fairness / Backpressure**: A noisy synthetic server is burst-fed against a per-server quota; an unrelated quiet server must still be able to apply its work in the same window, proving one server cannot starve another.
- **Order Independence**: The same fixture events supplied in different scheduling orders must produce identical per-server and global outcomes.
- **Cross-Server Duplicates**: Duplicate event IDs that appear under different server scopes are treated as distinct work, not duplicates.
- **Skewed Burst**: A heavy server is backpressured to its per-server quota while a light server in the same window remains unaffected.

## Metrics & Assumptions

All modeled metrics (`modeledRows`, `cfDurationMs`, `modeledEstimateUsd`) are deterministic *simulation assumptions* used to size a replay locally. They are **not** current Cloudflare pricing, production telemetry, or an invoice projection. The constants baked into the harness (50ms wall time per request, $0.15/1M requests, $12.50/1M GB-s at a 128MB baseline) are illustrative placeholders and must not be read as real cost or duration figures.

- `cfDurationMs` is a simulated Durable Object wall-time assumption.
- `modeledEstimateUsd` is a derived cost estimate under the above assumptions.

### Per-server metrics

Every global counter is mirrored into `counts.perServer[<serverId>]`, so quota pressure, backlog and recovery transitions are measured **separately per server**. A noisy server's rate-limited work is charged only to that server's counters; an unrelated server's outcomes are read from its own entry. Events without an explicit `serverId` fall back to a single `default` server, preserving the legacy single-scope behavior.

### Simulation vs. measured usage

The harness reports only simulated, assumption-driven figures. Nothing it prints is measured Cloudflare usage: no Durable Object duration meter, request meter, or billing data is read or implied. To correlate a replay with real usage, treat its modeled values as hypotheses and compare them against a separate, operator-collected measurement of the deployed class — they are deliberately not interchangeable.

## Budget Limits & Failures

The replay harness caps total unique operation attempts per run (`maxOperations`).
When non-duplicate operations exceed this threshold, execution halts with a deterministic error:

```
OperationBudgetExceeded: operation budget exceeded: <limit>
```

No network dependencies, third-party adapters, or external APIs are used.

## CLI Usage

```bash
node scripts/operation-budget/replay.mjs
```

Specific scenarios can be requested by passing arguments:

```bash
node scripts/operation-budget/replay.mjs burst outage-recovery
```

### JSON mode

`--json` suppresses the human-readable block and emits a single, valid JSON document to stdout. On a budget failure it emits a JSON error object and exits nonzero.

```bash
node scripts/operation-budget/replay.mjs --json
```

### Exposing the cap

The per-run cap is configurable; a deliberately exceeded cap exits nonzero with a clear error on stderr:

```bash
node scripts/operation-budget/replay.mjs --max-operations=1 burst
```

