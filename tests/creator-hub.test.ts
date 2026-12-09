import { describe, expect, it } from 'vitest';
import { createCreatorDirectoryPage, createCreatorHubCompanionDraft, createCreatorHubDraft, preserveExistingCreatorHubCards, moveCreatorItem, validateCreatorHub, visibleCreatorCards, type CreatorHub } from '../shared/creator-hub';
import { makeCreatorBlueprint, parsePortableBlueprint, prepareBlueprintHub } from '../shared/portable-blueprints';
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
  it('can omit the saved hub title without dropping the creator cover, introduction, or links', () => {
    const hub = validateCreatorHub({
      ...hubFixture(), hideTitle: true, creatorName: 'Creator', introduction: 'Welcome!',
      coverUrl: 'https://cdn.example.com/hub.webp', profileLinks: [{ label: 'Shop', url: 'https://shop.example.com/' }],
    });
    expect(hub.title).toBe('Creator links');
    const draft = createCreatorHubDraft(hub);
    expect(draft.componentsV2).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'hub-cover', type: 'media_gallery' }),
      expect.objectContaining({ id: 'hub-intro', content: '# Creator\nWelcome!\n### More socials\n[Shop](<https://shop.example.com/>)' }),
    ]));
    const output = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft });
    expect(output.errors).toEqual([]);
    expect(JSON.stringify(output.discordPayload)).not.toContain('Creator links');
    const portable = parsePortableBlueprint(JSON.stringify(makeCreatorBlueprint(hub)));
    expect(portable.kind === 'creator-hub' && prepareBlueprintHub(portable.data)).toMatchObject({ title: 'Creator links', hideTitle: true });

    const noHeading = validateCreatorHub({ ...hubFixture(), hideTitle: true });
    expect(createCreatorHubDraft(noHeading).componentsV2[0].id).toBe('hub-0');
    expect(createCreatorHubDraft(validateCreatorHub({ ...noHeading, hideTitle: false })).componentsV2[0])
      .toMatchObject({ id: 'hub-intro', content: '# Creator links' });
  });

  it('keeps independent account and clickable post order, with a native profile button last', () => {
    const fixture = hubFixture();
    fixture.sections = moveCreatorItem(fixture.sections, 2, -1);
    fixture.sections[0].cards = moveCreatorItem(fixture.sections[0].cards, 2, -1);
    const draft = createCreatorHubDraft(validateCreatorHub(fixture));
    const preview = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft });
    expect(preview.errors).toEqual([]);
    expect(draft.componentsV2).toHaveLength(6);
    expect(draft.componentsV2[1]).toMatchObject({ id: 'hub-0', blocks: [
      { content: expect.stringMatching(/-# YouTube\n## @my/) },
      { type: 'action_row', buttons: [{ label: '@my_handle on YouTube', url: 'https://example.com/creator' }] },
    ] });
    expect(draft.componentsV2[2]).toMatchObject({ id: 'hub-0-uploads', blocks: [
      { content: expect.stringMatching(/Recent YouTube uploads[\s\S]*YouTube post 1[\s\S]*YouTube post 3[\s\S]*YouTube post 2/) },
    ] });
    expect(draft.componentsV2[3]).toMatchObject({ blocks: [{ content: expect.stringContaining('TikTok') }, {}] });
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
    expect(draft.componentsV2).toHaveLength(9);
    expect(draft.componentsV2[1]).toMatchObject({ id: 'hub-0', blocks: [
      { type: 'section', texts: [expect.stringContaining('Creator 0')], accessory: { type: 'thumbnail', url: 'https://yt3.googleusercontent.com/profile.jpg' } },
      { type: 'action_row', buttons: [{ label: 'Creator 0 on YouTube' }] },
    ] });
    expect(JSON.stringify(draft.componentsV2[2])).toMatch(/Recent YouTube uploads[\s\S]*YouTube post 1[\s\S]*YouTube post 3/);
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
    expect(draft.componentsV2.map(block => block.type)).toEqual(['media_gallery', 'text_display', 'container', 'container', 'container', 'container', 'container']);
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
    expect(() => validateCreatorHub({ ...fixture, sections: null })).toThrow(/profiles must be an array/);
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
  expect(JSON.stringify(blocks[3])).toContain('recent-strip.webp');
  expect(JSON.stringify(blocks[2])).toContain('custom-avatar.webp');
  expect(JSON.stringify(blocks[2])).not.toContain('YouTube post 3');
  expect(JSON.stringify(blocks[4])).toContain('Twitch post 3');
  expect(JSON.stringify(blocks[4])).not.toContain('post-1-');
  expect(JSON.stringify(blocks[5])).not.toContain('TikTok post');
  expect(JSON.stringify(blocks[6])).toContain('post-3-2.webp');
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
  const youtube = JSON.stringify(draft.componentsV2[1]);
  expect(youtube).toContain('"label":"Watch the channel"');
  expect(youtube).not.toContain('@my');
  expect(JSON.stringify(draft.componentsV2.find(block => block.id === 'hub-1'))).toMatch(/@my\\+_handle/);
  expect(clean.sections[1].accent).toBe(fixture.sections[1].accent);
});

