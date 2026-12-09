// Offline selection only: does not load instructions, call APIs or execute a skill.
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const rules = JSON.parse(readFileSync(new URL('./agent-skill-routes.json', import.meta.url), 'utf8'));
const base = 'intendant-agent-execution';
export function routeAssignment(task, max = 4) {
  const words = ' ' + String(task).normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
  const active = rules.map(rule => ({ ...rule, score: rule.match.reduce((n, term) => n + Number(words.includes(' ' + term + ' ')), 0) }))
    .filter(rule => rule.score).sort((a, b) => b.score - a.score);
  const skills = [...new Set([base, ...active.map(rule => rule.skills[0]), ...active.flatMap(rule => rule.skills.slice(1))])]
    .slice(0, Math.max(1, Math.min(6, max)));
  return { matches: active.map(({id}) => id), skills: skills.map(slug => '.agents/skills/' + slug + '/SKILL.md') };
}
export function validateRoutes() {
  const seen = new Set();
  for (const { id, match, skills } of rules) {
    if (seen.has(id) || !match.length || !skills.length) throw new Error('Invalid route: ' + id);
    seen.add(id);
  }
  for (const slug of new Set([base, ...rules.flatMap(rule => rule.skills)])) {
    if (!/^[a-z0-9-]+$/.test(slug) || !existsSync(new URL('../.agents/skills/' + slug + '/SKILL.md', import.meta.url))) {
      throw new Error('Missing skill: ' + slug);
    }
  }
  return { routes: seen.size, skills: new Set([base, ...rules.flatMap(rule => rule.skills)]).size };
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv[2] === '--check') console.log(JSON.stringify(validateRoutes()));
  else if (process.argv.length > 2) console.log(JSON.stringify(routeAssignment(process.argv.slice(2).join(' ')), null, 2));
  else { console.error('Usage: node scripts/agent-route.mjs "task description" | --check'); process.exitCode = 2; }
}
