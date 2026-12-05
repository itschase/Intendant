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
      typeof v.title !== 'string' || !v.title.trim() || v.title.length > 250 ||
      typeof v.body !== 'string' || v.body.length > 3000 ||
      typeof v.linkLabel !== 'string' || v.linkLabel.length > 80 ||
      typeof v.accentColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(v.accentColor)) return null;
  return { layout: v.layout, title: v.title.trim(), body: v.body.trim(), linkLabel: v.linkLabel.trim(), accentColor: v.accentColor };
}

export function buildSocialAlertDraft(message: SocialAlertMessage): EmbedMessageDraft & { socialMessage: SocialAlertMessage } {
  const text = message.layout === 'card' ? '## ' + message.title : '**' + message.title + '**';
  const components: EmbedMessageDraft['componentsV2'] = [
    { id: 'social-text', type: 'text_display', content: [text, message.body].filter(Boolean).join('\n') },
  ];
  if (message.linkLabel) components.push({
    id: 'social-link', type: 'action_row',
    buttons: [{ id: 'social-cta', label: message.linkLabel, url: '{{event.url}}' }],
  });
  return {
    socialMessage: message, content: '', embeds: [], linkButtons: [], attachments: [],
    componentsV2: message.layout === 'card'
      ? [{ id: 'social-card', type: 'container', accentColorHex: message.accentColor, blocks: components }]
      : components,
  };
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
  return { 'event.title': title, 'event.url': url, 'author.name': name, 'source.name': name };
}