it('fits five populated profiles, their artwork and all post destinations at the Discord component limit', () => {
  const hub = hubFixture();
  hub.coverUrl = 'https://cdn.example.com/hub.webp';
  hub.creatorName = 'Creator';
  hub.sections.push({ ...hub.sections[0], platform: 'Kick' });
  hub.sections = hub.sections.map((section, i) => ({
    ...section, profileUrl: 'https://example.com/profile/' + i,
    coverUrl: 'https://cdn.example.com/cover-' + i + '.webp',
    cards: section.cards.map((card, j) => ({
      ...card, url: 'https://example.com/post/' + i + '/' + j, imageUrl: 'https://cdn.example.com/post-' + i + '-' + j + '.webp',
    })),
  }));
  const clean = validateCreatorHub(hub);
  const draft = createCreatorHubDraft(clean);
  const verified = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft });
  expect(verified.errors).toEqual([]);
  expect(verified.stats.componentCount).toBeLessThanOrEqual(40);
  const payload = JSON.stringify(verified.discordPayload);
  clean.sections.forEach((section, i) => {
    const card = draft.componentsV2.find(block => block.id === 'hub-' + i)!;
    expect(card.type).toBe('container');
    if (card.type === 'container') expect(card.blocks.at(-1)).toMatchObject({
      type: 'action_row', buttons: [{ label: '@my_handle on ' + section.platform, url: section.profileUrl }],
    });
    expect(payload).toContain(section.coverUrl);
    section.cards.forEach(post => expect(payload).toContain(post.url));
  });
});
it('preserves authored captions when the message exceeds the text budget and surfaces validation', () => {
  const hub = hubFixture();
  hub.sections.push({ ...hub.sections[0], platform: 'Kick' });
  hub.sections = hub.sections.map((section, i) => ({
    ...section, profileUrl: 'https://example.com/profile/' + i,
    cards: section.cards.map((card, j) => ({
      ...card, description: 'Authored caption ' + 'x'.repeat(100) + i + j,
      url: 'https://example.com/post/' + i + '/' + j + '?ref=' + 'a'.repeat(300),
    })),
  }));
  const clean = validateCreatorHub(hub);
  const draft = createCreatorHubDraft(clean);
  const rendered = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft });
  expect(rendered.valid).toBe(false);
  expect(rendered.errors.some(error => error.message.includes('4000 characters'))).toBe(true);
  clean.sections.forEach(section => section.cards.forEach(post => expect(JSON.stringify(draft)).toContain(post.description)));
});

it('keeps evergreen YouTube art separate and gives the newest video one widescreen image and an exact native Watch button', () => {
  const hub = hubFixture();
  const [original] = hub.sections;
  const cover = 'https://example.com/youtube-cover.webp';
  const lead = {
    title: 'Latest upload', description: '', url: 'https://www.youtube.com/watch?v=abcdefghijk&t=15',
    buttonLabel: 'Watch', imageUrl: 'https://i.ytimg.com/vi/abcdefghijk/maxresdefault.jpg',
  };
  const older = { ...lead, title: 'Earlier upload', url: 'https://www.youtube.com/watch?v=123456789aa', imageUrl: 'https://i.ytimg.com/vi/123456789aa/mqdefault.jpg' };
  hub.sections[0] = { ...original, profileUrl: 'https://www.youtube.com/@creator', coverUrl: cover, cards: [lead, older] };
  const clean = validateCreatorHub(hub);
  const draft = createCreatorHubDraft(clean);
  const logoCard = draft.componentsV2.find(block => block.id === 'hub-0');
  const uploads = draft.componentsV2.find(block => block.id === 'hub-0-uploads');
  expect(JSON.stringify(logoCard)).toContain(cover);
  expect(JSON.stringify(logoCard)).not.toContain(lead.imageUrl);
  expect(uploads).toMatchObject({
    blocks: [
      { type: 'text_display', content: '-# Recent YouTube uploads\n**Latest upload**' },
      { type: 'media_gallery', items: [{ url: lead.imageUrl }] },
      { type: 'action_row', buttons: [{ url: lead.url, label: 'Watch video' }] },
      { type: 'text_display', content: expect.stringContaining(older.url) },
    ],
  });
  expect(JSON.stringify(uploads)).not.toContain(older.imageUrl);
  const payload = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft });
  expect(payload.errors).toEqual([]);
  expect(JSON.stringify(payload.discordPayload)).toContain('"style":5,"label":"Watch video","url":"' + lead.url + '"');
  const refreshed = createCreatorHubDraft({ ...clean, sections: [{ ...clean.sections[0], cards: [older] }, ...clean.sections.slice(1)] });
  expect(refreshed.componentsV2.find(block => block.id === 'hub-0')).toEqual(logoCard);
  expect(JSON.stringify(refreshed.componentsV2.find(block => block.id === 'hub-0-uploads'))).toContain(older.imageUrl);
});

