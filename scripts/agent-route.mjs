// Offline selection only: does not load instructions, call APIs or execute a skill.
import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const rules = JSON.parse(readFileSync(new URL('./agent-skill-routes.json', import.meta.url), 'utf8'));
const base = 'intendant-agent-execution';
const skillRoot = new URL('../.agents/skills/', import.meta.url);
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const phrase = value => String(value).normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export function routeAssignment(task, max = 4) {
  const words = ' ' + phrase(task) + ' ';
  const active = rules.map(rule => ({ ...rule, score: rule.match.reduce((n, term) => n + Number(words.includes(' ' + term + ' ')), 0) }))
    .filter(rule => rule.score).sort((a, b) => b.score - a.score);
  const skills = [...new Set([base, ...active.map(rule => rule.skills[0]), ...active.flatMap(rule => rule.skills.slice(1))])]
    .slice(0, Math.max(1, Math.min(6, max)));
  return { matches: active.map(({id}) => id), skills: skills.map(slug => '.agents/skills/' + slug + '/SKILL.md') };
}
export function validateRegistry(routeRules, loadSkills) {
  if(!Array.isArray(routeRules)||!routeRules.length)throw new Error('No skill routes configured.');
  const seen = new Set();
  const installed = loadSkills();
  for (const [slug, source] of installed) {
    const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source)?.[1] ?? '';
    const name = /^name:[ \t]*([^\r\n]+)$/m.exec(header)?.[1]?.trim();
    const description = /^description:[ \t]*([^\r\n]+)$/m.exec(header)?.[1]?.trim();
    if (!slugPattern.test(slug) || name !== slug || !description || description.length > 1024) throw new Error('Invalid skill metadata: ' + slug);
  }
  const referenced = new Set([base]);
  for (const { id, match, skills } of routeRules) {
    if (typeof id !== 'string' || !slugPattern.test(id) || seen.has(id) || !Array.isArray(match) || !match.length ||
        !Array.isArray(skills) || !skills.length || new Set(match).size !== match.length || new Set(skills).size !== skills.length ||
        match.some(term => typeof term !== 'string' || !term || phrase(term) !== term)) throw new Error('Invalid route: ' + id);
    seen.add(id);
    for (const slug of skills) referenced.add(slug);
  }
  for (const slug of referenced) if (!installed.has(slug)) throw new Error('Missing skill: ' + slug);
  return { routes: seen.size, skills: referenced.size, installed: installed.size };
}
export function validateRoutes() {
  return validateRegistry(rules, () => new Map(readdirSync(skillRoot,{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry => {
    const index = new URL(entry.name + '/SKILL.md', skillRoot);
    return [entry.name, readFileSync(index, 'utf8')];
  })));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv[2] === '--check') console.log(JSON.stringify(validateRoutes()));
  else if (process.argv.length > 2) console.log(JSON.stringify(routeAssignment(process.argv.slice(2).join(' ')), null, 2));
  else { console.error('Usage: node scripts/agent-route.mjs "task description" | --check'); process.exitCode = 2; }
}
