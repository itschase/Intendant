import { expect, it } from 'vitest';
import { parseCreatorFeedSource } from '../shared/creator-feed-sources';
import { validateCreatorHub } from '../shared/creator-hub';

it('normalizes Facebook aliases to the same numeric public profile without enabling post imports', () => {
  const canonical = 'https://www.facebook.com/profile.php?id=61576283694354';
  const fromLink = parseCreatorFeedSource('https://www.facebook.com/people/Chadshawnn/61576283694354/?tracking=1');
  expect(fromLink).toEqual({ platform: 'Facebook', url: canonical, handle: 'Chadshawnn', automatic: false });
  expect(parseCreatorFeedSource(canonical + '&mibextid=abc')?.url).toBe(canonical);
  expect(parseCreatorFeedSource(canonical + '&id=999999')).toBeNull();
  expect(parseCreatorFeedSource('https://www.facebook.com/share/17L73AkVy3/')).toBeNull();
  expect(parseCreatorFeedSource('https://www.facebook.com/watch/?v=61576283694354')).toBeNull();
  const section = { ...fromLink, accent: '#1877F2', subtitle: '', profileUrl: canonical, mode: 'links', cards: [], refreshPublicAvatar: true };
  expect(validateCreatorHub({ title: 'Hub', sections: [section] }).sections[0]).toMatchObject({ mode: 'links', refreshPublicAvatar: true, cards: [] });
});
