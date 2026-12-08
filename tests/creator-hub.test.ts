import { describe, expect, it } from 'vitest';
import { createCreatorHubDraft, moveCreatorItem, validateCreatorHub, visibleCreatorCards, type CreatorHub } from '../shared/creator-hub';
import { validateAndRenderEmbedDraft } from '../shared/embed-validation';

function hubFixture(): CreatorHub {
  return {
    title: 'Creator links',
    sections: ['YouTube', 'Twitch', 'TikTok', 'Instagram'].map((platform) => ({
      platform, handle: 'my_handle', accent: '#5865F2', profileUrl: 'https://example.com/creator', subtitle: '',
      cards: Array.from({ length: 3 }, (_, i) => ({
        title: `${platform} post ${i + 1}`, description: 'A recent post', url: `https://example.com/creator/${i}`, buttonLabel: 'Watch',
      })),
    })),
  };
}

describe('creator hub Discord presentation', () => {
  it('fits four independently ordered accounts with three numbered, clickable curated posts each', () => {
    const fixture = hubFixture();
    fixture.sections = moveCreatorItem(fixture.sections, 2, -1);
    fixture.sections[0].cards = moveCreatorItem(fixture.sections[0].cards, 2, -1);
    const draft = createCreatorHubDraft(validateCreatorHub(fixture));
    const preview = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft });
    expect(preview.errors).toEqual([]);
    expect(draft.componentsV2).toHaveLength(4);
    expect(draft.componentsV2[0]).toMatchObject({ blocks: [
      { content: expect.stringContaining('YouTube \u00b7 @my') },
      { content: expect.stringContaining('YouTube post 1') },
      { content: expect.stringContaining('YouTube post 3') },
      { content: expect.stringContaining('YouTube post 2') },
      { buttons: [
        { label: 'Profile', url: 'https://example.com/creator' },
        { label: '1. Watch', url: 'https://example.com/creator/0' },
        { label: '2. Watch', url: 'https://example.com/creator/2' },
        { label: '3. Watch', url: 'https://example.com/creator/1' },
      ] },
    ] });
    expect(draft.componentsV2[1]).toMatchObject({ blocks: [{ content: expect.stringContaining('TikTok') }, {}, {}, {}, {}] });
  });

  it('renders four automatic sections with current titles, avatars and thumbnails within Discord limits', () => {
    const fixture = hubFixture();
    fixture.sections = fixture.sections.map((section, index) => ({
      ...section, mode: 'automatic', platform: 'YouTube', profileUrl: 'https://www.youtube.com/@creator' + index,
      displayName: 'Creator ' + index, avatarUrl: 'https://yt3.googleusercontent.com/profile.jpg',
      cards: section.cards.map(card => ({ ...card, imageUrl: 'https://i.ytimg.com/vi/cg8F68vxWjk/hqdefault.jpg' })),
    }));
    const draft = createCreatorHubDraft(validateCreatorHub(fixture));
    const preview = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft });
    expect(preview.errors).toEqual([]);
    expect(draft.componentsV2).toHaveLength(4);
    expect(draft.componentsV2[0]).toMatchObject({ blocks: [
      { type: 'section', accessory: { type: 'thumbnail' }, texts: [expect.stringContaining('Recent uploads')] },
      { type: 'section', accessory: { type: 'thumbnail' }, texts: [expect.stringContaining('YouTube post 1')] },
      { type: 'section', accessory: { type: 'thumbnail' }, texts: [expect.stringContaining('YouTube post 2')] },
      { type: 'section', accessory: { type: 'thumbnail' }, texts: [expect.stringContaining('YouTube post 3')] },
    ] });
  });

  it('preserves independent covers and never emits media descriptions even as it packs four full accounts', () => {
    const hub = hubFixture();
    hub.coverUrl = 'https://cdn.example.com/main.jpg';
    hub.sections = hub.sections.map((section, i) => ({
      ...section, coverUrl: 'https://cdn.example.com/cover-' + i + '.jpg', titleOverride: 'Account ' + i,
      contentHeading: 'Featured', avatarUrl: 'https://cdn.example.com/avatar.jpg',
      cards: section.cards.map(card => ({ ...card, imageUrl: 'https://cdn.example.com/post.jpg' })),
    }));
    const clean = validateCreatorHub(hub);
    expect(clean).toMatchObject({ coverUrl: hub.coverUrl, sections: hub.sections.map(section => ({
      coverUrl: section.coverUrl, titleOverride: section.titleOverride, contentHeading: section.contentHeading,
    })) });
    expect(validateCreatorHub(clean)).toEqual(clean);
    const draft = createCreatorHubDraft(clean);
    expect(draft.componentsV2[0]).toMatchObject({ id: 'hub-cover', items: [{ url: hub.coverUrl }] });
    expect(draft.componentsV2.map(block => block.type)).toEqual(['media_gallery', 'container', 'container', 'container', 'container']);
    const preview = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft });
    expect(preview.errors).toEqual([]);
    const payload = JSON.stringify(preview.discordPayload);
    expect(payload).toContain('Featured');
    expect(payload).toContain('https://cdn.example.com/cover-3.jpg');
    expect(payload).not.toContain('"description":');
    expect(() => validateCreatorHub({ ...hub, coverUrl: 'http://example.org/a.png' })).toThrow(/HTTPS/);
  });

  it('rejects impossible counts, unsafe links, and empty handles before storage', () => {
    const fixture = hubFixture();
    expect(() => validateCreatorHub({ ...fixture, sections: [...fixture.sections, fixture.sections[0]] })).toThrow(/at most 4/);
    for (const url of ['javascript:alert(1)', 'https://credential:pass@example.com', 'https://discord.com/api/v10/webhooks/123/token']) {
      fixture.sections[0].cards[0].url = url;
      expect(() => validateCreatorHub(fixture)).toThrow(/HTTPS/);
    }
    fixture.sections[0].handle = '@';
    fixture.sections[0].cards[0].url = 'https://example.com';
    expect(() => validateCreatorHub(fixture)).toThrow(/needs a handle/);
  });

  it('can reload every normalized saved value without changing it', () => {
    const fixture = hubFixture();
    fixture.sections[0].handle = 'x'.repeat(60);
    fixture.sections[0].cards[0].url = 'https://EXAMPLE.com';
    const clean = validateCreatorHub(fixture);
    expect(clean.sections[0].handle).toBe('@' + 'x'.repeat(60));
    expect(clean.sections[0].cards[0].url).toBe('https://example.com/');
    expect(validateCreatorHub(clean)).toEqual(clean);
    fixture.sections[0].cards[0].url = 'https://example.com/' + '\u{1F680}'.repeat(100);
    expect(() => validateCreatorHub(fixture)).toThrow(/HTTPS/);
  });
});

