#!/usr/bin/env node
import { runScenario, scenarioNames } from './harness.mjs';

const requested = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
const names = requested.length ? requested : scenarioNames;

try {
  const reports = [];
  for (const name of names) {
    const report = await runScenario(name);
    reports.push(report);

    console.log(`Scenario: ${name}`);
    console.log(`  Requests:   ${report.counts.requests}`);
    console.log(`  Applied:    ${report.counts.applied}`);
    console.log(`  Retries:    ${report.counts.retries}`);
    console.log(`  Backlog:    ${report.counts.backlog}`);
    console.log(`  Duplicates: ${report.counts.duplicates}`);
    console.log(`  Rows:       ${report.counts.modeledRows}`);
    console.log(`  Duration:   ${report.counts.cfDurationMs}ms (simulated CF)`);
    console.log(`  Estimate:   $${report.counts.modeledEstimateUsd.toFixed(8)}`);
    if (report.counts.rateLimited) console.log(`  Rate Limit: ${report.counts.rateLimited}`);
    if (report.counts.outages)     console.log(`  Outages:    ${report.counts.outages}`);
    console.log('');
  }

  if (process.stdout.isTTY || process.argv.includes('--json')) {
    console.log('--- JSON REPORT ---');
    console.log(JSON.stringify(reports, null, 2));
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
