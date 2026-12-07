import type { CreatorHub, CreatorHubResponse } from '../../shared/creator-hub';
import { makeBrandBlueprint, type PortableBlueprint } from '../../shared/portable-blueprints';
import { loadBrandWorkspace, writeBrandAction } from './brand-kits-workspace';
import { parseError } from './guild-read-retry';
import { fixtureHubs, sampleHub } from './creator-hub-fixture';

const hubPath = (guild: string) => '/api/guilds/' + encodeURIComponent(guild) + '/creator-hub';

export async function loadBlueprintHub(guild: string, fixture: boolean, signal?: AbortSignal): Promise<CreatorHubResponse> {
  if (fixture) return fixtureHubs.get(guild) ?? sampleHub;
  const response = await fetch(hubPath(guild), { credentials: 'same-origin', signal });
  if (!response.ok) throw await parseError(response);
  return await response.json() as CreatorHubResponse;
}

export type BlueprintChange = { label: string; now: string; after: string };
export type BlueprintReview = {
  canApply: boolean; detail: string; changes: BlueprintChange[]; excluded: string[];
};

function tally(count: number, noun: string) {
  return count.toString() + ' ' + noun + (count === 1 ? '' : 's');
}

export function prepareBlueprintHub(hub: CreatorHub): CreatorHub {
  // The normal Hub save enables refresh on automatic sources. Portable imports
  // must not activate that work in a different server.
  return { ...hub, sections: hub.sections.map(section => {
    if (section.mode !== 'automatic') return section;
    const { cardOverrides, ...saved } = section;
    if (cardOverrides?.length) {
      const overrides = new Map(cardOverrides.map(entry => [entry.url, entry]));
      saved.cards = saved.cards.flatMap(card => {
        const override = overrides.get(card.url);
        if (override?.hidden) return [];
        return [{ ...card, ...(override?.title && { title: override.title }),
          ...(override?.imageUrl && { imageUrl: override.imageUrl }) }];
      });
    }
    return { ...saved, mode: 'links' };
  }) };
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
