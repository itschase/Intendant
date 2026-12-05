import type { EmbedMessageDraft, SocialAlertMessage, SocialProviderId, TemplateSampleVariables } from './types';

export function socialMessagePreset(provider: SocialProviderId, layout: SocialAlertMessage['layout'] = 'card'): SocialAlertMessage {
  const entries: Record<SocialProviderId, [string, string, string]> = {
    youtube: ['New video from {{author.name}}', '**{{event.title}}**', 'Watch on YouTube'],
    twitch: ['{{author.name}} is live', '**{{event.title}}**', 'Watch on Twitch'],
    kick: ['{{author.name}} is live', '**{{event.title}}**', 'Watch on Kick'],
    rss: ['New from {{source.name}}', '**{{event.title}}**', 'Read update'],
    github: ['New release from {{source.name}}', '**{{event.title}}**', 'View release'],
    bluesky: ['New post from {{author.name}}', '{{event.title}}', 'View post'],
  };
  const [title, body, linkLabel] = entries[provider];
  return { layout, title, body: layout === 'compact' ? '' : body, linkLabel, accentColor: '#52525b' };
}

export function readSocialAlertMessage(value: unknown): SocialAlertMessage | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if ((v.layout !== 'card' && v.layout !== 'compact') ||
      typeof v.title !== 'string' || v.title.length > 250 ||
      typeof v.body !== 'string' || v.body.length > 3000 ||
      typeof v.linkLabel !== 'string' || v.linkLabel.length > 80 ||
      typeof v.accentColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(v.accentColor)) return null;
  if (v.introText !== undefined && (typeof v.introText !== 'string' || v.introText.length > 500)) return null;
  if (v.showThumbnail !== undefined && typeof v.showThumbnail !== 'boolean') return null;
  return { layout: v.layout, title: v.title.trim(), body: v.body.trim(), linkLabel: v.linkLabel.trim(), accentColor: v.accentColor,
    ...(typeof v.introText === 'string' && v.introText.trim() ? { introText: v.introText.trim() } : {}),
    ...(typeof v.showThumbnail === 'boolean' ? { showThumbnail: v.showThumbnail } : {}) };
}

export function buildSocialAlertDraft(message: SocialAlertMessage): EmbedMessageDraft & { socialMessage: SocialAlertMessage } {
  const title = message.title.trim();
  const heading = title ? (message.layout === 'card' ? '## ' + title : '**' + title + '**') : '';
  const content = [heading, message.body.trim()].filter(Boolean).join('\n');
  const components: EmbedMessageDraft['componentsV2'] = [];
  if (content) components.push({ id: 'social-text', type: 'text_display', content });
  if (message.linkLabel) components.push({
    id: 'social-link', type: 'action_row',
    buttons: [{ id: 'social-cta', label: message.linkLabel, url: '{{event.url}}' }],
  });
  return {
    socialMessage: message, content: '', embeds: [], linkButtons: [], attachments: [],
    componentsV2: [
      ...(message.introText?.trim() ? [{ id: 'social-intro', type: 'text_display' as const, content: message.introText.trim() }] : []),
      ...(message.layout === 'card' && components.length > 0
        ? [{ id: 'social-card', type: 'container' as const, accentColorHex: message.accentColor, blocks: components }]
        : components),
    ],
  };
}

// Older YouTube card snapshots did not carry a media block. Add the event's
// artwork at render time so no saved rule has to be recreated or migrated.
export function withYouTubeAlertThumbnail(draft: EmbedMessageDraft, url: string, title?: string): EmbedMessageDraft {
  const message = readSocialAlertMessage((draft as EmbedMessageDraft & { socialMessage?: unknown }).socialMessage);
  if (!message || !(message.showThumbnail ?? message.layout === 'card')) return draft;
  if (!/^https:\/\/i\.ytimg\.com\/vi\/[A-Za-z0-9_-]{11}\/(?:mqdefault|hqdefault|sddefault|maxresdefault)\.jpg$/.test(url)) return draft;
  const gallery: EmbedMessageDraft['componentsV2'][number] = {
    id: 'social-video-cover', type: 'media_gallery',
    items: [{ id: 'social-video-cover-image', url, description: title ? ('YouTube thumbnail: ' + title).slice(0, 160) : 'YouTube video thumbnail' }],
  };
  const insert = (blocks: EmbedMessageDraft['componentsV2']) => {
    if (blocks.some((block) => block.type === 'media_gallery')) return blocks;
    const action = blocks.findIndex((block) => block.type === 'action_row');
    const pos = action === -1 ? blocks.length : action;
    return [...blocks.slice(0, pos), gallery, ...blocks.slice(pos)];
  };
  if (message.layout === 'card') {
    const componentsV2 = draft.componentsV2.map((block) =>
      block.type === 'container' && block.id === 'social-card' ? { ...block, blocks: insert(block.blocks) } : block);
    if (!componentsV2.some((block) => block.type === 'container' && block.id === 'social-card')) {
      componentsV2.push({ id: 'social-card', type: 'container', accentColorHex: message.accentColor, blocks: [gallery] });
    }
    return { ...draft, componentsV2 };
  }
  return { ...draft, componentsV2: insert(draft.componentsV2) };
}

export function socialAlertPreviewVars(provider: SocialProviderId): TemplateSampleVariables {
  const data: Record<SocialProviderId, [string, string, string]> = {
    youtube: ['Example Creator', 'Behind the scenes: our latest update', 'https://www.youtube.com/watch?v=jNQXAC9IVRw'],
    twitch: ['ExampleStreamer', 'Community game night', 'https://www.twitch.tv/twitch'],
    kick: ['ExampleStreamer', 'Community game night', 'https://kick.com/'],
    rss: ['Example News', 'A new article is available', 'https://example.com/article'],
    github: ['example/project', 'Version 2.0 is available', 'https://github.com/'],
    bluesky: ['Example Creator', 'A new post is available', 'https://bsky.app/'],
  };
  const [name, title, url] = data[provider];
  return { 'event.title': title, 'event.url': url, 'author.name': name,
    'source.name': provider === 'youtube' ? 'YouTube' : provider.charAt(0).toUpperCase() + provider.slice(1),
    'source.handle': '@example', 'event.summary': 'The latest update from ' + name,
    'event.category': provider === 'youtube' ? 'YouTube Upload' : 'Creator Activity',
    'event.type': provider === 'youtube' ? 'upload' : 'post', 'timestamp.iso': '2026-01-01T00:00:00Z',
    ...(provider === 'youtube' ? { 'media.thumbnail_url': 'https://i.ytimg.com/vi/jNQXAC9IVRw/mqdefault.jpg' } : {}) };
}
