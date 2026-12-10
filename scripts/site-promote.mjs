#!/usr/bin/env node
// Operator-only publication runner. Never runs from app startup or a page save.
import './site-release.mjs';
import { verifyStaticOutputDirectory } from './site-release.mjs';
import { createPagesPublicationTarget } from './pages-publication-adapter.mjs';
import { promoteStaticRelease } from '../shared/site-promotion.ts';
import { verifyStaticTarget } from '../shared/site-target-verification.ts';
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

function readArtifact(directory) {
  const checked = verifyStaticOutputDirectory(directory);
  if (!checked.ok) throw new Error(checked.errors.join('\n'));
  const integrity = JSON.parse(readFileSync(join(directory, 'artifact-integrity.json'), 'utf8'));
  const files = new Map(integrity.files.map(item => [item.path, new Uint8Array(readFileSync(join(directory, item.path)))]));
  files.set('artifact-integrity.json', new Uint8Array(readFileSync(join(directory, 'artifact-integrity.json'))));
  return { files, manifest: checked.manifest, bundleJson: readFileSync(join(directory, 'site-bundle.json'), 'utf8') };
}

let lock; let lockPath; let retainLock = false;
try {
  const args = process.argv.slice(2); const configAt = args.indexOf('--config');
  if (configAt < 0 || !args[configAt + 1]) throw new Error('Usage: node scripts/site-promote.mjs --config <publisher-config.json> [--approve-promotion]. Default: stage and verify only.');
  const config = JSON.parse(readFileSync(resolve(args[configAt + 1]), 'utf8'));
  if (!Array.isArray(config.targets) || config.targets.length !== 2 || !config.journalDirectory) throw new Error('Configure exactly two isolated targets and a persistent journal directory.');
  const candidateDirectory = resolve(config.candidateDirectory);
  const jobId = crypto.randomUUID();
  const artifact = readArtifact(candidateDirectory);
  const approvePromotion = args.includes('--approve-promotion');
  const journalDirectory = resolve(config.journalDirectory); mkdirSync(journalDirectory, { recursive: true });
  lockPath = join(journalDirectory, 'publication.lock'); lock = openSync(lockPath, 'wx', 0o600);
  writeFileSync(lock, JSON.stringify({ revisionTag: artifact.manifest.revisionTag, startedAt: new Date().toISOString() })); fsyncSync(lock);
  const targets = [];
  for (const target of config.targets) {
    const previous = { id: target.previousDeploymentId, origin: target.publicOrigin, artifacts: readArtifact(resolve(target.previousDirectory)) };
    const adapter = createPagesPublicationTarget({ ...target, accountId: config.accountId, previous, artifactDirectory: candidateDirectory,
      revisionTag: artifact.manifest.revisionTag, contentHash: artifact.manifest.contentHash, assertPackage: async () => {
        if (readArtifact(candidateDirectory).manifest.contentHash !== artifact.manifest.contentHash) throw new Error('Candidate package changed during publication.');
      } });
    if ((await adapter.current()).id !== previous.id) throw new Error('The configured previous deployment is no longer current.');
    await verifyStaticTarget({ origin: target.publicOrigin, ...previous.artifacts });
    targets.push(adapter);
  }
  retainLock = approvePromotion;
  const result = await promoteStaticRelease({ artifact, targets, approvePromotion, writeJournal: async journal => {
    const temporary = join(journalDirectory, 'publication.json.tmp'); const destination = join(journalDirectory, 'publication.json');
    const fd = openSync(temporary, 'w', 0o600);
    try { writeFileSync(fd, JSON.stringify(journal, null, 2)); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(temporary, destination);
    // Retain a per-job recovery receipt as well as the current pointer.
    writeFileSync(join(journalDirectory, `publication-${jobId}.json`), JSON.stringify(journal, null, 2), { mode: 0o600 });
  } });
  retainLock = result.phase === 'reconciliation_required';
  console.log(JSON.stringify(result, null, 2));
  if (retainLock) process.exitCode = 1;
} catch (error) { console.error(error instanceof Error ? error.message : 'Publication failed.'); process.exitCode = 1; }
finally { if (lock !== undefined) { closeSync(lock); if (!retainLock) unlinkSync(lockPath); } }
