import { describe, expect, it } from 'vitest';
import { makeStudioShelfDraft, readStudioShelf, studioShelfKey, writeStudioShelf } from '../src/lib/studio-draft-shelf';
import type { StudioShelfDraft } from '../src/lib/studio-draft-shelf';

const first: StudioShelfDraft = {
  id: '00000000-0000-0000-0000-000000000001', name: '  Launch   Note  ', savedAt: '2026-12-08T10:00:00.000Z',
  mode: 'components_v2',
  payload: {
    content: 'Classic draft', embeds: [{ id: 'a', title: '', fields: [] }], linkButtons: [], attachments: [{ mediaAssetId: 'asset1', filename: 'poster.webp' }],
    componentsV2: [{ id: 'b', type: 'container', blocks: [{ id: 'c', type: 'media_gallery', items: [{ id: 'd', url: '{{media.imageUrl}}' }] }] }],
  },
  sampleVars: { 'media.imageUrl': 'https://example.com/image.webp' },
};

describe('Studio draft shelf', () => {
  it('keeps editable classic and V2 drafts and references while dropping unsupported runtime and delivery fields', () => {
    const rowWithDeliveryData = {
      ...first, channelId: 'private', webhookToken: 'dedicated-secret',
      payload: { ...first.payload, allowedMentions: ['role'], attachments: [{ ...first.payload.attachments[0], contents: 'base64' }] },
    };
    const clean = makeStudioShelfDraft(rowWithDeliveryData);
    expect(clean).toEqual({ ...first, name: 'Launch Note' });
    expect(JSON.stringify(clean)).not.toMatch(/private|base64|dedicated-secret|allowedMentions/);
  });

  it('keeps separate keys for the signed-in account, server and fixture, and rejects absent scope', () => {
    const key = studioShelfKey('account', 'guild', false);
    expect(new Set([key, studioShelfKey('other', 'guild', false), studioShelfKey('account', 'other', false), studioShelfKey('account', 'guild', true)]).size).toBe(4);
    expect(studioShelfKey(undefined, 'guild', true)).toBeNull();
  });

  it('handles a broken row without replacing the other entries or returning duplicates', () => {
    const good = makeStudioShelfDraft(first);
    const raw = JSON.stringify([false, good, { ...good, id: '00000000-0000-0000-0000-000000000002', name: 'launch note' }]);
    expect(readStudioShelf({ getItem: () => raw, setItem: () => {} }, 'key')).toEqual([good]);
  });

  it('rejects temporary media, credential-bearing URLs, oversized drafts and overfull lists', () => {
    for (const imageUrl of ['blob:https://example.com/blob', 'data:image/png;base64,AAAA', 'https://discord.com/api/webhooks/id/token', 'https://example.com/?token=secret']) {
      expect(() => makeStudioShelfDraft({ ...first, payload: { ...first.payload, embeds: [{ id: 'a', imageUrl, fields: [] }] } })).toThrow(/URL/);
    }
    expect(() => makeStudioShelfDraft({ ...first, payload: { ...first.payload, content: 'x'.repeat(50_000) } })).toThrow('too large');
    expect(() => writeStudioShelf({ getItem: () => null, setItem: () => {} }, 'key', Array(13).fill(first))).toThrow('full');
  });
});

