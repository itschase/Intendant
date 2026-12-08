import type { CreatorHubResponse } from '../../shared/creator-hub';

export const fixtureHubs = new Map<string, CreatorHubResponse>();
export const sampleHub: CreatorHubResponse = {
  version: 0,
  hub: {
    title: 'Social profiles',
    sections: [{
      platform: 'YouTube', handle: '@examplecreator', profileUrl: 'https://example.com/creator', accent: '#5865F2',
      subtitle: 'Videos, streams, and behind the scenes.',
      cards: ['Latest video', 'Behind the scenes', 'Community Q&A'].map((title, index) => ({
        title, description: '', url: `https://example.com/post/${index + 1}`, buttonLabel: 'Watch',
      })),
    }],
  },
};
