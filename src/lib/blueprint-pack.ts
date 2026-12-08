import { BLUEPRINT_LIMIT, parsePortableBlueprint, type PortableBlueprint } from '../../shared/portable-blueprints';
import { BLUEPRINT_COLLECTION_LIMIT } from './blueprint-collection';

const PACK_SCHEMA = 'intendant-blueprint-pack';
export const BLUEPRINT_PACK_LIMIT = BLUEPRINT_LIMIT * BLUEPRINT_COLLECTION_LIMIT + 128;
const byteLength = (value: string) => new TextEncoder().encode(value).byteLength;

function checkedBlueprints(items: unknown): PortableBlueprint[] {
  if (!Array.isArray(items) || items.length < 1 || items.length > BLUEPRINT_COLLECTION_LIMIT)
    throw new Error('A pack must contain 1 to 8 blueprints.');
  const seen = new Set<string>();
  return items.map((item, i) => {
    let blueprint: PortableBlueprint;
    try { blueprint = parsePortableBlueprint(JSON.stringify(item)); }
    catch (cause) {
      throw new Error('Pack item ' + (i + 1) + ': ' + (cause instanceof Error ? cause.message : 'Invalid blueprint.'), { cause });
    }
    const key = JSON.stringify(blueprint);
    if (seen.has(key)) throw new Error('Pack item ' + (i + 1) + ' repeats a blueprint in this pack.');
    seen.add(key);
    return blueprint;
  });
}

export function buildBlueprintPack(items: PortableBlueprint[]): string {
  return JSON.stringify({ schema: PACK_SCHEMA, version: 1, items: checkedBlueprints(items) });
}

export function readBlueprintFile(value: string): { packed: boolean; items: PortableBlueprint[] } {
  if (byteLength(value) > BLUEPRINT_PACK_LIMIT) throw new Error('Blueprint file is too large.');
  let raw: unknown;
  try { raw = JSON.parse(value); }
  catch { throw new Error('Choose an Intendant blueprint JSON file.'); }
  if (raw && typeof raw === 'object' && 'schema' in raw && raw.schema === PACK_SCHEMA) {
    if (!('version' in raw) || raw.version !== 1) throw new Error('This blueprint pack version is not supported.');
    return { packed: true, items: checkedBlueprints('items' in raw ? raw.items : undefined) };
  }
  return { packed: false, items: [parsePortableBlueprint(value)] };
}
