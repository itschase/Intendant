import { createCreatorDirectoryPage, validateCreatorHub } from '../../shared/creator-hub';
import { validateAndRenderEmbedDraft } from '../../shared/embed-validation';
import type { Env } from '../types';
import { isValidSnowflake, jsonResponse } from './http';

type DirectoryInteraction = {
  guild_id?: string;
  channel_id?: string;
  channel?: { id?: string };
  message?: { id?: string; flags?: number };
  member?: { user?: { id?: string } };
  data?: { custom_id?: string };
};
const unavailable = () => jsonResponse({ type: 4, data: { flags: 64, content: 'This profile directory is not available right now.', allowed_mentions: { parse: [] } } });

/** Called only after Discord signature verification. Never reads draft-only or other-server profiles. */
export async function handleCreatorDirectory(payload: DirectoryInteraction, env: Env): Promise<Response> {
  const guild = payload.guild_id ?? '';
  const channel = payload.channel_id ?? payload.channel?.id ?? '';
  const viewer = payload.member?.user?.id ?? '';
  if (![guild, channel, viewer].every(isValidSnowflake)) return unavailable();
  const custom = payload.data?.custom_id ?? '';
  const first = custom === 'ich:0';
  const nav = /^ich:p:(\d{1,5}):(\d{17,20}):(\d{17,20})$/.exec(custom);
  if (!first && (!nav || nav[3] !== viewer || !((payload.message?.flags ?? 0) & 64))) return unavailable();
  const message = first ? payload.message?.id ?? '' : nav![2];
  if (!isValidSnowflake(message)) return unavailable();
  try {
    const resolved = await env.DB.prepare(
      "SELECT h.hub_json FROM creator_hubs h JOIN creator_hub_refresh r ON r.guild_id = h.guild_id AND r.publication_version = h.version " +
      "JOIN embed_publications p ON p.guild_id = h.guild_id AND p.id = r.publication_id " +
      "WHERE h.guild_id = ? AND p.channel_id = ? AND p.discord_message_id = ? AND p.status IN ('sent','edited') " +
      "AND p.sender_mode = 'bot' AND p.message_mode = 'components_v2' AND p.is_test = 0 AND p.payload_snapshot_json = r.publication_snapshot",
    ).bind(guild, channel, message).first<{ hub_json: string }>();
    if (!resolved) return unavailable();
    const hub = validateCreatorHub(JSON.parse(resolved.hub_json));
    const selected = createCreatorDirectoryPage(hub, first ? 0 : Number(nav![1]));
    const rendered = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft: selected.draft });
    if (!rendered.valid) return unavailable();
    const components = Array.isArray(rendered.discordPayload.components) ? [...rendered.discordPayload.components] : [];
    const buttons = [
      ...(selected.page > 0 ? [{ type: 2, style: 2, label: 'Previous', custom_id: 'ich:p:' + (selected.page - 1) + ':' + message + ':' + viewer }] : []),
      ...(selected.page + 1 < selected.pageCount ? [{ type: 2, style: 2, label: 'Next', custom_id: 'ich:p:' + (selected.page + 1) + ':' + message + ':' + viewer }] : []),
    ];
    if (buttons.length) components.push({ type: 1, components: buttons });
    return jsonResponse({ type: first ? 4 : 7, data: { components, flags: 32768 | 64, allowed_mentions: { parse: [] } } });
  } catch { return unavailable(); }
}
