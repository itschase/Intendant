import type { CreatorHub, CreatorHubResponse } from '../../shared/creator-hub';
import type { ContentBundle } from '../../shared/content-bundles';
import { makeBrandBlueprint, makeBundleBlueprint, prepareBlueprintHub, type PortableBlueprint } from '../../shared/portable-blueprints';
import { loadBrandWorkspace, writeBrandAction } from './brand-kits-workspace';
import { parseError } from './guild-read-retry';
import { fixtureHubs, sampleHub } from './creator-hub-fixture';
import { readFixtureContentBundles, writeFixtureContentBundles } from './content-bundles-fixture';

const hubPath = (guild: string) => '/api/guilds/' + encodeURIComponent(guild) + '/creator-hub';

export async function loadBlueprintHub(guild: string, fixture: boolean, signal?: AbortSignal): Promise<CreatorHubResponse> {
  if (fixture) return fixtureHubs.get(guild) ?? sampleHub;
  const response = await fetch(hubPath(guild), { credentials: 'same-origin', signal });
  if (!response.ok) throw await parseError(response);
  return await response.json() as CreatorHubResponse;
}

const bundlesPath = (guild: string) => '/api/guilds/' + encodeURIComponent(guild) + '/content-bundles';

export async function loadBlueprintBundles(guild: string, fixture: boolean): Promise<ContentBundle[]> {
  if (fixture) return readFixtureContentBundles(guild);
  const response = await fetch(bundlesPath(guild), { credentials: 'same-origin', cache: 'no-store' });
  if (!response.ok) throw await parseError(response);
  const { bundles } = await response.json() as { bundles: ContentBundle[] };
  return bundles;
}

export type BlueprintChange = { label: string; now: string; after: string };
export type BlueprintReview = {
  canApply: boolean; detail: string; changes: BlueprintChange[]; excluded: string[];
};

function tally(count: number, noun: string) {
  return count.toString() + ' ' + noun + (count === 1 ? '' : 's');
}

export async function makeBlueprintPreview(guild: string, fixture: boolean, blueprint: PortableBlueprint): Promise<BlueprintReview> {
  if (blueprint.kind === 'brand-kit') {
    const library = await loadBrandWorkspace(guild, fixture);
    const identical = library.kits.some(kit => {
      try { return JSON.stringify(makeBrandBlueprint(kit).data) === JSON.stringify(blueprint.data); }
      catch { return false; }
    });
    const matches = library.kits.filter(kit => kit.name.toLocaleLowerCase() === blueprint.data.name.toLocaleLowerCase()).length;
    const blocked = !library.canEdit ? 'Only the server owner can create a Brand Kit.'
      : identical ? 'An identical Brand Kit already exists. Nothing to import.'
      : library.kits.length >= 20 ? 'The Brand Kits library is full.' : '';
    return {
      canApply: !blocked,
      detail: blocked || (matches ? 'Create a separate kit; the kit with this name is unchanged.' : 'Create a new kit at v1. No placements are changed.'),
      changes: [
        { label: 'Kit library', now: tally(library.kits.length, 'kit'), after: tally(library.kits.length + (blocked ? 0 : 1), 'kit') },
        { label: 'Kits with this name', now: String(matches), after: String(matches + (blocked ? 0 : 1)) },
      ],
      excluded: ['Existing kits and placements', 'Discord channels, roles, and permissions'],
    };
  }
  if (blueprint.kind === 'content-bundle') {
    const bundles = await loadBlueprintBundles(guild, fixture);
    const incoming = JSON.stringify(blueprint.data);
    const identical = bundles.some(bundle => {
      try { return JSON.stringify(makeBundleBlueprint(bundle).data) === incoming; }
      catch { return false; }
    });
    const sameTitle = bundles.filter(bundle => bundle.title.toLowerCase() === blueprint.data.title.toLowerCase()).length;
    const blocked = identical ? 'An identical Content Bundle already exists. Nothing to import.'
      : bundles.length >= 50 ? 'This server already has 50 saved bundles.' : '';
    const addition = blocked ? 0 : 1;
    return {
      canApply: !blocked,
      detail: blocked || (sameTitle ? 'Save a separate bundle. Existing bundles with this title stay unchanged.'
        : 'Save a new Content Bundle. Nothing is posted to Discord.'),
      changes: [
        { label: 'Saved bundles', now: tally(bundles.length, 'bundle'), after: tally(bundles.length + addition, 'bundle') },
        { label: 'Bundles with this title', now: String(sameTitle), after: String(sameTitle + addition) },
      ],
      excluded: ['Source bundle version and send history', 'Discord destinations, roles, and permissions'],
    };
  }
  const { hub, version } = await loadBlueprintHub(guild, fixture);
  const exists = version > 0;
  const next = exists ? hub : prepareBlueprintHub(blueprint.data);
  const automatic = blueprint.data.sections.filter(section => section.mode === 'automatic').length;
  const contentCount = (data: CreatorHub) => tally(data.sections.reduce((sum, section) => sum + section.cards.length, 0), 'post');
  return {
    canApply: !exists,
    detail: exists ? 'A Creator Hub already exists. This import will not replace it.' : 'Save a new Creator Hub draft. Nothing is posted to Discord.',
    changes: [
      { label: 'Creator Hub', now: exists ? hub.title : 'No saved Hub', after: next.title },
      { label: 'Social accounts', now: tally(exists ? hub.sections.length : 0, 'account'), after: tally(next.sections.length, 'account') },
      { label: 'Post cards', now: exists ? contentCount(hub) : '0 posts', after: contentCount(next) },
    ],
    excluded: [
      automatic && !exists ? tally(automatic, 'automatic profile') + ' imported as saved links. Automatic refresh stays off.'
        : 'Automatic refresh settings',
      'Discord channel assignments, messages, roles, and permissions',
    ],
  };
}

