import { expect, it } from 'vitest';
import { makeBrandBlueprint, makeCreatorBlueprint, parsePortableBlueprint } from '../shared/portable-blueprints';
import type { BrandKitRevision } from '../shared/brand-kits';
import type { CreatorHub } from '../shared/creator-hub';

const kit: BrandKitRevision = { name: 'Brand', colors: { background: '#111111', foreground: '#ffffff', accent: '#4141ff' },
  layout: 'stacked', assets: { logo: 'https://images.example.com/logo.webp?utm_source=newsletter' }, cta: 'Watch',
  id: 'source-account-id', version: 7, createdAt: '2026-12-07T00:00:00Z' };
const hub: CreatorHub = { title: 'Creator', sections: [{ platform: 'YouTube', handle: '@test', profileUrl: '', accent: '#4141ff', subtitle: '',
  cards: [{ title: 'Latest', description: '', url: 'https://youtube.com/watch?v=abc123&t=7&tracking=remove', buttonLabel: 'Watch' }],
}] };

it('exports public content only with no source IDs, and round-trips compatible current schemas', () => {
  const brand = makeBrandBlueprint(kit);
  expect(brand).toMatchObject({ schema: 'intendant-blueprint', version: 1, kind: 'brand-kit',
    data: { assets: { logo: 'https://images.example.com/logo.webp' } } });
  expect(JSON.stringify(brand)).not.toMatch(/source-account-id|createdAt|newsletter/);
  expect(parsePortableBlueprint(JSON.stringify(brand))).toEqual(brand);
  const creator = makeCreatorBlueprint(hub);
  expect(creator).toMatchObject({ data: { sections: [{ cards: [{ url: 'https://youtube.com/watch?v=abc123&t=7' }] }] } });
  expect(parsePortableBlueprint(JSON.stringify(creator))).toEqual(creator);
});

it('rejects ambiguous, private, oversize and secret-bearing documents before preview', () => {
  expect(() => parsePortableBlueprint(JSON.stringify({ ...makeBrandBlueprint(kit), version: 2 }))).toThrow(/version/);
  expect(() => parsePortableBlueprint('a'.repeat(25 * 1024))).toThrow(/24 KB/);
  expect(() => parsePortableBlueprint('not-json')).toThrow(/JSON/);
  for (const logo of ['https://auth:secret@domain.com/logo', 'https://example.com/logo?token=secret', 'https://127.0.0.1/logo',
    'https://machine.internal/logo', 'https://discord.com/channels/1234/5678', 'https://discord.com/api/v10/webhooks/1234/token']) {
    expect(() => makeBrandBlueprint({ ...kit, assets: { logo } })).toThrow();
  }
});
