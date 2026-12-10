import { vi } from 'vitest';
import type { StaticBuildOutput } from '../shared/site-static-build';

// Pages-shaped transport: canonical HTML routes, consumed provider config,
// extension redirects, custom 404s and evaluated headers.
export function pagesStaticFixture(built: StaticBuildOutput) {
  const configuration = new TextDecoder().decode(built.files.get('_headers'));
  const rules: Array<{ path: string; headers: Array<[string, string]> }> = [];
  for (const line of configuration.split('\n')) {
    if (line.startsWith('/')) rules.push({ path: line.trim(), headers: [] });
    else if (/^\s+[^:]+:/.test(line)) {
      const colon = line.indexOf(':'); rules.at(-1)?.headers.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
    }
  }
  return vi.fn(async (input: string | URL | Request) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input.toString() : input.url);
    if (url.pathname === '/_headers' || url.pathname === '/_redirects') throw new Error('Provider configuration must not be probed as a public resource.');
    const redirect = built.manifest.redirects.find(item => item.fromPath === url.pathname);
    if (redirect) return new Response(null, { status: redirect.statusCode, headers: { location: redirect.toPath } });
    const rawHtml = built.manifest.routes.find(item => item.filePath !== '404.html' && '/' + item.filePath === url.pathname);
    if (rawHtml) return new Response(null, { status: 308, headers: { location: rawHtml.slug === '/' ? '/' : rawHtml.slug + '/' } });
    const route = built.manifest.routes.find(item => item.filePath !== '404.html' && (item.slug === '/' ? '/' : item.slug + '/') === url.pathname);
    const filePath = route?.filePath ?? url.pathname.slice(1);
    const bytes = built.files.get(filePath) ?? built.files.get('404.html')!;
    const found = built.files.has(filePath);
    const headers = new Headers();
    for (const rule of rules) {
      if (rule.path === url.pathname || (rule.path.endsWith('*') && url.pathname.startsWith(rule.path.slice(0, -1)))) {
        for (const [name, value] of rule.headers) headers.append(name, value);
      }
    }
    const asset = built.manifest.assets.find(item => item.publicPath === url.pathname);
    const contentType = route || !found ? 'text/html' : asset?.contentType ?? (filePath.endsWith('.css') ? 'text/css' : filePath.endsWith('.json') ? 'application/json' : filePath.endsWith('.xml') ? 'text/xml' : 'text/plain');
    headers.set('content-type', contentType);
    return new Response(new Uint8Array(bytes), { status: found ? 200 : 404, headers });
  });
}
