# Offline Intendant Operation-Budget Replay Harness

The offline operation-budget replay harness provides a deterministic simulation of delivery queues, retries, and budget limitations without making network calls or using production credentials.

## Scenarios

- **Idle**: Periodic scheduled checks advancing the simulated clock without generating rate limits or errors.
- **Idle gap**: Pure elapsed wall time with no scheduled events. Asserted to produce zero adapter calls, requests, modeled rows, retries, backlog, and modeled duration. Kept explicitly separate from the scheduled polling comparator.
- **Burst**: Rapid event bursts that trigger bucketed rate limitations when exceeding single-window maximums.
- **Duplicates**: Replayed event payload streams containing duplicate event identifiers. Unique event processing occurs once.
- **Outage & Recovery**: Temporary delivery failure periods where events record outage status until recovery timestamps.

## Metrics & Assumptions

All modeled metrics (`modeledRows`, `cfDurationMs`, `modeledEstimateUsd`) are deterministic *simulation assumptions* used to size a replay locally. They are **not** current Cloudflare pricing, production telemetry, or an invoice projection. The constants baked into the harness (50ms wall time per request, $0.15/1M requests, $12.50/1M GB-s at a 128MB baseline) are illustrative placeholders and must not be read as real cost or duration figures.

- `cfDurationMs` is a simulated Durable Object wall-time assumption.
- `modeledEstimateUsd` is a derived cost estimate under the above assumptions.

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