it('keeps the same featured layout for both YouTube channels as the Discord component budget runs low', () => {
  const template = hubFixture().sections[0];
  const profiles = ['YouTube', 'YouTube', 'Twitch', 'Kick', 'Instagram'];
  const hub = validateCreatorHub({ title: 'Socials', sections: profiles.map((platform, i) => ({
    ...template, platform, handle: 'creator' + i,
    profileUrl: 'https://example.com/creator-' + i,
    avatarUrl: 'https://example.com/photo-' + i + '.webp',
    cards: i < 2 ? [{
      title: 'Featured video ' + i, description: '', buttonLabel: 'Watch',
      url: 'https://youtu.be/' + ['cg8F68vxWjk', 'uzhHbl1dnJc'][i],
      imageUrl: 'https://example.com/featured-' + i + '.webp',
    }] : [],
  })) });
  const draft = createCreatorHubDraft(hub);
  expect(validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft }).errors).toEqual([]);
  for (const [i, video] of ['cg8F68vxWjk', 'uzhHbl1dnJc'].entries()) {
    const uploads = draft.componentsV2.find(block => block.id === 'hub-' + i + '-uploads');
    expect(uploads).toMatchObject({ blocks: [
      { type: 'text_display', content: '-# Recent YouTube uploads\n**[Featured video ' + i + '](<https://youtu.be/' + video + '>)**' },
      { type: 'media_gallery', items: [{ url: 'https://example.com/featured-' + i + '.webp' }] },
    ] });
  }
});

it('retains both YouTube avatars alongside approved lead artwork in a five-account hub', () => {
  const account = (i: number) => ({
    platform: i < 2 ? 'YouTube' : ['Twitch', 'Kick', 'Instagram'][i - 2],
    handle: 'creator' + i, mode: 'links' as const, accent: '#778899', subtitle: '',
    profileUrl: ['https://www.youtube.com/@creator0', 'https://www.youtube.com/@creator1', 'https://www.twitch.tv/creator2', 'https://kick.com/creator3', 'https://www.instagram.com/creator4/'][i], avatarUrl: 'https://example.com/photo-' + i + '.webp',
    ...(i === 2 || i === 3 ? { coverUrl: 'https://example.com/cover-' + i + '.webp' } : {}),
    cards: i < 2 ? [{ title: 'Video ' + i, description: '', buttonLabel: 'Watch',
      url: 'https://www.youtube.com/watch?v=' + ['cg8F68vxWjk', 'uzhHbl1dnJc'][i],
      imageUrl: 'https://example.com/lead-' + i + '.webp' }] : [],
  });
  const draft = createCreatorHubDraft(validateCreatorHub({ title: 'Socials', sections: Array.from({ length: 5 }, (_, i) => account(i)) }));
  const result = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft });
  expect(result.valid).toBe(true);
  const json = JSON.stringify(result.discordPayload);
  for (let i = 0; i < 5; i++) expect(json).toContain('photo-' + i + '.webp');
  expect(json).toContain('lead-0.webp');
  expect(json).toContain('lead-1.webp');
});

