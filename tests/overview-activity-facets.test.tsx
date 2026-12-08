// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { AuditRecord } from '../shared/types';
import { ActivityView } from '../src/components/ActivityView';
import { OverviewView } from '../src/components/OverviewView';
import { FIXTURE_GUILD_DETAILS } from '../src/fixture/fixture-data';
import { FixtureAppRoot } from '../src/fixture/FixtureAppRoot';

const alder = '100000000000000001';
const birch = '200000000000000002';
const detail = FIXTURE_GUILD_DETAILS[alder];
beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', { value: (query: string) => ({
    matches: query.includes('min-width'), media: query, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  }) });
  HTMLElement.prototype.scrollIntoView ??= () => {};
  HTMLElement.prototype.hasPointerCapture ??= () => false;
  HTMLElement.prototype.releasePointerCapture ??= () => {};
});
afterEach(() => { cleanup(); history.replaceState({}, '', '/'); localStorage.clear(); });

it('opens the Studio editor through Overview without adding a duplicate workspace', async () => {
  history.replaceState({}, '', '/app/servers/' + alder + '/overview');
  render(<FixtureAppRoot />);
  fireEvent.click(await screen.findByRole('button', { name: 'Build a message' }, { timeout: 5000 }));
  expect(location.pathname).toBe('/app/servers/' + alder + '/embeds');
  expect(await screen.findByRole('heading', { name: 'Embed Studio' }, { timeout: 5000 })).toBeVisible();
});

it('does not mistake an empty issue list or pending check for verified permissions', () => {
  const navigate = vi.fn();
  render(<OverviewView detail={{ ...detail, attention: [], issues: [], botAccess: { ...detail.botAccess, hasAdministratorGrant: null } }}
    isFixture={false} isRefreshing actionError={null} onRefreshDiagnostics={vi.fn()} onSelectAudit={vi.fn()} onNavigate={navigate} />);
  expect(screen.getByText('Bot access not verified')).toBeVisible();
  expect(screen.queryByText('Bot installed with Administrator')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Check setup' }));
  expect(navigate).toHaveBeenCalledWith('setup');
});

it('combines action and result facets, labels snapshot counts, and drops the selected action across servers', async () => {
  const base = detail.auditEvents[0];
  const record = (id: string, action: string, outcome: AuditRecord['outcome'], guildId = alder) => ({ ...base, id, guildId, action, outcome });
  const audit = [record('a', 'intendant.check', 'ok'), record('b', 'diagnostics.refresh', 'unavailable'), record('c', 'diagnostics.refresh', 'denied'), record('d', 'foreign-action', 'ok', birch)];
  const { rerender } = render(<ActivityView detail={{ ...detail, auditEvents: audit }} isFixture onSelectAudit={vi.fn()} />);
  expect(screen.getByText('3 of 3 loaded records')).toBeVisible();
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Action' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'Dashboard permission check' }));
  expect(screen.getByText('2 of 3 loaded records')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Unavailable' }));
  expect(screen.getByText('1 of 3 loaded records')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Unavailable' })).toHaveAttribute('aria-pressed', 'true');
  rerender(<ActivityView detail={{ ...FIXTURE_GUILD_DETAILS[birch], auditEvents: audit }} isFixture onSelectAudit={vi.fn()} />);
  expect(screen.getByRole('combobox', { name: 'Action' })).toHaveTextContent('All actions');
  expect(screen.getByText('0 of 1 loaded records')).toBeVisible();
});
