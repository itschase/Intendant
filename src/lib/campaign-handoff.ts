import { parseCampaignBrief, type CampaignBrief } from './campaign-briefs';

export const CAMPAIGN_HANDOFF_BYTES = 24_000;
const handoffFormat = 'intendant-campaign-brief';
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export function exportCampaignHandoff(brief: CampaignBrief, includeNotes: boolean): string {
  const { title, description, links, primaryId } = brief.bundle;
  return JSON.stringify({
    format: handoffFormat,
    version: 1,
    brief: {
      layout: brief.format,
      targetDate: brief.launchDate,
      title,
      message: description,
      primary: links.findIndex(link => link.id === primaryId),
      links: links.map(({ platform, label, url }) => ({ platform, label, url })),
      ...(includeNotes && brief.notes ? { notes: brief.notes } : {}),
    },
  }, null, 2);
}

export function importCampaignHandoff(text: string): CampaignBrief | null {
  if (text.length > CAMPAIGN_HANDOFF_BYTES || new TextEncoder().encode(text).length > CAMPAIGN_HANDOFF_BYTES) return null;
  let file: unknown;
  try { file = JSON.parse(text); } catch { return null; }
  if (!record(file) || file.format !== handoffFormat || file.version !== 1 || !record(file.brief)) return null;
  const { layout, targetDate, title, message, links, primary, notes = '' } = file.brief;
  if (!Array.isArray(links) || links.length < 2 || links.length > 6 ||
      typeof primary !== 'number' || !Number.isInteger(primary) || primary < 0 || primary >= links.length ||
      !links.every(record)) return null;
  return parseCampaignBrief({
    id: crypto.randomUUID(), revision: 1, format: layout, launchDate: targetDate, notes, checks: [], archived: false,
    bundle: {
      title,
      description: message,
      primaryId: 'link-' + primary,
      links: links.map(({ platform, label, url }, index) => ({ id: 'link-' + index, platform, label, url })),
    },
  });
}

export function copyHandoffAsDraft(imported: CampaignBrief): CampaignBrief {
  const primary = imported.bundle.links.findIndex(link => link.id === imported.bundle.primaryId);
  const links = imported.bundle.links.map(link => ({ ...link, id: crypto.randomUUID() }));
  return {
    ...imported, id: crypto.randomUUID(), revision: 1, archived: false, checks: [],
    bundle: { ...imported.bundle, links, primaryId: links[primary].id },
  };
}
