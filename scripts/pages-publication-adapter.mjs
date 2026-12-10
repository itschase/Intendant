import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve } from 'node:path';

const execute = promisify(execFile);

export function createPagesPublicationTarget(options) {
  const { accountId, project, publicOrigin, previous, artifactDirectory, revisionTag, assertPackage, request = apiRequest, run = runWrangler } = options;
  if (!/^[a-z0-9][a-z0-9-]{0,57}$/.test(project) || !/^[a-f0-9]{32}$/.test(accountId)) throw new Error('Invalid publication account/project configuration.');
  const base = `/accounts/${accountId}/pages/projects/${project}`;
  let productionBranch;
  const projectDetails = async () => {
    const details = await request('GET', base);
    productionBranch = details.production_branch;
    if (typeof productionBranch !== 'string' || !productionBranch) throw new Error('Project production branch is unavailable.');
    return details;
  };
  const current = async () => {
    const details = await projectDetails();
    if (!details.canonical_deployment?.id) throw new Error('A retained and verified initial public deployment is required.');
    return { id: details.canonical_deployment.id, origin: publicOrigin };
  };
  const upload = async (branch, environment) => {
    await assertPackage();
    const output = await run(['pages', 'deploy', resolve(artifactDirectory), '--project-name', project, '--branch', branch,
      '--commit-hash', options.contentHash.slice(0, 40), '--commit-message', revisionTag, '--commit-dirty=true'], accountId);
    const escaped = project.replaceAll('-', '\\-');
    const matches = [...output.matchAll(new RegExp(`https://[a-f0-9]{8}\\.${escaped}\\.pages\\.dev`, 'g'))];
    const origin = matches.at(-1)?.[0];
    if (!origin) throw new Error('Upload outcome could not be identified. Reconcile the provider deployment list; do not repeat blindly.');
    const deployments = await request('GET', `${base}/deployments`);
    const deployment = deployments.find(item => item.url?.replace(/\/$/, '') === origin && item.environment === environment &&
      item.deployment_trigger?.metadata?.branch === branch);
    if (!deployment?.id) throw new Error('The upload URL did not match the expected provider deployment and branch.');
    return { id: deployment.id, origin };
  };
  return {
    name: project, publicOrigin, previous, current,
    stage: async () => {
      await projectDetails();
      const branch = `candidate-${options.contentHash.slice(0, 16)}`;
      if (branch === productionBranch) throw new Error('Candidate branch must differ from the production branch.');
      return upload(branch, 'preview');
    },
    promote: async (candidate, expectedCurrentId) => {
      if (!candidate?.id || candidate.origin === publicOrigin) throw new Error('An immutable verified candidate is required before promotion.');
      if ((await current()).id !== expectedCurrentId) throw new Error('Public deployment changed before promotion.');
      const deployed = await upload(productionBranch, 'production');
      if ((await current()).id !== deployed.id) throw new Error('Promotion has an unconfirmed provider outcome. Reconcile before retrying.');
      return { id: deployed.id, origin: publicOrigin };
    },
    rollback: async (previousId, expectedCurrentId) => {
      if (previousId !== previous.id || (await current()).id !== expectedCurrentId) throw new Error('Rollback parent changed; manual reconciliation is required.');
      const restored = await request('POST', `${base}/deployments/${encodeURIComponent(previousId)}/rollback`);
      if (restored.id !== previousId || (await current()).id !== previousId) throw new Error('Provider rollback was not confirmed.');
      return { id: previousId, origin: publicOrigin };
    },
  };
}

async function apiRequest(method, path) {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error('The isolated publisher requires CLOUDFLARE_API_TOKEN in its environment.');
  const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method, headers: { Authorization: `Bearer ${token}` }, redirect: 'manual', signal: AbortSignal.timeout(15000),
  });
  const result = await response.json();
  if (!response.ok || result.success !== true) throw new Error(`Publication API returned HTTP ${response.status}; no credential or provider response body was logged.`);
  return result.result;
}

async function runWrangler(args, accountId) {
  try {
    const result = await execute(process.execPath, [resolve('node_modules/wrangler/bin/wrangler.js'), ...args], {
      env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: accountId }, maxBuffer: 4 * 1024 * 1024,
    });
    return result.stdout + '\n' + result.stderr;
  } catch { throw new Error('Static upload did not return a confirmed result. Reconcile the provider before retrying; no automatic upload retry was performed.'); }
}
