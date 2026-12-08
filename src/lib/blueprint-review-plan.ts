import { CONTENT_BUNDLE_PLATFORM_LABELS } from '../../shared/content-bundles';
import { prepareBlueprintHub, type PortableBlueprint } from '../../shared/portable-blueprints';

export type BlueprintChange = { label: string; now: string; after: string };
export type BlueprintReview = {
  canApply: boolean; detail: string; changes: BlueprintChange[]; excluded: string[];
};

type BlueprintPreview = BlueprintReview & { blueprint: PortableBlueprint };
type ReviewPlan = {
  destination: string;
  reviewedAt: string;
  item: string;
  kind: string;
  review: BlueprintReview;
  fields: BlueprintChange[];
  checklist: string[];
};

const kinds = { 'brand-kit': 'Brand Kit', 'creator-hub': 'Creator Hub', 'content-bundle': 'Content Bundle' } as const;
const displayLabel = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

export function buildBlueprintReviewPlan(preview: BlueprintPreview, destination: string, reviewedAt: string): ReviewPlan {
  const { blueprint, canApply } = preview;
  const item = blueprint.kind === 'brand-kit' ? blueprint.data.name : blueprint.data.title;
  const row = (label: string, after: string): BlueprintChange => ({ label, now: 'Not created', after });
  const fields: BlueprintChange[] = [];
  const checklist = ['Confirm the destination server and preview again if settings have changed.'];
  if (canApply && blueprint.kind === 'brand-kit') {
    const { colors, assets, layout, cta } = blueprint.data;
    fields.push(row('Kit name', item), row('Layout', displayLabel(layout)), row('Button text', cta || 'None'),
      row('Background', colors.background), row('Foreground', colors.foreground), row('Accent', colors.accent));
    if (colors.gradientEnd) fields.push(row('Gradient end', colors.gradientEnd));
    for (const asset of ['logo', 'avatar', 'cover'] as const) {
      fields.push(row(displayLabel(asset), assets[asset] ? 'Image link supplied' : 'None'));
    }
    checklist.push('Assign the new kit where needed. Existing Brand Kit placements stay unchanged.');
  } else if (canApply && blueprint.kind === 'creator-hub') {
    const next = prepareBlueprintHub(blueprint.data);
    fields.push(row('Cover', next.coverUrl ? 'Image link supplied' : 'None'));
    next.sections.forEach((section, i) => {
      const posts = section.cards.length;
      fields.push(row('Account ' + (i + 1), section.platform + ' ' + section.handle + ': ' + posts +
        (posts === 1 ? ' post' : ' posts') + (section.mode === 'links' ? ' (saved links)' : '')));
    });
    checklist.push('Pick a Discord channel separately. Enable automatic refresh separately if the destination has a supported source.');
  } else if (canApply && blueprint.kind === 'content-bundle') {
    const links = [...blueprint.data.links].sort((a, b) => Number(b.id === blueprint.data.primaryId) - Number(a.id === blueprint.data.primaryId));
    fields.push(row('Bundle title', item), row('Description', blueprint.data.description ? 'Included' : 'None'));
    links.forEach((link, i) => fields.push(row(i === 0 ? 'Primary link' : 'Alternate ' + i,
      CONTENT_BUNDLE_PLATFORM_LABELS[link.platform] + ': ' + link.label)));
    checklist.push('Open the destination bundle to review its exact links and choose a channel before sending.');
  } else {
    checklist.push('Resolve the reason above or preview in a different server. This import cannot be applied as reviewed.');
  }
  const { detail, changes, excluded } = preview;
  return { destination, reviewedAt, item, kind: kinds[blueprint.kind], review: { canApply, detail, changes, excluded }, fields, checklist };
}

function reportLine(value: string) {
  return value.replace(/\b(?:https?:\/\/|www\.)[^\s<>]+/gi, '[link omitted]')
    .replace(/<[@#][!&]?\d{15,22}>|\b\d{15,22}\b/g, '[ID omitted]')
    .replace(/[\uD800-\uDFFF]/gu, '\ufffd')
    .replace(/\p{Cc}|[\u202A-\u202E\u2066-\u2069]/gu, ' ')
    .replace(/\s+/g, ' ').trim();
}

export function formatBlueprintReviewPlan(plan: ReviewPlan, notes: string) {
  const { destination, reviewedAt, item, kind, review, fields, checklist } = plan;
  const row = ({ label, now, after }: BlueprintChange) =>
    [reportLine(label), '  Current: ' + reportLine(now), '  After import: ' + reportLine(after)];
  return [
    'Intendant Blueprint review',
    'Destination: ' + reportLine(destination),
    'Blueprint: ' + kind + ' / ' + reportLine(item),
    'Previewed: ' + reviewedAt,
    review.canApply ? 'Status: Ready to review' : 'Status: Blocked',
    reportLine(review.detail),
    'Snapshot only. This file is not permission to import and does not record an applied change.',
    '',
    'Destination changes',
    ...review.changes.flatMap(row),
    ...(fields.length ? ['', 'Fields in the new copy', ...fields.flatMap(row)] : []),
    '',
    'Not copied',
    ...review.excluded.map(item => '- ' + reportLine(item)),
    '',
    'Review checklist',
    ...checklist.map(item => '[ ] ' + reportLine(item)),
    ...(notes.trim() ? ['', 'Operator notes', '  ' + reportLine(notes.slice(0, 600))] : []),
    '',
  ].join('\r\n');
}
