import { blankLaunch, launchView, launchWorkspaces, MAX_STEPS, newLaunchStep, type LaunchPlan, type LaunchWorkspace } from './launch-desk';

export type LaunchPlaybook = {
  format: 'intendant.launch-playbook.v1';
  title: string;
  steps: { title: string; workspace: LaunchWorkspace; view?: string }[];
};
const format = 'intendant.launch-playbook.v1';
export const MAX_PLAYBOOK_BYTES = 16_384;

function playbook(title: string, steps: LaunchPlaybook['steps']): LaunchPlaybook {
  return { format, title, steps };
}
export const starterPlaybooks = [
  playbook('Creator launch', [
    { title: 'Confirm the announcement and launch links', workspace: 'campaign-briefs' },
    { title: 'Review the creator profile and recent posts', workspace: 'creator-hub' },
    { title: 'Prepare the link collection', workspace: 'content-bundles' },
    { title: 'Preview the message and destination', workspace: 'embeds' },
    { title: 'Check the delivery result', workspace: 'issues' },
  ]),
  playbook('Network announcement', [
    { title: 'Review shared copy and expectations', workspace: 'campaign-briefs' },
    { title: 'Check the layout and message content', workspace: 'embeds' },
    { title: 'Review each network destination', workspace: 'multi-server-publish' },
    { title: 'Check results before following up', workspace: 'issues' },
  ]),
  playbook('Creator alert rollout', [
    { title: 'Review the creator’s profile', workspace: 'creator-hub' },
    { title: 'Check the alert source, channel and event selection', workspace: 'social' },
    { title: 'Verify the delivery result', workspace: 'issues' },
  ]),
] as const;
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

function portableName(value: string) {
  return Array.from(value
    .replace(/(?:[a-z][a-z\d+.-]*:\/\/|www\.)\S+|\b(?:discord\.gg|discord(?:app)?\.com\/invite)\/\S+/gi, '[link omitted]')
    .replace(/\b\d{17,20}\b/g, '[ID omitted]').replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, ' ').replace(/\s+/g, ' ').trim())
    .reduce((result, char) => result.length + char.length <= 100 ? result + char : result, '').trimEnd();
}

export function exportLaunchPlaybook(plan: LaunchPlan): LaunchPlaybook | null {
  if (!plan.steps.length) return null;
  return playbook(portableName(plan.title) || 'Launch playbook', plan.steps.map(step => ({
    title: portableName(step.title) || launchWorkspaces[step.workspace].label, workspace: step.workspace, ...(step.view && { view: step.view }),
  })));
}

export function parseLaunchPlaybook(raw: string): LaunchPlaybook | null {
  if (!raw || raw.length > MAX_PLAYBOOK_BYTES || new TextEncoder().encode(raw).length > MAX_PLAYBOOK_BYTES) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!record(value) || Object.keys(value).length !== 3 || value.format !== format ||
      typeof value.title !== 'string' || !value.title.trim() || value.title.length > 100 ||
      !Array.isArray(value.steps) || !value.steps.length || value.steps.length > MAX_STEPS) return null;
    const steps: LaunchPlaybook['steps'] = [];
    for (const step of value.steps) {
      if (!record(step) || Object.keys(step).some(key => !['title', 'workspace', 'view'].includes(key)) || typeof step.title !== 'string' ||
        !step.title.trim() || step.title.length > 100 || typeof step.workspace !== 'string' ||
        !Object.hasOwn(launchWorkspaces, step.workspace)) return null;
      const workspace = step.workspace as LaunchWorkspace;
      const view = launchView(workspace, step.view)?.id;
      if (step.view !== undefined && !view) return null;
      steps.push({ title: portableName(step.title) || launchWorkspaces[workspace].label, workspace, ...(view && { view }) });
    }
    return playbook(portableName(value.title) || 'Imported playbook', steps);
  } catch { return null; }
}

export function draftFromLaunchPlaybook(template: LaunchPlaybook): LaunchPlan {
  return { ...blankLaunch(), title: template.title,
    steps: template.steps.map(step => ({ ...newLaunchStep(step.workspace), title: step.title, ...(step.view && { view: step.view }) })) };
}
