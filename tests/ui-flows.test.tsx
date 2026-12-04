// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GuildDetail, GuildSummary, SessionResponse } from '../shared/types';
import App from '../src/App';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { FixtureAppRoot } from '../src/fixture/FixtureAppRoot';
import { AdapterError, type IntendantAdapter } from '../src/lib/data-adapter';

let matchMediaMatches = false;

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: matchMediaMatches && query.includes('max-width'),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });

  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
  if (!HTMLElement.prototype.hasPointerCapture) {
    HTMLElement.prototype.hasPointerCapture = () => false;
  }
  if (!HTMLElement.prototype.releasePointerCapture) {
    HTMLElement.prototype.releasePointerCapture = () => {};
  }
});

afterEach(() => {
  cleanup();
  matchMediaMatches = false;
  window.innerWidth = 1024;
  window.localStorage.clear();
  document.documentElement.classList.remove('dark');
});

describe('Intendant UI flows and state isolation', () => {
  it('defaults to dark theme, toggles to light theme, and opens the account dropdown menu', async () => {
    render(<FixtureAppRoot />);
    expect(await screen.findByRole('heading', { name: 'Alder Community' })).toBeInTheDocument();

    // Dark by default
    expect(document.documentElement).toHaveClass('dark');

    // Toggle to light and back to dark
    const toggleToLight = screen.getByRole('button', { name: /Switch to light theme/i });
    fireEvent.click(toggleToLight);
    expect(document.documentElement).not.toHaveClass('dark');

    const toggleToDark = screen.getByRole('button', { name: /Switch to dark theme/i });
    fireEvent.click(toggleToDark);
    expect(document.documentElement).toHaveClass('dark');

    // Open account DropdownMenu
    const accountTrigger = document.querySelector('[data-slot="dropdown-menu-trigger"]');
    expect(accountTrigger).not.toBeNull();
    fireEvent.pointerDown(accountTrigger!, { button: 0, ctrlKey: false });
    fireEvent.click(accountTrigger!);
    expect(await screen.findByText('@operator_example')).toBeInTheDocument();
  });

  it('opens mobile Sheet navigation, switches server, and closes Sheet on selection', async () => {
    matchMediaMatches = true;
    window.innerWidth = 375;
    render(<FixtureAppRoot />);
    expect(await screen.findByRole('heading', { name: 'Alder Community' })).toBeInTheDocument();

    const sidebarTrigger = screen.getAllByRole('button', { name: /Toggle Sidebar/i })[0];
    fireEvent.click(sidebarTrigger);

    // Mobile Sheet mounts sidebar content inside a dialog
    const sheetDialog = await screen.findByRole('dialog');
    expect(sheetDialog).toBeInTheDocument();

    const serverTrigger = screen.getByLabelText('Server');
    fireEvent.click(serverTrigger);
    const birchOption = await screen.findByRole('option', { name: /Birch Workshop/i });
    fireEvent.click(birchOption);

    expect(await screen.findByRole('heading', { name: 'Birch Workshop' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('renders contrasting fixture servers (Alder & Birch), switches servers, opens audit dialog, and filters activity', async () => {
    render(<FixtureAppRoot />);

    // Starts on Alder Community (healthy)
    expect(await screen.findByRole('heading', { name: 'Alder Community' })).toBeInTheDocument();
    expect(screen.getByText(/No server issues flagged/i)).toBeInTheDocument();
    expect(screen.getByText(/FIXTURE PREVIEW — not connected to Discord or Cloudflare/i)).toBeInTheDocument();

    // Open an audit record dialog from Overview
    const alderAuditRow = screen.getByRole('button', {
      name: /Slash command check \(\/intendant check\)/i,
    });
    fireEvent.click(alderAuditRow);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/810000000000000001/)).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Switch to Birch Workshop via Server picker in Sidebar
    const serverTrigger = screen.getByLabelText('Server');
    fireEvent.click(serverTrigger);
    const birchOption = await screen.findByRole('option', { name: /Birch Workshop/i });
    fireEvent.click(birchOption);

    expect(await screen.findByRole('heading', { name: 'Birch Workshop' })).toBeInTheDocument();
    expect(screen.getByText(/Bot channel access could not be verified/i)).toBeInTheDocument();

    // Navigate to Activity and filter by outcome
    fireEvent.click(screen.getByRole('button', { name: /^Activity$/i }));
    expect(await screen.findByRole('heading', { name: 'Example Activity' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Passed$/i }));
    expect(await screen.findByText(/No matching activity/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Clear filters/i }));
    const activityMatches = await screen.findAllByText(
      /Birch baseline View Channel permission is missing/i,
    );
    expect(activityMatches.length).toBeGreaterThan(0);
  });

  it('exercises all fixture review states (empty, denied, unavailable, loading)', async () => {
    const emptyAdapter = new FixturePreviewAdapter('dual_operator', 'empty');
    const { unmount: unmountEmpty } = render(<App adapter={emptyAdapter} />);
    expect(await screen.findByText(/No manageable Discord servers found/i)).toBeInTheDocument();
    unmountEmpty();

    const deniedAdapter = new FixturePreviewAdapter('dual_operator', 'denied');
    const { unmount: unmountDenied } = render(<App adapter={deniedAdapter} />);
    expect(await screen.findByText(/Access revoked or missing/i)).toBeInTheDocument();
    unmountDenied();

    const unavailableAdapter = new FixturePreviewAdapter('dual_operator', 'unavailable');
    const { unmount: unmountUnavailable } = render(<App adapter={unavailableAdapter} />);
    expect(await screen.findByText(/Server verification unavailable/i)).toBeInTheDocument();
    unmountUnavailable();

    const loadingAdapter = new FixturePreviewAdapter('dual_operator', 'loading');
    render(<App adapter={loadingAdapter} />);
    expect(screen.getByRole('status', { name: /Loading server diagnostics/i })).toBeInTheDocument();
  });

  it('prevents stale responses from overwriting the newly selected server during rapid switching', async () => {
    let resolveGuildA!: (value: GuildDetail) => void;
    let resolveGuildB!: (value: GuildDetail) => void;

    const guilds: GuildSummary[] = [
      {
        id: '100000000000000001',
        name: 'Alder Server',
        iconHash: null,
        authorityReason: 'owner',
        installationStatus: 'installed',
        diagnosticStatus: 'healthy',
        diagnosticsEnabled: true,
        lastDiagnosticAt: '2026-12-04T20:00:00Z',
      },
      {
        id: '200000000000000002',
        name: 'Birch Server',
        iconHash: null,
        authorityReason: 'manage_guild',
        installationStatus: 'installed',
        diagnosticStatus: 'healthy',
        diagnosticsEnabled: true,
        lastDiagnosticAt: '2026-12-04T20:00:00Z',
      },
    ];

    const makeDetail = (g: GuildSummary): GuildDetail => ({
      guild: g,
      userAuthority: { authorized: true, reason: g.authorityReason, checkedAt: '2026-12-04T20:00:00Z' },
      botAccess: {
        installationStatus: 'installed',
        hasAdministratorGrant: false,
        checkedAt: '2026-12-04T20:00:00Z',
        summary: `Summary for ${g.name}`,
        permissions: [],
        channelScopeNote: 'Server-level verified.',
      },
      module: {
        id: 'diagnostics',
        name: 'Diagnostics',
        enabled: true,
        description: 'Diagnostics description.',
      },
      attention: [],
      auditEvents: [],
    });

    let callCount = 0;
    const adapter: IntendantAdapter = {
      mode: 'live',
      signInUrl: '/api/auth/login',
      getSession: async (): Promise<SessionResponse> => ({
        authenticated: true,
        configured: true,
        user: { id: '1', username: 'chase', globalName: 'Chase', avatarHash: null },
        csrfToken: 'csrf',
      }),
      listGuilds: async () => guilds,
      getGuildDetail: async (guildId: string) => {
        callCount += 1;
        if (callCount === 1) {
          return makeDetail(guilds[0]);
        }
        if (guildId === guilds[0].id) {
          return new Promise((res) => {
            resolveGuildA = res;
          });
        }
        return new Promise((res) => {
          resolveGuildB = res;
        });
      },
      refreshDiagnostics: async () => makeDetail(guilds[1]),
      setDiagnosticsEnabled: async () => makeDetail(guilds[1]),
      signOut: async () => {},
    };

    render(<App adapter={adapter} />);
    expect(await screen.findByRole('heading', { name: 'Alder Server' })).toBeInTheDocument();

    // Trigger fetch for Birch, then resolve Birch
    fireEvent.click(screen.getByLabelText('Server'));
    fireEvent.click(await screen.findByRole('option', { name: /Birch Server/i }));

    resolveGuildB(makeDetail(guilds[1]));
    expect(await screen.findByRole('heading', { name: 'Birch Server' })).toBeInTheDocument();

    // Now switch to Alder (will hang), then quickly switch back to Birch
    fireEvent.click(screen.getByLabelText('Server'));
    fireEvent.click(await screen.findByRole('option', { name: /Alder Server/i }));

    fireEvent.click(screen.getByLabelText('Server'));
    fireEvent.click(await screen.findByRole('option', { name: /Birch Server/i }));

    // Resolve Birch first, then resolve stale Alder response AFTER Birch
    resolveGuildB(makeDetail(guilds[1]));
    expect(await screen.findByRole('heading', { name: 'Birch Server' })).toBeInTheDocument();

    resolveGuildA(makeDetail(guilds[0]));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Birch Server' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('heading', { name: 'Alder Server' })).not.toBeInTheDocument();
  });

  it('wires sign-in routing, diagnostics toggle feedback, and inline refresh error handling in live mode', async () => {
    const unauthAdapter: IntendantAdapter = {
      mode: 'live',
      signInUrl: '/api/auth/login',
      getSession: async () => ({
        authenticated: false,
        configured: true,
        user: null,
        csrfToken: null,
      }),
      listGuilds: async () => [],
      getGuildDetail: async () => {
        throw new Error('unused');
      },
      refreshDiagnostics: async () => {
        throw new Error('unused');
      },
      setDiagnosticsEnabled: async () => {
        throw new Error('unused');
      },
      signOut: async () => {},
    };

    const { unmount } = render(<App adapter={unauthAdapter} />);
    const signInLink = await screen.findByRole('link', { name: /Continue with Discord/i });
    expect(signInLink).toHaveAttribute('href', '/api/auth/login');
    expect(document.documentElement).toHaveClass('dark');
    unmount();

    const guild: GuildSummary = {
      id: '100000000000000001',
      name: 'Live Guild',
      iconHash: null,
      authorityReason: 'owner',
      installationStatus: 'installed',
      diagnosticStatus: 'healthy',
      diagnosticsEnabled: true,
      lastDiagnosticAt: '2026-12-04T20:00:00Z',
    };
    let diagnosticsEnabled = true;
    const makeLiveDetail = (): GuildDetail => ({
      guild: { ...guild, diagnosticsEnabled },
      userAuthority: { authorized: true, reason: 'owner', checkedAt: '2026-12-04T20:00:00Z' },
      botAccess: {
        installationStatus: 'installed',
        hasAdministratorGrant: false,
        checkedAt: '2026-12-04T20:00:00Z',
        summary: 'Minimal permissions verified.',
        permissions: [],
        channelScopeNote: 'Server-level verified.',
      },
      module: {
        id: 'diagnostics',
        name: 'Diagnostics',
        enabled: diagnosticsEnabled,
        description: 'Diagnostics description.',
      },
      attention: [],
      auditEvents: [],
    });

    const toggleSpy = vi.fn(async (_id: string, next: boolean) => {
      diagnosticsEnabled = next;
      return makeLiveDetail();
    });
    const refreshSpy = vi.fn(async () => {
      throw new AdapterError(503, 'DISCORD_API_UNAVAILABLE', 'Discord temporarily rate-limited.');
    });

    const liveAdapter: IntendantAdapter = {
      mode: 'live',
      signInUrl: '/api/auth/login',
      getSession: async () => ({
        authenticated: true,
        configured: true,
        user: { id: '1', username: 'chase', globalName: 'Chase', avatarHash: null },
        csrfToken: 'csrf',
      }),
      listGuilds: async () => [guild],
      getGuildDetail: async () => makeLiveDetail(),
      refreshDiagnostics: refreshSpy,
      setDiagnosticsEnabled: toggleSpy,
      signOut: async () => {},
    };

    render(<App adapter={liveAdapter} />);
    expect(await screen.findByRole('heading', { name: 'Live Guild' })).toBeInTheDocument();

    // Failed check keeps user on Overview and shows inline alert
    fireEvent.click(screen.getByRole('button', { name: /Run a check/i }));
    expect(await screen.findByText(/Discord temporarily rate-limited/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Live Guild' })).toBeInTheDocument();

    // Navigate to Setup & Permissions and toggle Diagnostics switch
    fireEvent.click(screen.getByRole('button', { name: /Setup & Permissions/i }));
    const switchEl = await screen.findByRole('switch', { name: /Enable Diagnostics/i });
    fireEvent.click(switchEl);

    await waitFor(() => {
      expect(toggleSpy).toHaveBeenCalledWith('100000000000000001', false);
    });
    expect(await screen.findByText(/Saved \(disabled\)/i)).toBeInTheDocument();
  });
});
