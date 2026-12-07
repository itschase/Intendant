import { expect, it } from 'vitest';
import { makeBrandBlueprint, makeBundleBlueprint, makeCreatorBlueprint, parsePortableBlueprint, prepareBlueprintHub } from '../shared/portable-blueprints';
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

it('checks portable Creator Hub image and override URLs before preview', () => {
  const [section] = hub.sections;
  const signed = 'https://images.example.com/example.webp?signature=remove';
  const invalidImages: CreatorHub[] = [
    { ...hub, coverUrl: signed },
    { ...hub, sections: [{ ...section, coverUrl: signed }] },
    { ...hub, sections: [{ ...section, avatarUrl: signed }] },
    { ...hub, sections: [{ ...section, cards: [{ ...section.cards[0], imageUrl: signed }] }] },
    { ...hub, sections: [{ ...section, mode: 'automatic', profileUrl: 'https://www.youtube.com/@test',
      cardOverrides: [{ url: section.cards[0].url, imageUrl: signed }] }] },
  ];
  for (const candidate of invalidImages) {
    expect(() => makeCreatorBlueprint(candidate)).toThrow(/public links/);
  }
  const blueprint = makeCreatorBlueprint({ ...hub, coverUrl: 'https://images.example.com/cover.webp?utm_source=social' });
  expect(blueprint.data).toMatchObject({ coverUrl: 'https://images.example.com/cover.webp' });
});

it('carries the visible pinned snapshot and captions, but no active feed, into a destination', () => {
  const [defaultSection] = hub.sections;
  const pin = { title: 'Earlier upload', description: '', url: 'https://www.youtube.com/watch?v=earlier', buttonLabel: 'Watch' };
  const section = { ...defaultSection, mode: 'automatic' as const, profileUrl: 'https://www.youtube.com/@test', pinnedCards: [pin],
    cardOverrides: [{ url: pin.url, description: 'Editor caption' }, { url: defaultSection.cards[0].url, hidden: true }] };
  const source = makeCreatorBlueprint({ ...hub, sections: [section] });
  if (source.kind !== 'creator-hub') throw Error('Expected a Creator Hub blueprint.');
  const [destination] = prepareBlueprintHub(source.data).sections;
  expect(destination).toMatchObject({ mode: 'links', cards: [{ ...pin, description: 'Editor caption' }] });
  expect(destination).not.toHaveProperty('pinnedCards');
  expect(destination).not.toHaveProperty('cardOverrides');
  expect(() => makeCreatorBlueprint({ ...hub, sections: [{ ...section, pinnedCards: [
    { ...pin, imageUrl: 'https://images.example.com/private.webp?signature=temporary' },
  ] }] })).toThrow(/public links/);
});

it('exports the bundle itself with portable link IDs and known content selectors only', () => {
  const source = {
    id: 'bundle_source', version: 4, guildId: 'source-guild', channelId: 'source-channel', title: 'Release',
    description: 'Cross-platform release', primaryId: 'custom-id2',
    links: [
      { id: 'custom-id1', platform: 'youtube', label: 'Full video', url: 'https://www.youtube.com/watch?v=abc123&utm_campaign=test' },
      { id: 'custom-id2', platform: 'facebook', label: 'Clip', url: 'https://www.facebook.com/watch/?v=2471&tracking=strip' },
    ],
  };
  const portable = makeBundleBlueprint(source);
  expect(portable.data).toEqual({
    title: source.title, description: source.description, primaryId: 'link-2',
    links: [
      { id: 'link-1', platform: 'youtube', label: 'Full video', url: 'https://www.youtube.com/watch?v=abc123' },
      { id: 'link-2', platform: 'facebook', label: 'Clip', url: 'https://www.facebook.com/watch/?v=2471' },
    ],
  });
  expect(parsePortableBlueprint(JSON.stringify(portable))).toEqual(portable);
  expect(() => makeBundleBlueprint({ ...source, links: [source.links[0],
    { ...source.links[1], platform: 'other', url: 'https://discord.com/channels/1234/5678' }] })).toThrow(/public links/);
  expect(() => makeBundleBlueprint({ ...source, links: [source.links[0],
    { ...source.links[1], platform: 'youtube', url: 'https://www.youtube.com/watch?v=abc123&utm_campaign=other' }] })).toThrow(/distinct/);
});