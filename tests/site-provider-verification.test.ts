import { expect, it } from 'vitest';
import { buildStaticSiteArtifacts } from '../shared/site-static-build';
import { createStarterPageDocument, defaultSiteDocument } from '../shared/site-pages';
import { defaultOwnerPublicProfile } from '../shared/site-access';
import { staticVerificationPlan, verifyStaticTarget } from '../shared/site-target-verification';
import { pagesStaticFixture } from './pages-static-fixture';
import { promoteStaticRelease, type StaticPublicationTarget, type PromotionJournal } from '../shared/site-promotion';

async function artifact(title = 'Authored candidate') {
  const page = createStarterPageDocument('blank', '/features'); page.title = title;
  return buildStaticSiteArtifacts({ site: defaultSiteDocument(defaultOwnerPublicProfile()), pages: [
    { id: 'features', slug: '/features', status: 'published', systemKey: null, draftRevision: 1, publishedRevisionNumber: 1, doc: page },
  ], redirects: [{ fromPath: '/old', toPath: '/features', statusCode: 301, createdByUserId: 'synthetic', createdAt: 'now' }],
  media: [], revisionTag: title, createdAt: '2026-12-10' });
}

it('verifies canonical HTML, extension redirects, custom 404 and applied headers without probing provider config', async () => {
  const built = await artifact(); const fetcher = pagesStaticFixture(built);
  const result = await verifyStaticTarget({ origin: 'https://candidate.example', ...built, fetcher });
  expect(result.next).toBe(result.total);
  const paths = fetcher.mock.calls.map(([url]) => new URL(String(url)).pathname);
  expect(paths).toContain('/features/'); expect(paths).toContain('/features/index.html'); expect(paths).toContain('/old');
  expect(paths).not.toContain('/_headers'); expect(paths).not.toContain('/_redirects');
  expect(new TextDecoder().decode(built.files.get('_headers'))).not.toMatch(/\/\*\n[^]*?max-age=0[^]*?\/assets/);
});

it.each(['redirect', 'content-type', 'cache'])('rejects unsafe deployed %s behavior even when the artifact bytes exist', async failure => {
  const built = await artifact(); const good = pagesStaticFixture(built);
  const fetcher: typeof fetch = async (...args) => {
    const response = await good(args[0]); const url = new URL(String(args[0]));
    if (failure === 'redirect' && url.pathname.endsWith('index.html')) return new Response(null, { status: 308, headers: { location: 'https://evil.example/features/' } });
    if (failure === 'content-type' && url.pathname === '/features/') response.headers.set('content-type', 'application/json');
    if (failure === 'cache' && url.pathname.endsWith('.css')) response.headers.set('cache-control', 'public, max-age=31536000, immutable, max-age=0');
    return response;
  };
  await expect(verifyStaticTarget({ origin: 'https://candidate.example', ...built, fetcher })).rejects.toThrow();
});

it('does all immutable candidate checks before public promotion and compensates an acknowledged partial promotion', async () => {
  const candidate = await artifact('Candidate B'); const previous = await artifact('Previous A');
  const events: string[] = []; const journals: PromotionJournal[] = []; const active = ['previous-a', 'previous-b'];
  const bodies = new Map<string, ReturnType<typeof pagesStaticFixture>>();
  const targets = ['a', 'b'].map((name, index): StaticPublicationTarget => {
    const publicOrigin = `https://public-${name}.example`; const previewOrigin = `https://immutable-${name}.example`;
    bodies.set(publicOrigin, pagesStaticFixture(previous)); bodies.set(previewOrigin, pagesStaticFixture(candidate));
    return { name, publicOrigin, previous: { id: active[index], origin: publicOrigin, artifacts: previous },
      stage: async () => { events.push(`stage-${name}`); return { id: `candidate-${name}`, origin: previewOrigin }; },
      current: async () => ({ id: active[index], origin: publicOrigin }),
      promote: async () => {
        events.push(`promote-${name}`);
        expect(journals.some(j => j.phase === 'candidates_verified')).toBe(true);
        if (name === 'b') throw new Error('Synthetic definite second-target failure');
        active[index] = `new-${name}`; bodies.set(publicOrigin, pagesStaticFixture(candidate)); return { id: active[index], origin: publicOrigin };
      },
      rollback: async (id, expected) => { expect(active[index]).toBe(expected); active[index] = id; bodies.set(publicOrigin, pagesStaticFixture(previous)); events.push(`rollback-${name}`); return { id, origin: publicOrigin }; },
    };
  }) as [StaticPublicationTarget, StaticPublicationTarget];
  const fetcher: typeof fetch = async input => bodies.get(new URL(String(input)).origin)!(input);
  const result = await promoteStaticRelease({ artifact: candidate, targets, fetcher, approvePromotion: true, writeJournal: async journal => { journals.push(journal); } });
  expect(result.phase).toBe('reverted');
  expect(events).toEqual(['stage-a', 'stage-b', 'promote-a', 'promote-b', 'rollback-a']);
  expect(active).toEqual(['previous-a', 'previous-b']);
});

it('provides a finite probe plan for chunking larger releases', async () => {
  const built = await artifact();
  for (let i = 0; i < 100; i++) built.files.set(`assets/image-${i}.css`, new TextEncoder().encode('body{}'));
  expect(staticVerificationPlan(built.files, built.manifest).length).toBeGreaterThan(100);
});

it('stages and verifies both candidates under a production hold without invoking promotion', async () => {
  const built = await artifact(); let promoted = 0;
  const targets = ['a', 'b'].map((name): StaticPublicationTarget => ({ name, publicOrigin: `https://public-${name}.example`,
    previous: { id: `previous-${name}`, origin: `https://public-${name}.example`, artifacts: built },
    stage: async () => ({ id: `immutable-${name}`, origin: `https://immutable-${name}.example` }),
    current: async () => ({ id: `previous-${name}`, origin: `https://public-${name}.example` }),
    promote: async () => { promoted++; throw new Error('Must not promote'); }, rollback: async () => { throw new Error('Must not roll back'); },
  })) as [StaticPublicationTarget, StaticPublicationTarget];
  const result = await promoteStaticRelease({ artifact: built, targets, approvePromotion: false,
    fetcher: pagesStaticFixture(built), writeJournal: async () => {} });
  expect(result.phase).toBe('candidates_verified'); expect(result.staged).toHaveLength(2); expect(promoted).toBe(0);
});
