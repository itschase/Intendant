// Deploy separately with workers_dev and preview_urls disabled. Only the app's
// private service binding calls this Worker; never attach a public route.
interface PublisherEnv {
  PAGES_ACCOUNT_ID: string;
  PAGES_DEPLOY_TOKEN: string;
  PAGES_PRIMARY_PROJECT: string;
  PAGES_FALLBACK_PROJECT: string;
}

const apiRoot = 'https://api.cloudflare.com/client/v4';
const projectName = /^[a-z0-9][a-z0-9-]{0,57}$/;
const deploymentId = /^[a-f0-9-]{36}$/i;
const revisionTag = /^(?:rel-\d{8}|rollback)-[a-f0-9]{8}$/;
const digestPattern = /^[a-f0-9]{64}$/;
const originFor = (project: string) => 'https://' + project + '.pages.dev';

interface Deployment {
  id: string;
  url?: string;
  environment?: string;
  latest_stage?: { name?: string; status?: string };
  deployment_trigger?: { metadata?: { commit_hash?: string } };
}
interface Project {
  production_branch: string;
  canonical_deployment?: Deployment;
}
interface Artifact {
  path: string;
  content: string;
}
interface PublicationRequest {
  operation: 'current' | 'deployment' | 'stage' | 'promote' | 'rollback';
  origin: string;
  revision: string;
  digest: string;
  expectedDeployment?: string;
  restoreDeployment?: string;
  artifacts?: Artifact[];
}

function fileMime(path: string) {
  if (path.endsWith('.html')) return 'text/html';
  if (path.endsWith('.css')) return 'text/css';
  if (path.endsWith('.json')) return 'application/json';
  if (path.endsWith('.xml')) return 'application/xml';
  if (path.endsWith('.webp')) return 'image/webp';
  if (path.endsWith('.jpg')) return 'image/jpeg';
  if (path.endsWith('.gif')) return 'image/gif';
  if (path.endsWith('.png')) return 'image/png';
  return 'text/plain';
}

type AssetAcknowledgement = '/pages/assets/upload' | '/pages/assets/upsert-hashes';

