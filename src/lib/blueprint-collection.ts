import type { PortableBlueprint } from '../../shared/portable-blueprints';

export const BLUEPRINT_COLLECTION_LIMIT = 8;
export type StagedBlueprint = {
  id: number;
  filename: string;
} & (
  | { kind: 'invalid'; problem: string }
  | { kind: 'valid'; blueprint: PortableBlueprint; state: 'staged' | 'saved' | 'blocked' | 'failed'; message?: string }
);

export function blueprintTitle(blueprint: PortableBlueprint) {
  return blueprint.kind === 'brand-kit' ? blueprint.data.name : blueprint.data.title;
}