it('keeps editorial titles and hidden posts separate from replaceable automatic feed data', () => {
  const fixture = hubFixture();
  const section = fixture.sections[0];
  section.mode = 'automatic';
  section.profileUrl = 'https://www.youtube.com/@examplecreator';
  section.cardOverrides = [
    { url: section.cards[0].url, title: 'My own title', imageUrl: 'https://example.com/custom.webp' },
    { url: section.cards[1].url, hidden: true },
  ];
  const saved = validateCreatorHub(fixture);
  const refreshed = { ...saved.sections[0], cards: saved.sections[0].cards.map(card => ({ ...card, title: 'Source refreshed' })) };
  expect(visibleCreatorCards(refreshed).map(card => card.title)).toEqual(['My own title', 'Source refreshed']);
  expect(JSON.stringify(createCreatorHubDraft({ ...saved, sections: [refreshed] }))).toContain('custom.webp');
  expect(refreshed.cards).toHaveLength(3);
});

it('keeps the pinned display order, accepts overrides, and leaves room for a fresh eligible item without duplicate links', () => {
  const [fresh, alsoFresh, lastFresh] = hubFixture().sections[0].cards;
  const aged = { ...fresh, title: 'Aged out', url: 'https://example.com/older' };
  const duplicate = { ...alsoFresh, title: 'Original snapshot' };
  const section = { ...hubFixture().sections[0], profileUrl: 'https://www.youtube.com/@creator', mode: 'automatic' as const,
    pinnedCards: [duplicate, aged], cards: [fresh, alsoFresh, lastFresh],
    cardOverrides: [{ url: aged.url, description: 'Editorial caption' }, { url: fresh.url, hidden: true }],
  };
  const actual = validateCreatorHub({ title: 'Desk', sections: [section] });
  expect(visibleCreatorCards(actual.sections[0])).toEqual([alsoFresh, { ...aged, description: 'Editorial caption' }, lastFresh]);
  const rendered = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft: createCreatorHubDraft(actual) });
  expect(rendered.valid).toBe(true);
  expect(JSON.stringify(rendered.discordPayload)).toContain('Editorial caption');
  expect(() => validateCreatorHub({ title: 'Desk', sections: [{ ...section, pinnedCards: [aged, aged] }] })).toThrow('same post twice');
  expect(() => validateCreatorHub({ title: 'Desk', sections: [{ ...section, pinnedCards: [aged, fresh, alsoFresh] }] })).toThrow('at most 2');
});


