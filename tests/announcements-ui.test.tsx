// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { AnnouncementsView } from '../src/components/AnnouncementsView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { buildDashboardPath, parseDashboardUrl } from '../src/lib/routing';

const guildId = '100000000000000001';
afterEach(() => { cleanup(); localStorage.clear(); });

it('routes a server announcements workspace directly', () => {
  const path = buildDashboardPath({ guildId, tab: 'announcements' });
  expect(parseDashboardUrl(path).tab).toBe('announcements');
});

it('keeps announcement controls owner-only', () => {
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  render(<AnnouncementsView guildId={guildId} adapter={adapter} owner={false} />);
  expect(screen.getByText('Only the server owner can manage announcement rules.')).toBeInTheDocument();
  expect(screen.queryByLabelText('Rule name')).not.toBeInTheDocument();
});

it('retains a fixture rule after remount without sending a Discord message', async () => {
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const guilds = await adapter.listGuilds();
  const target = guilds[0].id;
  const ws = await adapter.getEmbedsWorkspace(target);
  const template = ws.templates.find(t => t.revisions.some(r => r.messageMode === 'classic'))!;
  const revision = template.revisions.find(r => r.messageMode === 'classic')!;
  const channel = ws.availableChannels.find(c => !c.isThread && c.botCanSend)!;
  const view = render(<AnnouncementsView guildId={target} adapter={adapter} owner />);
  fireEvent.change(await screen.findByLabelText('Rule name'), { target: { value: 'Welcome members' } });
  fireEvent.change(screen.getByLabelText('Destination'), { target: { value: channel.id } });
  fireEvent.change(screen.getByLabelText('Published message revision'), { target: { value: revision.id } });
  expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  expect(screen.getByLabelText('Image format')).toHaveValue('webp');
  fireEvent.change(screen.getByLabelText('Image format'), { target: { value: 'png' } });
  fireEvent.click(screen.getByText('More card options'));
  fireEvent.change(screen.getByLabelText('Accent placement'), { target: { value: 'frame' } });
  fireEvent.click(screen.getByLabelText('Gradient background'));
  fireEvent.change(screen.getByLabelText('Gradient end color'), { target: { value: '#315162' } });
  fireEvent.change(screen.getByLabelText('Gradient direction'), { target: { value: 'diagonal' } });
  fireEvent.change(screen.getByLabelText('Text alignment'), { target: { value: 'right' } });
  fireEvent.change(screen.getByLabelText('Background pattern'), { target: { value: 'dots' } });
  fireEvent.click(screen.getByLabelText('Use accent for pattern'));
  fireEvent.change(screen.getByLabelText('Pattern color'), { target: { value: '#c44956' } });
  fireEvent.change(screen.getByLabelText('Pattern spacing'), { target: { value: '38' } });
  fireEvent.change(screen.getByLabelText('Pattern opacity'), { target: { value: '48' } });
  fireEvent.click(screen.getByLabelText('Customize card text'));
  fireEvent.change(screen.getByLabelText('Card title'), { target: { value: 'Meet {member.name}' } });
  expect(screen.getByText('Meet Aster Lin')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Review rule' }));
  expect(screen.getByText(/A generated PNG will be attached/)).toBeInTheDocument();
  expect(screen.getByText(/Publishing does not send a message/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm publish' }));
  expect(await screen.findByText('Welcome members · join')).toBeInTheDocument();
  view.unmount();
  render(<AnnouncementsView guildId={target} adapter={adapter} owner />);
  expect(await screen.findByText('Welcome members · join')).toBeInTheDocument();
  expect(screen.getByText('No delivery receipts yet.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Disable' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit & enable' }));
  expect(screen.getByLabelText('Image format')).toHaveValue('png');
  expect(screen.getByLabelText('Accent placement')).toHaveValue('frame');
  expect(screen.getByLabelText('Gradient end color')).toHaveValue('#315162');
  expect(screen.getByLabelText('Gradient direction')).toHaveValue('diagonal');
  expect(screen.getByLabelText('Text alignment')).toHaveValue('right');
  expect(screen.getByLabelText('Background pattern')).toHaveValue('dots');
  expect(screen.getByLabelText('Pattern color')).toHaveValue('#c44956');
  expect(screen.getByLabelText('Pattern spacing')).toHaveValue('38');
  expect(screen.getByLabelText('Pattern opacity')).toHaveValue('48');
  expect(screen.getByLabelText('Card title')).toHaveValue('Meet {member.name}');
  fireEvent.change(screen.getByLabelText('Rule name'), { target: { value: 'Welcome back' } });
  fireEvent.change(screen.getByLabelText('Layout'), { target: { value: 'right' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review rule' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm publish' }));
  expect(await screen.findByText('Welcome back · join')).toBeInTheDocument();
  expect(screen.queryByText('Welcome members · join')).not.toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Disable' })).toHaveLength(1);
});

it('opens rules beyond the first page and duplicates without changing the original', async () => {
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const target = (await adapter.listGuilds())[0].id;
  const ws = await adapter.getEmbedsWorkspace(target);
  const template = ws.templates.find(t => t.revisions.some(r => r.messageMode === 'classic'))!;
  const revision = template.revisions.find(r => r.messageMode === 'classic')!;
  const channel = ws.availableChannels.find(c => !c.isThread && c.botCanSend)!;
  const rules = Array.from({ length: 21 }, (_, i) => ({
    id: String(i), name: 'Rule ' + i, kind: 'join', enabled: 1, wait_for_screening: 1,
    template_id: template.id, revision_id: revision.id, channel_id: channel.id,
  }));
  localStorage.setItem('intendant:fixture:announcements:' + target,
    JSON.stringify({ rules, recentDeliveries: [], intakeEnabled: false, dispatchEnabled: false }));
  render(<AnnouncementsView guildId={target} adapter={adapter} owner />);
  fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
  expect(screen.getByText(/Rule 20.+join/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
  expect(screen.getByLabelText('Rule name')).toHaveValue('Rule 20 (copy)');
  expect(screen.getByText('New announcement rule')).toBeInTheDocument();
  expect(screen.getByText(/Rule 20.+join/)).toBeInTheDocument();
});

it('edits, reorders, and reopens saved custom artwork layers', async () => {
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const target = (await adapter.listGuilds())[0].id;
  const ws = await adapter.getEmbedsWorkspace(target);
  const template = ws.templates.find(t => t.revisions.some(r => r.messageMode === 'classic'))!;
  const revision = template.revisions.find(r => r.messageMode === 'classic')!;
  const channel = ws.availableChannels.find(c => !c.isThread && c.botCanSend)!;
  const view = render(<AnnouncementsView guildId={target} adapter={adapter} owner />);
  fireEvent.change(await screen.findByLabelText('Rule name'), { target: { value: 'Layered welcome' } });
  fireEvent.change(screen.getByLabelText('Destination'), { target: { value: channel.id } });
  fireEvent.change(screen.getByLabelText('Published message revision'), { target: { value: revision.id } });
  fireEvent.click(screen.getByRole('button', { name: 'Use custom layers' }));
  fireEvent.click(screen.getByText('Layer 3: Text'));
  fireEvent.change(screen.getByLabelText('Layer 3 text'), { target: { value: 'Hello, {member.name}' } });
  expect(screen.getByText('Hello, Aster Lin')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Layer 2: Profile picture'));
  const box = screen.getByText('Layer 2: Profile picture').closest('details')!;
  const forward = Array.from(box.querySelectorAll('button')).find(button => button.textContent === 'Move forward')!;
  fireEvent.click(forward);
  expect(screen.getByText('Layer 2: Text')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Review rule' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm publish' }));
  expect(await screen.findByText('Layered welcome · join')).toBeInTheDocument();
  view.unmount();
  render(<AnnouncementsView guildId={target} adapter={adapter} owner />);
  expect(await screen.findByText('Layered welcome · join')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  expect(screen.getByText('Layer 2: Text')).toBeInTheDocument();
  expect(screen.getByText('Hello, Aster Lin')).toBeInTheDocument();
});

it('sets up each announcement directly, leaves it off until enabled, and retains the banner controls', async () => {
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const guild = (await adapter.listGuilds())[0].id;
  const workspace = await adapter.getEmbedsWorkspace(guild);
  const channel = workspace.availableChannels.find(c => !c.isThread && c.botCanSend)!;
  const view = render(<AnnouncementsView guildId={guild} adapter={adapter} owner />);
  for (const [label,event] of [['Welcome','join'],['Goodbye','leave'],['Server Boost','boost'],['Ban','ban']]) {
    fireEvent.click(await screen.findByRole('button',{name:label}));
    const toggle=screen.getByRole('switch',{name:label+' announcement'});
    expect(toggle).not.toBeChecked();
    fireEvent.change(screen.getByLabelText('Destination'),{target:{value:channel.id}});
    fireEvent.change(screen.getByLabelText('Message text'),{target:{value:'Hello {member.name} · '+event}});
    fireEvent.change(screen.getByLabelText('Banner corner radius (px)'),{target:{value:'24'}});
    expect(screen.getByLabelText('Member picture')).toHaveValue('avatar');
    fireEvent.click(screen.getByRole('button',{name:'Save announcement'}));
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    expect(toggle).toBeChecked();
  }
  view.unmount();
  render(<AnnouncementsView guildId={guild} adapter={adapter} owner />);
  fireEvent.click(await screen.findByRole('button',{name:'Ban'}));
  expect(screen.getByRole('switch',{name:'Ban announcement'})).toBeChecked();
  expect(screen.getByLabelText('Message text')).toHaveValue('Hello {member.name} · ban');
  expect(screen.getByLabelText('Banner corner radius (px)')).toHaveValue(24);
  fireEvent.click(screen.getByRole('switch',{name:'Ban announcement'}));
  expect(screen.getByRole('switch',{name:'Ban announcement'})).not.toBeChecked();
  expect(screen.getByRole('switch',{name:'Welcome announcement'})).toBeChecked();
});