it('ignores the discontinued separate logo badge on older saved hubs', () => {
  const hub = hubFixture();
  const section = hub.sections[0];
  const source = 'https://i.ytimg.com/vi/cg8F68vxWjk/maxresdefault.jpg';
  const clean = validateCreatorHub({ ...hub, sections: [{
    ...section,
    postBrand: { placement: 'below', variant: 'white' },
    cards: [{ ...section.cards[0], url: 'https://youtu.be/cg8F68vxWjk', imageUrl: source }],
  }] });
  expect(clean.sections[0]).not.toHaveProperty('postBrand');
  const draft = createCreatorHubDraft(clean);
  const serialized = JSON.stringify(draft);
  expect(serialized).toContain(source);
  expect(serialized).not.toContain('/creator-brand/');
  expect(serialized).not.toContain('post-brand');
});

it('renders one baked image for the exact featured post and never reuses artwork from a previous upload', () => {
  const sample = hubFixture().sections[0];
  const overlayUrl = 'https://intendant.test/api/media/public/media_12345678/token_12345678';
  const imageUrl = 'https://intendant.test/api/media/public/media_87654321/token_87654321';
  const card = { title: 'Now playing', description: '', buttonLabel: 'Watch',
    url: 'https://youtu.be/cg8F68vxWjk', imageUrl: 'https://i.ytimg.com/vi/cg8F68vxWjk/maxresdefault.jpg' };
  const section = { ...sample, mode: 'automatic', platform: 'YouTube', profileUrl: 'https://www.youtube.com/@creator',
    cards: [card], postArtwork: { overlayUrl }, renderedPostArtwork: { imageUrl, overlayUrl, sourceUrl: card.imageUrl, postUrl: card.url } };
  const render = (selected: typeof section) => JSON.stringify(createCreatorHubDraft(validateCreatorHub({ title: 'Hub', sections: [selected] })));
  expect(render(section)).toContain(imageUrl);
  expect(render(section)).not.toContain(overlayUrl);
  expect(render(section)).not.toContain(card.imageUrl);
  const next = { ...card, url: 'https://youtu.be/uzhHbl1dnJc', imageUrl: 'https://i.ytimg.com/vi/uzhHbl1dnJc/maxresdefault.jpg' };
  expect(render({ ...section, cards: [next] })).toContain(next.imageUrl);
  expect(render({ ...section, cards: [next] })).not.toContain(imageUrl);
  expect(render({ ...section, cards: [next], renderedPostArtwork: { ...section.renderedPostArtwork, sourceUrl: next.imageUrl, postUrl: next.url } })).toContain(imageUrl);
});

it('keeps all five native profile buttons and both YouTube lead images when the Hub has eight profiles', () => {
  const base = hubFixture().sections[0];
  const platforms = ['YouTube', 'YouTube', 'Twitch', 'Kick', 'Instagram', 'Facebook', 'X', 'Snapchat'];
  const hub = validateCreatorHub({ title: 'Socials', sections: platforms.map((platform, i) => ({
    ...base, platform, handle: 'profile' + i, profileUrl: 'https://example.com/accounts/' + i, displayName: 'Account ' + i,
    avatarUrl: 'https://example.com/photos/' + i + '.webp',
    ...(i === 2 || i === 3 ? { coverUrl: 'https://example.com/cover-' + i + '.webp' } : {}),
    cards: i < 2 ? [{ title: 'Featured video ' + i, description: '', buttonLabel: 'Watch',
      url: 'https://youtu.be/' + ['cg8F68vxWjk', 'uzhHbl1dnJc'][i], imageUrl: 'https://example.com/featured-' + i + '.webp' }] : [],
  })) });
  for (const separate of [false, true]) {
    const draft = createCreatorHubDraft(hub, separate);
    const result = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft });
    expect(result.errors).toEqual([]);
    const cards = (result.discordPayload.components as Array<{type: number; components: unknown[]}>).filter(block =>
      block.type === 17 && JSON.stringify(block).includes('https://example.com/accounts/'));
    for (let i = 0; i < 5; i++) {
      const featured = draft.componentsV2.find(block => block.id === 'hub-' + i);
      expect(JSON.stringify(featured)).toContain('## @profile' + i);
      expect(JSON.stringify(featured)).toContain('-# ' + platforms[i]);
      expect(cards.some(card => card.components.some(row =>
        JSON.stringify(row).includes(JSON.stringify({type: 2, style: 5, label: 'Account ' + i + ' on ' + platforms[i], url: 'https://example.com/accounts/' + i}))))).toBe(true);
    }
    for (const i of [0, 1]) {
      expect(JSON.stringify(draft)).toContain('featured-' + i + '.webp');
      expect(JSON.stringify(draft)).toContain('Featured video ' + i);
    }
  }
  const companion = createCreatorHubCompanionDraft(hub);
  for (let i = 5; i < platforms.length; i++) expect(JSON.stringify(companion)).toContain('https://example.com/photos/' + i + '.webp');
});

