import { CONTENT_BUNDLE_PLATFORM_LABELS, parseContentBundleDraft, parseContentBundleLink, type ContentBundleDraft, type ContentBundleLink, type ContentBundlePlatform } from '../../shared/content-bundles';

export const MAX_CAMPAIGN_BRIEFS = 12;
export const CAMPAIGN_FORMATS = {
  launch: 'Creator launch',
  series: 'Episode series',
  event: 'Community event',
  custom: 'Custom',
} as const;
export type CampaignFormat = keyof typeof CAMPAIGN_FORMATS;
export const CAMPAIGN_CHECKS = {
  links: 'Review content links',
  copy: 'Review message copy',
  destination: 'Confirm destination',
} as const;
export type CampaignCheck = keyof typeof CAMPAIGN_CHECKS;
type CampaignScope = { guildId: string; accountId?: string; isFixture?: boolean };
export type CampaignBrief = {
  id: string;
  revision: number;
  format: CampaignFormat;
  launchDate: string;
  notes: string;
  checks: CampaignCheck[];
  archived: boolean;
  bundle: ContentBundleDraft;
};

export function duplicateCampaignBrief(source: CampaignBrief): CampaignBrief {
  const links = source.bundle.links.map(link => ({ ...link, id: crypto.randomUUID() }));
  const primaryIndex = source.bundle.links.findIndex(link => link.id === source.bundle.primaryId);
  const suffix = ' (copy)';
  let title = '';
  for (const char of source.bundle.title) {
    if (title.length + char.length + suffix.length > 100) break;
    title += char;
  }
  return {
    id: crypto.randomUUID(),
    revision: 1,
    format: source.format,
    launchDate: '',
    notes: '',
    checks: [],
    archived: false,
    bundle: { title: title.trimEnd() + suffix, description: source.bundle.description,
      links, primaryId: links[primaryIndex].id },
  };
}

const snowflake = /^\d{17,20}$/;
const scopeKey = ({ guildId, accountId, isFixture }: CampaignScope) =>
  accountId && snowflake.test(accountId) && snowflake.test(guildId)
    ? (isFixture ? 'demo:' : 'live:') + accountId + ':' + guildId
    : null;
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
export function parseCampaignBrief(value: unknown): CampaignBrief | null {
  if (!isRecord(value) || typeof value.id !== 'string' || !/^[a-z0-9-]{1,48}$/i.test(value.id) ||
      typeof value.revision !== 'number' || !Number.isSafeInteger(value.revision) || value.revision < 1 ||
      typeof value.format !== 'string' || !Object.hasOwn(CAMPAIGN_FORMATS, value.format) ||
      typeof value.launchDate !== 'string' || typeof value.notes !== 'string' || value.notes.length > 600 ||
      !Array.isArray(value.checks) || value.checks.length > 3 || typeof value.archived !== 'boolean') return null;
  const { id, revision, format, launchDate, notes, archived } = value;
  const checks: CampaignCheck[] = [];
  for (const check of value.checks) {
    if (typeof check !== 'string' || !Object.hasOwn(CAMPAIGN_CHECKS, check) || checks.includes(check as CampaignCheck)) return null;
    checks.push(check as CampaignCheck);
  }
  if (launchDate) {
    if (!/^20\d{2}-\d{2}-\d{2}$/.test(launchDate)) return null;
    const parsedDate = new Date(launchDate + 'T00:00:00Z');
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== launchDate) return null;
  }
  const rawBundle = value.bundle;
  if (!isRecord(rawBundle) || typeof rawBundle.title !== 'string' || !rawBundle.title.trim() || rawBundle.title.length > 100 ||
      typeof rawBundle.description !== 'string' || rawBundle.description.length > 700 ||
      typeof rawBundle.primaryId !== 'string' || !Array.isArray(rawBundle.links) || rawBundle.links.length < 2 || rawBundle.links.length > 6) return null;
  const links: ContentBundleLink[] = [];
  for (const link of rawBundle.links) {
    if (!isRecord(link) || typeof link.id !== 'string' || !/^[a-z0-9_-]{1,48}$/i.test(link.id) ||
        links.some(existing => existing.id === link.id) || typeof link.platform !== 'string' || !Object.hasOwn(CONTENT_BUNDLE_PLATFORM_LABELS, link.platform) ||
        typeof link.label !== 'string' || link.label.length > 42 || typeof link.url !== 'string' || link.url.length > 500) return null;
    const { id, platform, label, url } = link;
    // Empty labels/links are fine in a planning draft, but populated URLs must be safe to retain.
    const parsedLink = url.trim() ? parseContentBundleLink({ id, platform, label: label.trim() || 'Draft', url }) : null;
    if (url.trim() && !parsedLink) return null;
    links.push({ id, platform: platform as ContentBundlePlatform, label: label.trim(), url: parsedLink ? url.trim() : '' });
  }
  if (!links.some(link => link.id === rawBundle.primaryId)) return null;
  const bundle = { title: rawBundle.title.trim(), description: rawBundle.description.trim(), primaryId: rawBundle.primaryId, links };
  return { id, revision, format: format as CampaignFormat, launchDate, notes: notes.trim(), checks, archived, bundle };
}

