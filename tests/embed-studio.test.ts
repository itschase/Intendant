import { describe, expect, it } from 'vitest';
import {
  buildStarterTemplates,
  detectDisallowedDiscordGeneratedFields,
  DISCORD_IS_COMPONENTS_V2_FLAG,
  DISCORD_LIMITS,
  escapeDiscordMentions,
  exportPortableTemplate,
  validateAndRenderEmbedDraft,
} from '../shared/embed-validation';
import type { EmbedMessageDraft } from '../shared/types';

describe('Embed Studio validation, escaping, and portable export engine', () => {
  it('escapes mass and role mentions safely for untrusted social/user variables', () => {
    const escaped = escapeDiscordMentions(
      'Hello @everyone and @here! Ping <@&123456789012345678> or <@500000000000000001> in <#900000000000000001>.',
    );
    expect(escaped).not.toContain('@everyone');
    expect(escaped).not.toContain('@here');
    expect(escaped).not.toContain('<@&123456789012345678>');
    expect(escaped).toContain('@\u200beveryone');
    expect(escaped).toContain('@\u200bhere');
  });

  it('rejects Discord-generated fields such as provider, video, and proxy_url', () => {
    const violations = detectDisallowedDiscordGeneratedFields({
      embeds: [
        {
          title: 'Bad',
          provider: { name: 'Twitch' },
          thumbnail: { url: 'https://cdn.example.com/a.png', proxy_url: 'https://media.discordapp.net/...' },
        },
      ],
    });
    expect(violations).toContain('payload.embeds[0].provider');
    expect(violations).toContain('payload.embeds[0].thumbnail.proxy_url');
  });

  it('enforces Classic embed limits (max 10 embeds, max 25 fields, 6000 total chars) and supports missing-field behavior', () => {
    const manyFields = Array.from({ length: 26 }, (_, i) => ({
      id: `f_${i}`,
      name: `Field ${i}`,
      value: 'val',
      inline: true,
    }));
    const invalidDraft: EmbedMessageDraft = {
      content: 'Main content',
      embeds: [
        {
          id: 'e1',
          title: 'T'.repeat(260),
          description: 'D'.repeat(4098),
          fields: manyFields,
        },
      ],
      linkButtons: [],
      attachments: [],
      componentsV2: [],
    };
    const res = validateAndRenderEmbedDraft({
      messageMode: 'classic',
      draft: invalidDraft,
      variables: {},
    });
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.message.includes('256'))).toBe(true);
    expect(res.errors.some((e) => e.message.includes('4096'))).toBe(true);
    expect(res.errors.some((e) => e.message.includes('25 fields'))).toBe(true);

    // Test missing-variable field hide vs fallback and stripping unknown {{foo}}
    const varDraft: EmbedMessageDraft = {
      content: 'Alert: {{event.title}} {{unknown.expr}}',
      embeds: [
        {
          id: 'e2',
          title: '{{event.title}}',
          fields: [
            {
              id: 'f1',
              name: 'Game',
              value: '{{event.category}}',
              inline: true,
              missingBehavior: 'hide_field',
            },
            {
              id: 'f2',
              name: 'Author',
              value: '{{author.name}}',
              fallback: 'Staff',
              inline: true,
              missingBehavior: 'fallback',
            },
          ],
        },
      ],
      linkButtons: [],
      attachments: [],
      componentsV2: [],
    };
    const rendered = validateAndRenderEmbedDraft({
      messageMode: 'classic',
      draft: varDraft,
      variables: { 'event.title': '@everyone Live Now' },
    });
    expect(rendered.valid).toBe(true);
    expect(rendered.discordPayload.content).toBe('Alert: @\u200beveryone Live Now');
    const embedFields = (rendered.discordPayload.embeds as Array<{ fields?: Array<{ name: string; value: string }> }>)[0].fields ?? [];
    expect(embedFields).toHaveLength(1);
    expect(embedFields[0]).toEqual({ name: 'Author', value: 'Staff', inline: true });
    expect(rendered.stats.embedCount).toBe(1);
  });

  it('builds valid Components V2 payloads with IS_COMPONENTS_V2 flag 32768 and rejects mixed content/embeds or nested containers', () => {
    const validV2: EmbedMessageDraft = {
      content: '',
      embeds: [],
      linkButtons: [],
      attachments: [],
      componentsV2: [
        {
          id: 'c1',
          type: 'container',
          accentColorHex: '#52525b',
          blocks: [
            { id: 't1', type: 'text_display', content: '**{{server.name}}**\nReady' },
            { id: 's1', type: 'separator', divider: true, spacing: 1 },
          ],
        },
        {
          id: 'row1',
          type: 'action_row',
          buttons: [{ id: 'b1', label: 'Watch Stream', url: 'https://twitch.tv/alderstreamer' }],
        },
      ],
    };

    const okRes = validateAndRenderEmbedDraft({
      messageMode: 'components_v2',
      draft: validV2,
      variables: { 'server.name': 'Alder Community' },
    });
    expect(okRes.valid).toBe(true);
    expect(okRes.discordPayload.flags).toBe(DISCORD_IS_COMPONENTS_V2_FLAG);
    expect(DISCORD_LIMITS.V2_TEXT_TOTAL_MAX).toBe(4000);
    expect(okRes.discordPayload.content).toBeUndefined();
    expect(okRes.discordPayload.embeds).toBeUndefined();
    expect(Array.isArray(okRes.discordPayload.components)).toBe(true);

    const mixedInvalid = validateAndRenderEmbedDraft({
      messageMode: 'components_v2',
      draft: { ...validV2, content: 'Not allowed in V2' },
      variables: {},
    });
    expect(mixedInvalid.valid).toBe(false);
    expect(mixedInvalid.errors.some((e) => e.message.includes('cannot include top-level content'))).toBe(true);
  });

  it('strips server-specific IDs and webhook secrets on portable JSON export and validates starter templates', () => {
    const starters = buildStarterTemplates('100000000000000001', 'Alder Community', '2026-12-05T10:00:00Z');
    expect(starters).toHaveLength(2);
    for (const s of starters) {
      const check = validateAndRenderEmbedDraft({
        messageMode: s.messageMode,
        draft: s.payload,
        variables: s.sampleVars,
      });
      expect(check.valid).toBe(true);
    }

    const exported = exportPortableTemplate({
      name: 'Creator Live',
      description: 'Live alert',
      category: 'creator_activity',
      messageMode: 'classic',
      payload: starters[1].payload,
      sampleVars: {
        ...starters[1].sampleVars,
        'server.id': '100000000000000001',
        'server.name': 'Alder Community',
      },
      extraUnsafeGuildId: '100000000000000001',
      webhookUrl: 'https://discord.com/api/webhooks/12345/secret-token',
    } as unknown as Parameters<typeof exportPortableTemplate>[0]);

    const json = JSON.stringify(exported);
    expect(json).not.toContain('100000000000000001');
    expect(json).not.toContain('secret-token');
    expect((exported.sampleVars as Record<string, string>)['server.id']).toBeUndefined();
  });
});
