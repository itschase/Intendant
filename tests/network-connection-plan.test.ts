import { describe, expect, it } from 'vitest';
import { connectionPlanKey, describeConnectionPlanRow, type NetworkPlanServer } from '../src/lib/network-connection-plan';
import type { NetworkWorkspace } from '../shared/network-console';

const source: NetworkPlanServer = { id: '100000000000000001', name: 'Source', authorityReason: 'owner', installationStatus: 'installed' };
const target: NetworkPlanServer = { id: '200000000000000002', name: 'Target', authorityReason: 'owner', installationStatus: 'installed' };
const workspace: NetworkWorkspace = { ownedName: 'Network', links: [], directories: [] };

describe('connection plan', () => {
  it('uses a verified account ID, server ID and mode when deriving storage keys', () => {
    expect(connectionPlanKey(undefined, source.id, false)).toBeNull();
    expect(connectionPlanKey('a:forged-key', source.id, false)).toBeNull();
    expect(connectionPlanKey(target.id, source.id, false)).not.toBe(connectionPlanKey(target.id, source.id, true));
    expect(connectionPlanKey(target.id, source.id, false)).not.toBe(connectionPlanKey(source.id, target.id, false));
    expect(connectionPlanKey(source.id, source.id, false)).not.toBe(connectionPlanKey(target.id, source.id, false));
  });

  it('distinguishes missing setup, unknown installation, approval and denied access', () => {
    expect(describeConnectionPlanRow(source, target, { ...workspace, ownedName: null }).label).toBe('Needs a network');
    expect(describeConnectionPlanRow(source, { ...target, installationStatus: 'not_installed' }, workspace).label).toBe('Install Intendant');
    expect(describeConnectionPlanRow(source, { ...target, installationStatus: 'unavailable' }, workspace).label).toBe('Installation unverified');
    expect(describeConnectionPlanRow(source, { ...target, authorityReason: 'manage_guild' }, workspace)).toMatchObject({ label: 'Owner approval required', next: 'review' });
    expect(describeConnectionPlanRow(source, { ...target, authorityReason: 'revoked_or_missing' }, workspace)).toMatchObject({ label: 'Access unavailable', next: null });
    expect(describeConnectionPlanRow(source, target, workspace)).toMatchObject({ label: 'Check both installations', next: 'review' });
    expect(describeConnectionPlanRow({ ...source, authorityReason: 'administrator' }, { ...target, authorityReason: 'administrator' }, workspace)).toMatchObject({ label: 'Check both installations', next: 'review' });
  });

  it('treats existing links in either direction as existing, including a mixed-status pair', () => {
    const pending = { ownerGuildId: source.id, peerGuildId: target.id, networkName: 'Network', ownDirectory: false, mutualDirectory: false, state: 'pending' as const };
    const active = { ...pending, ownerGuildId: target.id, peerGuildId: source.id, state: 'active' as const };
    expect(describeConnectionPlanRow(source, target, { ...workspace, links: [pending] })).toMatchObject({ label: 'Request pending', next: 'connections' });
    expect(describeConnectionPlanRow(source, target, { ...workspace, links: [pending, active] })).toMatchObject({ label: 'Connected', next: 'connections' });
    expect(describeConnectionPlanRow(source, target, { ...workspace, links: [{ ...active, state: 'paused' }] })).toMatchObject({ label: 'Paused', next: 'connections' });
  });
});