function accountApi(path: AssetAcknowledgement, token: string, body: object, response: 'ack'): Promise<void>;
function accountApi<T>(path: string, token: string, body?: object | FormData): Promise<T>;
async function accountApi<T>(path: string, token: string, body?: object | FormData, response: 'result' | 'ack' = 'result'): Promise<T | void> {
  const headers = new Headers({ Authorization: 'Bearer ' + token });
  if (body && !(body instanceof FormData)) headers.set('Content-Type', 'application/json');
  const res = await fetch(apiRoot + path, {
    headers, method: body === undefined ? 'GET' : 'POST',
    body: body instanceof FormData ? body : body && JSON.stringify(body),
    redirect: 'manual', signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error('Pages returned HTTP ' + res.status + '.');
  const data = await res.json() as { success: boolean; result?: T };
  if (data.success !== true) throw new Error('Pages did not confirm the request.');
  // Pages asset upload and hash registration acknowledge success without a result.
  if (response === 'ack') return;
  if (data.result == null) throw new Error('Pages did not return the requested data.');
  return data.result;
}

async function upload(projectApi: string, env: PublisherEnv, input: PublicationRequest, branch: string) {
  const files = input.artifacts;
  if (!Array.isArray(files) || files.length < 3 || files.length > 100 || new Set(files.map(file => file.path)).size !== files.length) {
    throw new Error('Invalid static publication package.');
  }
  const form = new FormData();
  const blobs = new Map<string, { key: string; value: string; metadata: { contentType: string }; base64: boolean }>();
  const manifest: Record<string, string> = Object.create(null);
  for (const { path, content } of files) {
    if (typeof content !== 'string' || content.length > 1_500_000 || !/^[a-zA-Z0-9_-][a-zA-Z0-9_./-]{0,159}$/.test(path) ||
        path.split('/').some(part => part === '' || part === '.' || part === '..') ||
        !(/(?:\.html|\.css|\.json|\.xml|\.txt|\.webp|\.jpg|\.gif|\.png)$/.test(path) || path === '_headers' || path === '_redirects')) {
      throw new Error('Unexpected file in the static publication package.');
    }
    if (path === '_headers' || path === '_redirects') {
      form.append(path, new Blob([Uint8Array.from(atob(content), byte => byte.charCodeAt(0))]), path);
      continue;
    }
    const contentType = fileMime(path);
    const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(contentType + ':' + content));
    const key = Array.from(new Uint8Array(sum).slice(0, 16), x => x.toString(16).padStart(2, '0')).join('');
    manifest['/' + path] = key;
    blobs.set(key, { key, value: content, metadata: { contentType }, base64: true });
  }

  const { jwt } = await accountApi<{ jwt: string }>(projectApi + '/upload-token', env.PAGES_DEPLOY_TOKEN);
  const hashes = [...blobs.keys()];
  const missing = await accountApi<string[]>('/pages/assets/check-missing', jwt, { hashes });
  if (!Array.isArray(missing) || missing.some(id => !blobs.has(id))) throw new Error('Pages returned an invalid asset inventory.');
  if (missing.length) await accountApi('/pages/assets/upload', jwt, missing.map(id => blobs.get(id)!), 'ack');
  await accountApi('/pages/assets/upsert-hashes', jwt, { hashes }, 'ack');
  form.set('manifest', JSON.stringify(manifest));
  form.set('branch', branch);
  form.set('commit_hash', input.digest.slice(0, 40));
  form.set('commit_message', input.revision);
  return accountApi<Deployment>(projectApi + '/deployments', env.PAGES_DEPLOY_TOKEN, form);
}

async function handle(request: Request, env: PublisherEnv) {
  if (request.method !== 'POST' || new URL(request.url).pathname !== '/publish') return new Response(null, { status: 404 });
  const pair = [env.PAGES_PRIMARY_PROJECT, env.PAGES_FALLBACK_PROJECT];
  if (!/^[a-f0-9]{32}$/.test(env.PAGES_ACCOUNT_ID) || !env.PAGES_DEPLOY_TOKEN || pair[0] === pair[1] ||
      !pair.every(p => projectName.test(p ?? ''))) return Response.json({ error: 'Isolated Pages publisher is not configured.' }, { status: 503 });
  try {
    const text = await request.text();
    if (text.length > 3_000_000) throw new Error('Static publication exceeds the transport budget.');
    const input = JSON.parse(text) as PublicationRequest;
    const project = pair.find(p => originFor(p) === input.origin);
    if (!project || !digestPattern.test(input.digest) || !revisionTag.test(input.revision)) throw new Error('Release target is outside the configured Pages projects.');
    const url = '/accounts/' + env.PAGES_ACCOUNT_ID + '/pages/projects/' + project;
    const read = () => accountApi<Project>(url, env.PAGES_DEPLOY_TOKEN);
    const details = await read();
    const current = details.canonical_deployment;
    if (!current || !deploymentId.test(current.id) || !details.production_branch) throw new Error('Existing public deployment could not be confirmed.');
    if (input.operation === 'current') return Response.json({ id: current.id });
    if (input.operation === 'deployment') {
      if (!deploymentId.test(input.restoreDeployment ?? '')) throw new Error('No preview deployment is recorded.');
      const deploy = await accountApi<Deployment>(url + '/deployments/' + input.restoreDeployment, env.PAGES_DEPLOY_TOKEN);
      if (deploy.id !== input.restoreDeployment || deploy.deployment_trigger?.metadata?.commit_hash !== input.digest.slice(0, 40)) {
        throw new Error('Pages did not identify the requested deployment.');
      }
      if (deploy.latest_stage?.status === 'failure' || deploy.latest_stage?.status === 'canceled') throw new Error('Pages could not build the requested deployment.');
      return Response.json({ id: deploy.id, ready: deploy.latest_stage?.name === 'deploy' && deploy.latest_stage?.status === 'success' });
    }
    if (!deploymentId.test(input.expectedDeployment ?? '')) throw new Error('Expected provider deployment is missing.');
    if (input.operation === 'rollback') {
      if (current.id === input.expectedDeployment) return Response.json({ id: current.id });
      // Never overwrite a different operator's upload. Match the known deployment
      // or identify our own timed-out deployment by the exact candidate hash.
      if (current.id !== input.restoreDeployment && current.deployment_trigger?.metadata?.commit_hash !== input.digest.slice(0, 40)) {
        throw new Error('The public deployment changed outside this publish. Reconcile it before retrying.');
      }
      const restored = await accountApi<Deployment>(url + '/deployments/' + input.expectedDeployment + '/rollback', env.PAGES_DEPLOY_TOKEN, {});
      if (restored.id !== input.expectedDeployment || (await read()).canonical_deployment?.id !== restored.id) throw new Error('Pages rollback is not confirmed.');
      return Response.json({ id: restored.id });
    }
    if (current.id !== input.expectedDeployment) throw new Error('The last live deployment changed before upload.');
    const candidate = 'candidate-' + input.digest.slice(0, 16);
    if (candidate === details.production_branch) throw new Error('Candidate must not use the live branch.');
    if (input.operation !== 'stage' && input.operation !== 'promote') throw new Error('Unknown publication operation.');
    const out = await upload(url, env, input, input.operation === 'stage' ? candidate : details.production_branch);
    if (!deploymentId.test(out.id)) throw new Error('Pages upload outcome is unconfirmed.');
    if (input.operation === 'promote') {
      if (out.environment !== 'production') throw new Error('Pages did not confirm production promotion.');
      return Response.json({ id: out.id, origin: input.origin });
    }
    const publicSuffix = '.' + new URL(input.origin).hostname;
    const preview = new URL(out.url ?? '');
    if (out.environment !== 'preview' || preview.protocol !== 'https:' || preview.pathname !== '/' || preview.search || preview.hash || preview.username || preview.password ||
        !preview.hostname.endsWith(publicSuffix) || !/^[a-f0-9]{8}$/.test(preview.hostname.slice(0, -publicSuffix.length))) {
      throw new Error('Pages did not return an immutable preview deployment.');
    }
    return Response.json({ id: out.id, origin: preview.origin });
  } catch (error) {
    return Response.json({ error: error instanceof SyntaxError || error instanceof TypeError || error instanceof DOMException
      ? 'Pages publication could not be confirmed.' : error instanceof Error ? error.message : 'Pages publication failed.' }, { status: 409 });
  }
}

export default { fetch: handle } satisfies ExportedHandler<PublisherEnv>;