it('keeps every profile link when featured covers leave no room for every extra portrait', () => {
  const base = hubFixture().sections[0];
  const input = { title: 'Socials', coverUrl: 'https://example.com/hub-cover.webp', sections: Array.from({ length: 12 }, (_, i) => ({
    ...base, platform: i < 2 ? 'YouTube' : 'Profile', handle: 'profile' + i,
    profileUrl: 'https://example.com/profile/' + i, avatarUrl: 'https://example.com/avatar/' + i + '.webp',
    coverUrl: 'https://example.com/cover/' + i + '.webp', cards: [],
  })) };
  const draft = createCreatorHubDraft(validateCreatorHub(input));
  expect(validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft }).errors).toEqual([]);
  const payload = JSON.stringify(draft);
  expect(payload).toContain('https://example.com/hub-cover.webp');
  for (let i = 0; i < input.sections.length; i++) {
    expect(payload).toContain('https://example.com/profile/' + i + (i < 5 ? '"' : '>'));
    if (i < 5) expect(payload).toContain('https://example.com/cover/' + i + '.webp');
  }
});

it('paginates long and large profile directories without capping the stored profile count', () => {
  const base = hubFixture().sections[0];
  const sections = Array.from({ length: 27 }, (_, i) => ({
    ...base, platform: 'Profile', handle: 'account' + i, profileUrl: 'https://example.com/' + i + '/' + 'x'.repeat(460),
    avatarUrl: 'https://example.com/avatar/' + i + '.webp', cards: [],
  }));
  const hub = validateCreatorHub({ title: 'Socials', sections });
  expect(hub.sections).toHaveLength(27);
  const draft = createCreatorHubDraft(hub);
  expect(validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft }).errors).toEqual([]);
  expect(JSON.stringify(draft)).toContain('All profiles');
  expect(JSON.stringify(draft)).not.toContain(sections.at(-1)!.profileUrl);
  const firstPage = createCreatorDirectoryPage(hub, 0);
  expect(firstPage.pageCount).toBeGreaterThan(3);
  for (let i = 0; i < firstPage.pageCount; i++) {
    const page = createCreatorDirectoryPage(hub, i);
    expect(validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft: page.draft }).errors).toEqual([]);
  }
  const lastPage = createCreatorDirectoryPage(hub, 999);
  expect(lastPage.page).toBe(firstPage.pageCount - 1);
  expect(JSON.stringify(lastPage.draft)).toContain(sections.at(-1)!.profileUrl);
});

it('places only Facebook, X and Snapchat in separate native V2 cards in a second message', () => {
  const base = hubFixture().sections[0];
  const platforms = ['YouTube', 'YouTube', 'Twitch', 'Kick', 'Instagram', 'Facebook', 'X', 'Snapchat'];
  const hub = validateCreatorHub({ title: 'Socials', sections: platforms.map((platform, i) => ({
    ...base, platform, handle: '@profile' + i, profileUrl: 'https://example.com/profiles/' + i,
    avatarUrl: i === 5 ? '' : 'https://example.com/photos/' + i + '.webp', cards: [],
  })) });
  const legacy = createCreatorHubDraft(hub);
  const primary = createCreatorHubDraft(hub, true);
  const companion = createCreatorHubCompanionDraft(hub);
  expect(primary.componentsV2).toEqual(legacy.componentsV2.filter(block => block.id !== 'hub-directory'));
  expect(companion).not.toBeNull();
  const output = (draft: NonNullable<typeof companion>) => validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft });
  expect(output(primary).errors).toEqual([]);
  const paired = output(companion!);
  expect(paired.errors).toEqual([]);
  expect(paired.discordPayload.components).toEqual(platforms.slice(5).map((platform, i) => expect.objectContaining({
    type: 17,
    components: [
      expect.objectContaining({ type: i ? 9 : 10 }),
      { type: 1, components: [{ type: 2, style: 5, label: '@profile' + (i + 5) + ' on ' + platform, url: 'https://example.com/profiles/' + (i + 5) }] },
    ],
  })));
  expect(preserveExistingCreatorHubCards(output(legacy).discordPayload, output(primary).discordPayload)).toEqual(output(primary).discordPayload);
  expect(preserveExistingCreatorHubCards(output(primary).discordPayload, output(legacy).discordPayload)).toBeNull();
});
