import { afterEach, expect, it, vi } from 'vitest';
import publisher from '../worker/site-release-publisher';

afterEach(() => vi.unstubAllGlobals());

const environment = { PAGES_ACCOUNT_ID: '0'.repeat(32), PAGES_DEPLOY_TOKEN: 'mock-publisher-token',
  PAGES_PRIMARY_PROJECT: 'project-a', PAGES_FALLBACK_PROJECT: 'project-b' };
const current = '1'.repeat(36);
const candidate = '2'.repeat(36);
const envelope = { operation: 'stage', origin: 'https://project-a.pages.dev', revision: 'rel-20261210-12345678',
  digest: 'a'.repeat(64), expectedDeployment: current,
  artifacts: [{ path: 'index.html', content: btoa('fixture') }, { path: 'release-manifest.json', content: btoa('{}') },
    { path: '_headers', content: btoa('/*\n  X-Content-Type-Options: nosniff\n') }] };
const req = (body: object) => new Request('https://private-publisher.invalid/publish', { method: 'POST', body: JSON.stringify(body) });

it('stages an immutable candidate and separates Pages asset credentials from project credentials', async () => {
  let deploymentForm: FormData | undefined;
  let uploaded: Array<{ key: string; value: string }> = [];
  const mock = vi.fn<typeof fetch>(async (input, init) => {
    const path = new URL(String(input)).pathname;
    const auth = new Headers(init?.headers).get('Authorization');
    const result = (value: unknown) => Response.json({ success: true, result: value });
    expect(auth).toBe(path.includes('/pages/assets/') ? 'Bearer short-lived-jwt' : 'Bearer mock-publisher-token');
    if (path.endsWith('/upload-token')) return result({ jwt: 'short-lived-jwt' });
    if (path.endsWith('/check-missing')) return result(JSON.parse(String(init?.body)).hashes);
    if (path.endsWith('/upload')) { uploaded = JSON.parse(String(init?.body)); return Response.json({ success: true, errors: [], messages: [] }); }
    if (path.endsWith('/upsert-hashes')) return Response.json({ success: true, errors: [], messages: [] });
    if (path.endsWith('/deployments')) {
      deploymentForm = init?.body as FormData;
      return result({ id: candidate, environment: 'preview', url: 'https://12345678.project-a.pages.dev' });
    }
    return result({ production_branch: 'main', canonical_deployment: { id: current } });
  });
  vi.stubGlobal('fetch', mock);
  const result = await publisher.fetch(req(envelope), environment);
  expect(await result.json()).toEqual({ id: candidate, origin: 'https://12345678.project-a.pages.dev' });
  expect(deploymentForm?.get('branch')).toBe('candidate-aaaaaaaaaaaaaaaa');
  expect(JSON.parse(String(deploymentForm?.get('manifest')))).toHaveProperty('/index.html');
  expect(deploymentForm?.get('_headers')).toBeInstanceOf(Blob);
  expect(uploaded).toHaveLength(2);
});

it('cannot contact Pages for any project outside the dedicated target pair', async () => {
  const mock = vi.fn(); vi.stubGlobal('fetch', mock);
  const result = await publisher.fetch(req({ ...envelope, origin: 'https://unrelated.pages.dev' }), environment);
  expect(result.status).toBe(409);
  expect(mock).not.toHaveBeenCalled();
});

it('does not promote over a newer production deployment', async () => {
  const mock = vi.fn(async () => Response.json({ success: true, result: { production_branch: 'main', canonical_deployment: { id: candidate } } }));
  vi.stubGlobal('fetch', mock);
  const result = await publisher.fetch(req({ ...envelope, operation: 'promote' }), environment);
  expect(result.status).toBe(409);
  expect(mock).toHaveBeenCalledTimes(1);
});

it('rejects an unsuccessful acknowledgement and never asks Pages to deploy', async () => {
  const mock = vi.fn<typeof fetch>(async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith('/upload-token')) return Response.json({ success: true, result: { jwt: 'short-lived-jwt' } });
    if (path.endsWith('/check-missing')) return Response.json({ success: true, result: JSON.parse(String(init?.body)).hashes });
    if (path.endsWith('/upload')) return Response.json({ success: true, errors: [], messages: [] });
    if (path.endsWith('/upsert-hashes')) return Response.json({ success: false, errors: [{ code: 1000 }], messages: [] });
    return Response.json({ success: true, result: { production_branch: 'main', canonical_deployment: { id: current } } });
  });
  vi.stubGlobal('fetch', mock);
  const result = await publisher.fetch(req(envelope), environment);
  expect(result.status).toBe(409);
  expect(mock.mock.calls.some(([input]) => String(input).endsWith('/deployments'))).toBe(false);
});

it('still rejects a project lookup with no data', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ success: true, errors: [], messages: [] })));
  const result = await publisher.fetch(req(envelope), environment);
  expect(result.status).toBe(409);
  expect(await result.json()).toEqual({ error: 'Pages did not return the requested data.' });
});