export function campaignBriefsKey(scope: CampaignScope) {
  const key = scopeKey(scope);
  return key ? 'intendant:campaign-briefs:v1:' + key : null;
}

export function readCampaignBriefs(scope: CampaignScope): CampaignBrief[] | null {
  const key = campaignBriefsKey(scope);
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    if (raw.length > 160_000) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length > MAX_CAMPAIGN_BRIEFS) return null;
    const valid: CampaignBrief[] = [];
    for (const row of parsed) {
      const brief = parseCampaignBrief(row);
      if (!brief || valid.some(existing => existing.id === brief.id)) return null;
      valid.push(brief);
    }
    return valid;
  } catch { return null; }
}

type WriteResult = { status: 'saved'; briefs: CampaignBrief[]; brief: CampaignBrief }
  | { status: 'invalid' | 'unavailable' | 'conflict' | 'full' };
export function writeCampaignBrief(scope: CampaignScope, input: CampaignBrief, expectedRevision: number | null): WriteResult {
  const key = campaignBriefsKey(scope);
  const briefs = readCampaignBriefs(scope);
  if (!key || !briefs) return { status: 'unavailable' };
  const current = briefs.find(brief => brief.id === input.id);
  if ((current?.revision ?? null) !== expectedRevision) return { status: 'conflict' };
  if (!current && briefs.length >= MAX_CAMPAIGN_BRIEFS) return { status: 'full' };
  const brief = parseCampaignBrief({ ...input, revision: (current?.revision ?? 0) + 1 });
  if (!brief) return { status: 'invalid' };
  const next = [brief, ...briefs.filter(item => item.id !== brief.id)];
  try {
    localStorage.setItem(key, JSON.stringify(next));
    return { status: 'saved', briefs: next, brief };
  } catch { return { status: 'unavailable' }; }
}

export function deleteArchivedCampaignBrief(scope: CampaignScope, id: string, expectedRevision: number): CampaignBrief[] | null {
  const key = campaignBriefsKey(scope);
  const briefs = readCampaignBriefs(scope);
  if (!key || !briefs?.some(brief => brief.id === id && brief.revision === expectedRevision && brief.archived)) return null;
  const next = briefs.filter(brief => brief.id !== id);
  try {
    localStorage.setItem(key, JSON.stringify(next));
    return next;
  } catch { return null; }
}

const seedKey = (scope: CampaignScope) => {
  const key = scopeKey(scope);
  return key ? 'intendant:campaign-bundle-seed:v1:' + key : null;
};

export function readCampaignBundle(scope: CampaignScope): ContentBundleDraft | null {
  const key = seedKey(scope);
  if (!key) return null;
  try {
    const stored = sessionStorage.getItem(key);
    if (!stored || stored.length > 9000) return null;
    const parsed: unknown = JSON.parse(stored);
    const now = Date.now();
    if (!isRecord(parsed) || typeof parsed.created !== 'number' || parsed.created > now || parsed.created < now - 30 * 60_000) return null;
    return parseContentBundleDraft(parsed.bundle);
  } catch { return null; }
}

export function queueCampaignBundle(scope: CampaignScope, input: ContentBundleDraft) {
  const key = seedKey(scope);
  const bundle = parseContentBundleDraft(input);
  if (!key || !bundle || readCampaignBundle(scope)) return false;
  try {
    sessionStorage.setItem(key, JSON.stringify({ created: Date.now(), bundle }));
    return true;
  } catch { return false; }
}

export function clearCampaignBundle(scope: CampaignScope) {
  const key = seedKey(scope);
  if (key) try { sessionStorage.removeItem(key); } catch { /* storage can be blocked */ }
}