export async function applyBlueprint(guild: string, fixture: boolean, csrf: string | null | undefined, blueprint: PortableBlueprint) {
  if (blueprint.kind === 'brand-kit') {
    const current = await makeBlueprintPreview(guild, fixture, blueprint);
    if (!current.canApply) throw new Error(current.detail);
    const result = await writeBrandAction(guild, fixture, csrf, { action: 'create', draft: blueprint.data });
    if (!result.kit) throw new Error('The Brand Kit was not confirmed. Check the library before retrying.');
    return 'New Brand Kit saved.';
  }
  if (blueprint.kind === 'content-bundle') {
    const current = await makeBlueprintPreview(guild, fixture, blueprint);
    if (!current.canApply) throw new Error(current.detail);
    if (fixture) {
      const bundle = { ...blueprint.data, id: 'bundle_' + crypto.randomUUID(), version: 1, updatedAt: new Date().toISOString() };
      writeFixtureContentBundles(guild, [bundle, ...readFixtureContentBundles(guild)]);
    } else {
      const uncertain = () => new Error('The bundle save could not be confirmed. Check Content Bundles or preview again before retrying.');
      let response: Response;
      try {
        response = await fetch(bundlesPath(guild), {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf ?? '' },
          body: JSON.stringify(blueprint.data),
        });
      } catch { throw uncertain(); }
      if (response.status >= 500) throw uncertain();
      if (!response.ok) throw await parseError(response);
      const result = await response.json().catch(() => null) as { bundle?: ContentBundle } | null;
      if (!result?.bundle) throw uncertain();
    }
    return 'New Content Bundle saved.';
  }
  const hub = prepareBlueprintHub(blueprint.data);
  if (fixture) {
    if ((fixtureHubs.get(guild)?.version ?? 0) > 0) throw new Error('A Creator Hub already exists.');
    fixtureHubs.set(guild, { hub, version: 1 });
    return 'Creator Hub draft saved.';
  }
  const response = await fetch(hubPath(guild), {
    method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf ?? '' },
    body: JSON.stringify({ hub, version: 0 }),
  });
  if (!response.ok) throw await parseError(response);
  return 'Creator Hub draft saved.';
}
