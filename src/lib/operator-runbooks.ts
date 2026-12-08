export type RunbookDraft = { title: string; steps: string[] };
export type Runbook = RunbookDraft & { id: string; done: string[]; revision: number };

export const maxRunbooks = 10;
export const maxRunbookSteps = 12;
const idPattern = /^[a-z0-9-]{1,40}$/i;
const validLine = (value: unknown, limit: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= limit && value.trim() === value && !/[\r\n]/.test(value);

export const runbookTemplates: readonly RunbookDraft[] = [
  { title: 'Prepare a Discord post', steps: [
    'Check the destination channel', 'Preview the message and links', 'Review mentions before sending', 'Verify the posted message',
  ] },
  { title: 'Check announcement delivery', steps: [
    'Confirm the announcement is enabled', 'Verify access to the destination channel', 'Review the latest delivery result in Diagnostics',
  ] },
];

export function parseRunbookDraft(title: string, lines: string): RunbookDraft | string {
  const name = title.trim();
  const steps = lines.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!validLine(name, 64)) return 'Enter a name of up to 64 characters.';
  if (!steps.length || steps.length > maxRunbookSteps || steps.some(step => !validLine(step, 100))) {
    return 'Enter 1 to 12 steps, up to 100 characters each.';
  }
  if (new Set(steps.map(step => step.toLowerCase())).size !== steps.length) return 'Each step needs a different name.';
  return { title: name, steps };
}

export function readRunbooks(key: string | null): Runbook[] | null {
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    if (raw.length > 48000) return null;
    const input: unknown = JSON.parse(raw);
    if (!Array.isArray(input) || input.length > maxRunbooks) return null;
    const checked: Runbook[] = [];
    for (const row of input) {
      if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !idPattern.test(row.id) ||
          checked.some(existing => existing.id === row.id) || !validLine(row.title, 64) ||
          !Number.isSafeInteger(row.revision) || row.revision < 1 ||
          !Array.isArray(row.steps) || row.steps.length < 1 || row.steps.length > maxRunbookSteps ||
          row.steps.some((step: unknown) => !validLine(step, 100)) ||
          new Set(row.steps.map((step: string) => step.toLowerCase())).size !== row.steps.length ||
          !Array.isArray(row.done) || row.done.length > row.steps.length ||
          new Set(row.done).size !== row.done.length ||
          row.done.some((step: unknown) => typeof step !== 'string' || !row.steps.includes(step))) return null;
      const { id, title, steps, done, revision } = row;
      checked.push({ id, title, steps, done, revision });
    }
    return checked;
  } catch { return null; }
}

type Change = { action: 'add'; draft: RunbookDraft } | {
  previous: Runbook;
} & ({ action: 'edit'; draft: RunbookDraft } | { action: 'check'; step: string; checked: boolean } | { action: 'restart' | 'remove' });

export function changeRunbook(key: string | null, change: Change): { rows: Runbook[]; id: string } | string {
  const rows = readRunbooks(key);
  if (!key || !rows) return 'This browser could not save runbooks.';
  let id: string;
  let next: Runbook[];
  if (change.action === 'add') {
    if (rows.length >= maxRunbooks) return 'Remove a runbook before adding another.';
    id = crypto.randomUUID();
    next = [...rows, { ...change.draft, id, revision: 1, done: [] }];
  } else {
    id = change.previous.id;
    const current = rows.find(row => row.id === id);
    if (!current || current.revision !== change.previous.revision) return 'This runbook changed in another tab. Reopen it and try again.';
    const replacement = { ...current, revision: current.revision + 1 };
    if (change.action === 'edit') {
      Object.assign(replacement, change.draft);
      replacement.done = current.done.filter(step => replacement.steps.includes(step));
    } else if (change.action === 'check') {
      if (!current.steps.includes(change.step)) return 'This step is no longer in the runbook.';
      replacement.done = change.checked ? [...new Set([...current.done, change.step])] : current.done.filter(step => step !== change.step);
    } else if (change.action === 'restart') {
      if (current.done.length !== current.steps.length) return 'Finish all steps before running it again.';
      replacement.done = [];
    }
    next = change.action === 'remove' ? rows.filter(row => row.id !== id) : rows.map(row => row.id === id ? replacement : row);
  }
  try {
    localStorage.setItem(key, JSON.stringify(next));
    return { rows: next, id };
  } catch { return 'This browser could not save runbooks.'; }
}
