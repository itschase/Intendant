#!/usr/bin/env node
import { runScenario, scenarioNames, parseMaxOperations } from './harness.mjs';

const args = process.argv.slice(2);
const isJson = args.includes('--json');
const maxOpsArg = args.find(arg => arg.startsWith('--max-operations='));

let maxOperations;
try {
  maxOperations = parseMaxOperations(maxOpsArg ? maxOpsArg.split('=')[1] : undefined);
} catch (error) {
  // Reject malformed, non-positive, or unsafe budgets before any scenario work begins.
  if (isJson) {
    process.stdout.write(JSON.stringify({ error: error.message }, null, 2) + '\n');
  } else {
    console.error(error.message);
  }
  process.exit(2);
}

const requested = args.filter(arg => !arg.startsWith('--'));
const names = requested.length ? requested : scenarioNames;

try {
  const reports = [];
  for (const name of names) {
    const report = await runScenario(name, { maxOperations });
    reports.push(report);

    if (!isJson) {
      console.log(`Scenario: ${name}`);
      console.log(`  Requests:   ${report.counts.requests}`);
      console.log(`  Applied:    ${report.counts.applied}`);
      console.log(`  Retries:    ${report.counts.retries}`);
      console.log(`  Backlog:    ${report.counts.backlog}`);
      console.log(`  Duplicates: ${report.counts.duplicates}`);
      console.log(`  Rows:       ${report.counts.modeledRows} (assumed)`);
      console.log(`  Duration:   ${report.counts.cfDurationMs}ms (simulated assumption)`);
      console.log(`  Estimate:   $${report.counts.modeledEstimateUsd.toFixed(8)} (pricing assumption)`);
      if (report.counts.rateLimited) console.log(`  Rate Limit: ${report.counts.rateLimited}`);
      if (report.counts.outages)     console.log(`  Outages:    ${report.counts.outages}`);
      
      for (const [serverId, s] of Object.entries(report.counts.perServer)) {
        console.log(`  Server: ${serverId}`);
        console.log(`    Applied: ${s.applied}, Backlog: ${s.backlog}`);
      }
      console.log('');
    }
  }

  if (isJson) {
    process.stdout.write(JSON.stringify(reports, null, 2) + '\n');
  }
} catch (error) {
  if (isJson) {
    process.stdout.write(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }, null, 2) + '\n');
  } else {
    console.error(error instanceof Error ? error.message : String(error));
  }
  process.exit(1);
}
