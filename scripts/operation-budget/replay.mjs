#!/usr/bin/env node
import { runScenario, scenarioNames } from './harness.mjs';

const requested = process.argv.slice(2);
const names = requested.length ? requested : scenarioNames;

try {
  const reports = [];
  for (const name of names) {
    reports.push(await runScenario(name));
  }
  console.log(JSON.stringify(reports, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
