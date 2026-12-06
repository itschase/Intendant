# Offline Intendant Operation-Budget Replay Harness

The offline operation-budget replay harness provides a deterministic simulation of delivery queues, retries, and budget limitations without making network calls or using production credentials.

## Scenarios

- **Idle**: Periodic scheduled checks advancing the simulated clock without generating rate limits or errors.
- **Burst**: Rapid event bursts that trigger bucketed rate limitations when exceeding single-window maximums.
- **Duplicates**: Replayed event payload streams containing duplicate event identifiers. Unique event processing occurs once.
- **Outage & Recovery**: Temporary delivery failure periods where events record outage status until recovery timestamps.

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
