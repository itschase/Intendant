/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NetworkTopologyView } from '../src/components/NetworkTopologyView';
import { buildNetworkTopology, type TopologyServer } from '../src/lib/network-topology';
import type { NetworkLink, NetworkWorkspace } from '../shared/network-console';

const current = '170000000000000001';
const host = '170000000000000002';
const listed = '170000000000000003';
const direct = '170000000000000004';
const hidden = '170000000000000005';
const outsider = '170000000000000006';
const outbound: NetworkLink = { ownerGuildId: current, peerGuildId: direct, networkName: 'Publishing', state: 'pending', ownDirectory: false, mutualDirectory: false };
const inbound: NetworkLink = { ...outbound, ownerGuildId: host, peerGuildId: current, networkName: 'Community', state: 'active', mutualDirectory: true };
const workspace: NetworkWorkspace = {
  ownedName: 'Publishing',
  links: [outbound, inbound, { ...outbound, ownerGuildId: outsider, peerGuildId: hidden, networkName: 'Do not show' }],
  directories: [
    { ownerGuildId: host, members: [{ guildId: current, label: 'Duplicate' }, { guildId: listed, label: 'Clippers' }] },
    { ownerGuildId: outsider, members: [{ guildId: hidden, label: 'Private' }] },
  ],
};
const known: TopologyServer[] = [
  { id: current, name: 'Primary server', authorityReason: 'administrator', installationStatus: 'installed' },
  { id: host, name: 'Logging server', authorityReason: 'owner', installationStatus: 'installed' },
  { id: direct, name: 'Pending server', authorityReason: 'owner', installationStatus: 'not_installed' },
  { id: listed, name: 'Should not replace opted-in label', authorityReason: 'revoked_or_missing', installationStatus: 'installed' },
];

afterEach(cleanup);

it('distinguishes a direct connection from mutually visible directory labels', () => {
  const groups = buildNetworkTopology(current, workspace, known);
  expect(groups.map(group => group.name)).toEqual(['Publishing', 'Community']);
  expect(groups[1].peers.map(peer => [peer.label, peer.state, peer.canOpen])).toEqual([
    ['Primary server', 'active', false], ['Clippers', 'listed', false],
  ]);
  expect(groups[0].peers[0]).toMatchObject({ label: 'Pending server', state: 'pending', canOpen: false });
});

it('drops transitive peers after the inbound link is paused or sharing is withdrawn', () => {
  for (const link of [{ ...inbound, state: 'paused' as const }, { ...inbound, mutualDirectory: false }]) {
    const groups = buildNetworkTopology(current, { ...workspace, links: [outbound, link] }, known);
    expect(groups[1].peers.map(peer => peer.id)).toEqual([current]);
  }
});

it('shows named actions only for another installed, manageable server', () => {
  const open = vi.fn();
  render(<NetworkTopologyView guildId={current} workspace={workspace} managedGuilds={known} onOpenServer={open} />);
  expect(screen.getByRole('region', { name: 'Network servers' })).toBeVisible();
  expect(screen.getByText('Directory only')).toBeVisible();
  expect(screen.queryByText('Do not show')).not.toBeInTheDocument();
  expect(screen.getAllByRole('button')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Open Logging server' }));
  expect(open).toHaveBeenCalledWith(host);
});

it('has a usable empty state', () => {
  render(<NetworkTopologyView guildId={current} workspace={{ ownedName: null, links: [], directories: [] }} managedGuilds={known} />);
  expect(screen.getByText('Create or connect a network to see its servers here.')).toBeVisible();
});
