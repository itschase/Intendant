import type { CreatorHubResponse } from '../../shared/creator-hub';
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

export async function makeBlueprintPreview(guild: string, fixture: boolean, blueprint: PortableBlueprint) {
  if (blueprint.kind === 'brand-kit') {
    const library = await loadBrandWorkspace(guild, fixture);
    if (!library.canEdit) return { canApply: false, detail: 'Only the server owner can create a Brand Kit.' };
    if (library.kits.length >= 20) return { canApply: false, detail: 'The Brand Kits library is full.' };
    const identical = library.kits.some(kit => {
      try { return JSON.stringify(makeBrandBlueprint(kit).data) === JSON.stringify(blueprint.data); }
      catch { return false; }
    });
    if (identical) return { canApply: false, detail: 'An identical Brand Kit already exists. Nothing to import.' };
    const matches = library.kits.filter(kit => kit.name.toLocaleLowerCase() === blueprint.data.name.toLocaleLowerCase()).length;
    return { canApply: true, detail: matches ? 'Create a separate kit; the kit with this name is unchanged.' : 'Create a new kit at v1. No placements are changed.' };
  }
  const hub = await loadBlueprintHub(guild, fixture);
  if (hub.version > 0) return { canApply: false, detail: 'A Creator Hub already exists. This import will not replace it.' };
  return { canApply: true, detail: 'Save a new Creator Hub draft. Nothing is posted to Discord.' };
}

export async function applyBlueprint(guild: string, fixture: boolean, csrf: string | null | undefined, blueprint: PortableBlueprint) {
  if (blueprint.kind === 'brand-kit') {
    const current = await makeBlueprintPreview(guild, fixture, blueprint);
    if (!current.canApply) throw new Error(current.detail);
    const result = await writeBrandAction(guild, fixture, csrf, { action: 'create', draft: blueprint.data });
    if (!result.kit) throw new Error('The Brand Kit was not confirmed. Check the library before retrying.');
    return 'New Brand Kit saved.';
  }
  if (fixture) {
    if ((fixtureHubs.get(guild)?.version ?? 0) > 0) throw new Error('A Creator Hub already exists.');
    fixtureHubs.set(guild, { hub: blueprint.data, version: 1 });
    return 'Creator Hub draft saved.';
  }
  const response = await fetch(hubPath(guild), {
    method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf ?? '' },
    body: JSON.stringify({ hub: blueprint.data, version: 0 }),
  });
  if (!response.ok) throw await parseError(response);
  return 'Creator Hub draft saved.';
}
