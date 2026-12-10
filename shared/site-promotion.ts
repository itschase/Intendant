import type { StaticBuildOutput } from './site-static-build';
import { verifyStaticTarget } from './site-target-verification';

export interface StaticDeployment {
  id: string;
  origin: string;
}
export interface StaticPublicationTarget {
  name: string;
  publicOrigin: string;
  previous: StaticDeployment & { artifacts: StaticBuildOutput };
  stage: (artifact: StaticBuildOutput) => Promise<StaticDeployment>;
  current: () => Promise<StaticDeployment>;
  promote: (candidate: StaticDeployment, expectedCurrentId: string) => Promise<StaticDeployment>;
  rollback: (previousId: string, expectedCurrentId: string) => Promise<StaticDeployment>;
}
export interface PromotionJournal {
  phase: 'staging' | 'candidates_verified' | 'promoting' | 'verified' | 'reverted' | 'reconciliation_required';
  revisionTag: string;
  contentHash: string;
  previous: StaticDeployment[];
  staged: StaticDeployment[];
  promoted: StaticDeployment[];
  error?: string;
}

// Run outside the application Worker, under the publication environment's
// exclusive cross-run lock. Journal persistence must finish before a mutation.
// Adapters must supply immutable deployment URLs, not mutable branch aliases.
export async function promoteStaticRelease(params: {
  artifact: StaticBuildOutput;
  targets: [StaticPublicationTarget, StaticPublicationTarget];
  writeJournal: (journal: PromotionJournal) => Promise<void>;
  fetcher?: typeof fetch;
  approvePromotion: boolean;
}): Promise<PromotionJournal> {
  if (params.targets[0].publicOrigin === params.targets[1].publicOrigin) throw new Error('Two distinct static targets are required.');
  const journal: PromotionJournal = { phase: 'staging', revisionTag: params.artifact.manifest.revisionTag,
    contentHash: params.artifact.manifest.contentHash, previous: params.targets.map(target => ({ id: target.previous.id, origin: target.publicOrigin })), staged: [], promoted: [] };
  const save = () => params.writeJournal(structuredClone(journal));
  await save();
  for (const target of params.targets) {
    const candidate = await target.stage(params.artifact);
    if (candidate.origin === target.publicOrigin || !candidate.id) throw new Error('Staging must return an immutable candidate separate from the public hostname.');
    journal.staged.push(candidate); await save();
    await verifyStaticTarget({ origin: candidate.origin, ...params.artifact, fetcher: params.fetcher });
  }
  journal.phase = 'candidates_verified'; await save();
  if (!params.approvePromotion) return journal;
  try {
    for (const [index, target] of params.targets.entries()) {
      const current = await target.current();
      if (current.id !== target.previous.id) throw new Error(`The active deployment changed on ${target.name}.`);
      journal.phase = 'promoting'; await save();
      const promoted = await target.promote(journal.staged[index], current.id);
      if (promoted.origin !== target.publicOrigin) throw new Error('Promotion did not identify the configured public origin.');
      journal.promoted.push(promoted); await save();
      await verifyStaticTarget({ origin: target.publicOrigin, ...params.artifact, fetcher: params.fetcher });
    }
    journal.phase = 'verified'; await save(); return journal;
  } catch (error) {
    journal.error = error instanceof Error ? error.message : 'Static promotion failed.';
    // A thrown upload can have an unknown remote outcome. Check each active
    // deployment before compensating; never overwrite an unidentified/new job.
    let reconciled = true;
    for (let index = params.targets.length - 1; index >= 0; index--) {
      const target = params.targets[index];
      try {
        const current = await target.current();
        const acknowledged = journal.promoted[index];
        if (current.id !== target.previous.id) {
          if (!acknowledged || acknowledged.id !== current.id) { reconciled = false; continue; }
          const restored = await target.rollback(target.previous.id, current.id);
          if (restored.id !== target.previous.id || restored.origin !== target.publicOrigin) { reconciled = false; continue; }
        }
        await verifyStaticTarget({ origin: target.publicOrigin, ...target.previous.artifacts, fetcher: params.fetcher });
      } catch { reconciled = false; }
    }
    journal.phase = reconciled ? 'reverted' : 'reconciliation_required'; await save(); return journal;
  }
}