it('keeps the creator cover, curated preview strip, and expanded profile list separate', () => {
  const hub = hubFixture();
  hub.creatorName = 'Example creator';
  hub.introduction = 'New videos and streams in one place';
  hub.coverUrl = 'https://cdn.example.com/creator-cover.webp';
  const moreProfiles = Array.from({ length: 8 }, (_, i) => ({ label: 'More ' + (i + 1), url: 'https://example.net/profile/' + i }));
  hub.profileLinks = moreProfiles;
  hub.sections = hub.sections.map((section, i) => ({
    ...section,
    profileUrl: 'https://example.com/profile/' + i,
    titleOverride: 'Profile ' + i,
    coverUrl: 'https://cdn.example.com/account-cover-' + i + '.webp',
    cards: section.cards.map((card, j) => ({ ...card, imageUrl: 'https://cdn.example.com/post-' + i + '-' + j + '.webp' })),
    ...(i === 0 && { previewBannerUrl: 'https://cdn.example.com/recent-strip.webp', postLimit: 2 as const, avatarOverrideUrl: 'https://cdn.example.com/custom-avatar.webp' }),
    ...(i === 1 && { layout: 'links' as const }),
    ...(i === 2 && { postLimit: 0 as const }),
    ...(i === 3 && { layout: 'compact' as const }),
  }));
  const clean = validateCreatorHub(hub);
  expect(validateCreatorHub(clean)).toEqual(clean);
  const draft = createCreatorHubDraft(clean);
  const result = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft });
  expect(result.errors).toEqual([]);
  expect(result.stats.componentCount).toBeLessThanOrEqual(40);
  const blocks = draft.componentsV2;
  expect(blocks[0]).toMatchObject({ id: 'hub-cover', items: [{ url: hub.coverUrl }] });
  expect(blocks[1]).toMatchObject({ id: 'hub-intro', content: expect.stringContaining('More 8') });
  expect(JSON.stringify(blocks[2])).toContain('recent-strip.webp');
  expect(JSON.stringify(blocks[2])).toContain('custom-avatar.webp');
  expect(JSON.stringify(blocks[2])).not.toContain('YouTube post 3');
  expect(JSON.stringify(blocks[3])).toContain('Twitch post 3');
  expect(JSON.stringify(blocks[3])).not.toContain('post-1-');
  expect(JSON.stringify(blocks[4])).not.toContain('TikTok post');
  expect(JSON.stringify(blocks[5])).toContain('post-3-2.webp');
  expect(() => validateCreatorHub({ ...hub, profileLinks: [moreProfiles[0], moreProfiles[0]] })).toThrow(/only once/);
  expect(() => validateCreatorHub({ ...hub, profileLinks: [{ label: 'Duplicate', url: hub.sections[0].profileUrl }] })).toThrow(/already listed/);
  expect(() => validateCreatorHub({ ...hub, sections: [{ ...hub.sections[0], postLimit: 4 }] })).toThrow(/post limit/);
});

it('renders a links-only landing message without requiring a recent-post account', () => {
  const hub = validateCreatorHub({ title: 'Creator links', sections: [], profileLinks: [{ label: 'Bluesky', url: 'https://bsky.app/profile/example.com' }] });
  const result = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft: createCreatorHubDraft(hub) });
  expect(result.valid).toBe(true);
  expect(JSON.stringify(result.discordPayload)).toContain('https://bsky.app/profile/example.com');
});

it('renders profile call-to-action and hiding the handle independently per account', () => {
  const fixture = hubFixture();
  fixture.sections[0].profileLinkLabel = 'Watch the channel';
  fixture.sections[0].hideHandle = true;
  const clean = validateCreatorHub(fixture);
  const draft = createCreatorHubDraft(clean);
  const youtube = JSON.stringify(draft.componentsV2[0]);
  expect(youtube).toContain('[Watch the channel]');
  expect(youtube).not.toContain('@my');
  expect(JSON.stringify(draft.componentsV2[1])).toMatch(/@my\\+_handle/);
  expect(clean.sections[1].accent).toBe(fixture.sections[1].accent);
});
