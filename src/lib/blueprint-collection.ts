import { BLUEPRINT_LIMIT, parsePortableBlueprint, type PortableBlueprint } from '../../shared/portable-blueprints';

export const BLUEPRINT_COLLECTION_LIMIT = 8;
export type StagedBlueprint = {
  id: number;
  filename: string;
} & (
  | { kind: 'invalid'; problem: string }
  | { kind: 'valid'; blueprint: PortableBlueprint; state: 'staged' | 'saved' | 'blocked' | 'failed'; message?: string }
);

export async function stageBlueprintFile(file: Pick<File, 'name' | 'size' | 'text'>, id: number): Promise<StagedBlueprint> {
  const row = { id, filename: file.name };
  if (file.size > BLUEPRINT_LIMIT) return { ...row, kind: 'invalid', problem: 'Blueprint must be 24 KB or smaller.' };
  try {
    const blueprint = parsePortableBlueprint(await file.text());
    return { ...row, kind: 'valid', blueprint, state: 'staged' };
  } catch (cause) {
    return { ...row, kind: 'invalid', problem: cause instanceof Error ? cause.message : 'Could not read this blueprint.' };
  }
}

export function blueprintTitle(blueprint: PortableBlueprint) {
  return blueprint.kind === 'brand-kit' ? blueprint.data.name : blueprint.data.title;
}
