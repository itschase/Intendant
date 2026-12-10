// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type {
  GuildDetail,
  GuildRolesResponse,
  GuildSummary,
  InstallUrlsResponse,
  SessionResponse,
} from '../shared/types';
import App from '../src/App';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { FixtureAppRoot } from '../src/fixture/FixtureAppRoot';
import { AdapterError, type IntendantAdapter } from '../src/lib/data-adapter';

let matchMediaMatches = false;

beforeAll(() => {
  // Route bundles load lazily; allow the same startup budget on a busy test worker.
  configure({ asyncUtilTimeout: 5000 });
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => {
      let matches = false;
      if (query.includes('max-width')) {
        matches = matchMediaMatches;
      } else if (query.includes('min-width: 1024px')) {
        matches = window.innerWidth >= 1024;
      }
      return {
        matches,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      };
    },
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
  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterEach(() => {
  cleanup();
  matchMediaMatches = false;
  window.innerWidth = 1024;
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');
  document.documentElement.classList.remove('dark');
});

function makeBaseAdapterStubs(): Pick<
  IntendantAdapter,
  | 'buildSignInUrl'
  | 'acknowledgeIssue'
  | 'reopenIssue'
  | 'getDiscordAuditLog'
  | 'getNotificationsWorkspace'
  | 'updateNotificationPreferences'
  | 'markNotificationRead'
  | 'sendStaffNotification'
  | 'getGuildMembers'
  | 'getMemberChannelAccess'
  | 'getGuildAppearance'
  | 'updateGuildAppearance'
  | 'resetGuildAppearance'
  | 'getEmbedsWorkspace'
  | 'createEmbedTemplate'
  | 'updateEmbedTemplate'
  | 'publishTemplateRevision'
  | 'duplicateEmbedTemplate'
  | 'exportEmbedTemplate'
  | 'publishEmbedToDiscord'
  | 'editEmbedPublication'
  | 'deleteEmbedPublication'
  | 'reconcileEmbedPublication'
  | 'scheduleEmbedPublication'
  | 'updateScheduledPublication'
  | 'deleteScheduledPublication'
  | 'createManagedWebhook'
  | 'verifyExistingWebhook'
  | 'updateWebhook'
  | 'deleteWebhook'
  | 'saveSenderProfile'
  | 'deleteSenderProfile'
  | 'uploadGuildMedia'
  | 'deleteGuildMedia'
  | 'getSocialWorkspace'
  | 'createSocialRule'
  | 'updateSocialRule'
  | 'deleteSocialRule'
  | 'testSocialRule'
  | 'checkSocialRuleNow'
> {
  return {
    buildSignInUrl: (returnTo?: string) =>
      returnTo ? `/api/auth/login?returnTo=${encodeURIComponent(returnTo)}` : '/api/auth/login',
    acknowledgeIssue: async () => {
      throw new Error('unused');
    },
    reopenIssue: async () => {
      throw new Error('unused');
    },
    getDiscordAuditLog: async () => {
      throw new Error('unused');
    },
    getNotificationsWorkspace: async () => {
      throw new Error('unused');
    },
    updateNotificationPreferences: async () => {
      throw new Error('unused');
    },
    markNotificationRead: async () => ({ ok: true, unreadCount: 0 }),
    sendStaffNotification: async () => ({ ok: true, deliveries: [] }),
    getGuildMembers: async () => {
      throw new Error('unused');
    },
    getMemberChannelAccess: async () => {
      throw new Error('unused');
    },
    getGuildAppearance: async () => {
      throw new Error('unused');
    },
    updateGuildAppearance: async () => {
      throw new Error('unused');
    },
    resetGuildAppearance: async () => {
      throw new Error('unused');
    },
    getEmbedsWorkspace: async () => {
      throw new Error('unused');
    },
    createEmbedTemplate: async () => {
      throw new Error('unused');
    },
    updateEmbedTemplate: async () => {
      throw new Error('unused');
    },
    publishTemplateRevision: async () => {
      throw new Error('unused');
    },
    duplicateEmbedTemplate: async () => {
      throw new Error('unused');
    },
    exportEmbedTemplate: async () => ({}),
    publishEmbedToDiscord: async () => {
      throw new Error('unused');
    },
    editEmbedPublication: async () => {
      throw new Error('unused');
    },
    deleteEmbedPublication: async () => {
      throw new Error('unused');
    },
    reconcileEmbedPublication: async () => {
      throw new Error('unused');
    },
    scheduleEmbedPublication: async () => {
      throw new Error('unused');
    },
    updateScheduledPublication: async () => {
      throw new Error('unused');
    },
    deleteScheduledPublication: async () => {
      throw new Error('unused');
    },
    createManagedWebhook: async () => {
      throw new Error('unused');
    },
    verifyExistingWebhook: async () => {
      throw new Error('unused');
    },
    updateWebhook: async () => {
      throw new Error('unused');
    },
    deleteWebhook: async () => {
      throw new Error('unused');
    },
    saveSenderProfile: async () => {
      throw new Error('unused');
    },
    deleteSenderProfile: async () => {
      throw new Error('unused');
    },
    uploadGuildMedia: async () => {
      throw new Error('unused');
    },
    deleteGuildMedia: async () => {
      throw new Error('unused');
    },
    getSocialWorkspace: async () => {
      throw new Error('unused');
    },
    createSocialRule: async () => {
      throw new Error('unused');
    },
    updateSocialRule: async () => {
      throw new Error('unused');
    },
    deleteSocialRule: async () => {
      throw new Error('unused');
    },
    testSocialRule: async () => {
      throw new Error('unused');
    },
    checkSocialRuleNow: async () => {
      throw new Error('unused');
    },
  };
}

function makeInstallUrls(guildId?: string): InstallUrlsResponse {
  const guildQuery = guildId ? `&guild_id=${guildId}&disable_guild_select=true` : '';
  return {
    configured: true,
    canGenerateInvite: true,
    guildId: guildId ?? null,
    integrationType: 0,
    scopes: ['bot', 'applications.commands'],
    adminUrl: `https://discord.com/oauth2/authorize?client_id=123&integration_type=0&scope=bot%20applications.commands&permissions=8${guildQuery}`,
    adminPermissionsBitfield: '8',
    note: 'Uses Guild Install context. Opening the link does not confirm installation.',
  };
}

function makeStubRoles(g: GuildSummary): GuildRolesResponse {
  return {
    guild: { id: g.id, name: g.name, iconHash: g.iconHash },
    checkedAt: '2026-12-04T20:00:00Z',
    lastSuccessfulCheckAt: '2026-12-04T20:00:00Z',
    userAuthority: {
      authorized: true,
      reason: g.authorityReason,
      checkedAt: '2026-12-04T20:00:00Z',
    },
    installationStatus: g.installationStatus,
    rateLimited: false,
    retryAfterSeconds: null,
    statusMessage: `Loaded 2 roles for ${g.name}.`,
    botRoleContext: {
      botHasAdministrator: false,
      botHasManageRoles: true,
      botHasViewChannel: true,
      botHighestRoleId: `${g.id}1`,
      botHighestRoleName: 'Intendant',
      botHighestRolePosition: 1,
      botRoleIds: [`${g.id}1`],
    },
    channelCoverage: {
      status: 'partial_verified',
      checkedVisibleChannels: 1,
      summary: `Checked 1 visible channel in ${g.name}.`,
      unverifiedScopes: ['Threads are not covered.'],
    },
    roles: [
      {
        id: `${g.id}1`,
        name: 'Intendant',
        position: 1,
        colorHex: null,
        hoist: false,
        mentionable: false,
        isEveryone: false,
        managed: true,
        managedReason: 'Integration role bound automatically to a Discord bot application.',
        botHoldsRole: true,
        isBotHighestRole: true,
        hierarchyRelation: 'bot_highest',
        hierarchyExplanation: `This is Intendant’s highest role in ${g.name}.`,
        manageability: 'blocked_managed',
        manageabilityExplanation: 'Integration role cannot be assigned manually.',
        rawPermissions: String(1n << 28n),
        hasAdministrator: false,
        meaningfulPermissions: [
          {
            key: 'manage_roles',
            label: 'Manage Roles',
            category: 'management',
            description: 'Can manage roles below its highest role.',
          },
        ],
        channelOverwrites: [],
      },
      {
        id: g.id,
        name: '@everyone',
        position: 0,
        colorHex: null,
        hoist: false,
        mentionable: false,
        isEveryone: true,
        managed: false,
        managedReason: null,
        botHoldsRole: true,
        isBotHighestRole: false,
        hierarchyRelation: 'everyone',
        hierarchyExplanation: '@everyone is position 0.',
        manageability: 'blocked_everyone',
        manageabilityExplanation: '@everyone cannot be assigned.',
        rawPermissions: '0',
        hasAdministrator: false,
        meaningfulPermissions: [],
        channelOverwrites: [],
      },
    ],
  };
}

function openGuild(id = '100000000000000001') {
  window.history.replaceState({}, '', '/app/servers/' + id + '/overview');
}

describe('Intendant UI flows and state isolation', () => {
  it('starts on the installed server home, opens a workspace, and returns via the wordmark or browser navigation', async () => {
    window.history.replaceState({}, '', '/app');
    render(<FixtureAppRoot />);
    expect(await screen.findByRole('heading', { name: 'Your servers' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Alder Community' })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Server' })).toHaveTextContent('Select server');
    fireEvent.click(screen.getByRole('link', { name: 'Alder Community' }));
    expect(await screen.findByRole('heading', { name: 'Alder Community' })).toBeInTheDocument();
    const logo = document.querySelector('[data-sidebar="sidebar"] a[aria-label="Intendant home"]');
    expect(logo).toHaveClass('select-none');
    fireEvent.click(logo!);
    expect(await screen.findByRole('heading', { name: 'Your servers' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/app');
    window.history.replaceState({}, '', '/app/servers/100000000000000001/overview');
    fireEvent(window, new PopStateEvent('popstate'));
    expect(await screen.findByRole('heading', { name: 'Alder Community' })).toBeInTheDocument();
    window.history.replaceState({}, '', '/app');
    fireEvent(window, new PopStateEvent('popstate'));
    expect(await screen.findByRole('heading', { name: 'Your servers' })).toBeInTheDocument();
  });

  it('retries a failed deep workspace load without leaving a blank tab', async () => {
    const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
    Object.defineProperty(adapter, 'mode', { value: 'live' });
    const getGuildDetail = adapter.getGuildDetail.bind(adapter);
    let deferred!: () => void;
    let attempts = 0;
    let restoreWorkspace!: () => void;
    const getSocialWorkspace = adapter.getSocialWorkspace.bind(adapter);
    vi.spyOn(adapter, 'getSocialWorkspace').mockImplementation(async (id) => {
      await new Promise<void>((resolve) => { restoreWorkspace = resolve });
      return getSocialWorkspace(id);
    });
    vi.spyOn(adapter, 'getGuildDetail').mockImplementation(async (id) => {
      if (++attempts === 1) throw new AdapterError(503, 'DISCORD_AUTHORITY_UNAVAILABLE', 'Discord temporarily rate limited.');
      await new Promise<void>((resolve) => { deferred = resolve });
      return getGuildDetail(id);
    });
    window.history.replaceState({}, '', '/app/servers/100000000000000001/social');
    render(<App adapter={adapter} />);
    // Fixture data and deferred responses exercise the live retry presentation.
    expect(await screen.findByText('Server verification unavailable')).toBeInTheDocument();
    expect(screen.getByText('Discord temporarily rate limited.')).toBeInTheDocument();
    expect(restoreWorkspace).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Retry check' }));
    expect(await screen.findByRole('status', { name: 'Loading server diagnostics' })).toBeInTheDocument();
    expect(restoreWorkspace).toBeUndefined();
    deferred();
    await waitFor(() => expect(restoreWorkspace).toBeTypeOf('function'), { timeout: 4_000 });
    restoreWorkspace();
    expect(await screen.findByRole('heading', { name: 'Social Alerts' }, { timeout: 4_000 })).toBeInTheDocument();
  });
  it('uses the server picker without copy-link controls or a global quick-switch hotkey', async () => {
    openGuild();
    render(<FixtureAppRoot />);
    await screen.findByRole('heading', { name: 'Alder Community' });
    expect(screen.getByRole('combobox', { name: 'Server' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /copy link|quick switch/i })).not.toBeInTheDocument();
    const keyboardEvent = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true });
    window.dispatchEvent(keyboardEvent);
    expect(keyboardEvent.defaultPrevented).toBe(false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('defaults to dark theme, toggles to light theme, and opens the account dropdown menu', async () => {
    openGuild();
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
    const accountTrigger = screen.getByRole('button', { name: 'Account menu for Example Operator' });
    fireEvent.keyDown(accountTrigger, { key: 'Enter' });
    expect(await screen.findByText('@operator_example')).toBeInTheDocument();
  });

  it('opens mobile Sheet navigation, switches server, and closes Sheet on selection', async () => {
    matchMediaMatches = true;
    window.innerWidth = 375;
    openGuild();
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
    openGuild();
    render(<FixtureAppRoot />);

    // Alder has Administrator but still needs a role placement change.
    expect(await screen.findByRole('heading', { name: 'Alder Community' })).toBeInTheDocument();
    expect(screen.getByText(/Move Intendant to the top of the role list/i)).toBeInTheDocument();
    expect(screen.getByText(/Fixture preview — not connected to Discord or Cloudflare/i)).toBeInTheDocument();

    // No uppercase utility classes on headings or section labels
    expect(document.querySelectorAll('.uppercase').length).toBe(0);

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

    // Birch is locked. Switch back to Alder to exercise Activity filtering.
    expect(screen.queryByRole('button', { name: /^Activity$/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Server'));
    fireEvent.click(await screen.findByRole('option', { name: /Alder Community/i }));
    await screen.findByRole('heading', { name: 'Alder Community' });
    fireEvent.click(screen.getByRole('button', { name: /^Activity$/i }));
    expect(await screen.findByRole('heading', { name: 'Example Activity' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Missing permissions$/i }));
    expect(await screen.findByText(/No matching activity/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Clear filters/i }));
    const activityMatches = await screen.findAllByText(
      /Alder Administrator permissions verified/i,
    );
    expect(activityMatches.length).toBeGreaterThan(0);
  });

  it('shows only the selected server’s issues and links to its audit activity', async () => {
    openGuild();
    render(<FixtureAppRoot />);
    await screen.findByRole('heading', { name: 'Alder Community' });
    fireEvent.click(screen.getByRole('button', { name: 'Server diagnostics (1)' }));
    // This assertion follows the first lazy Diagnostics import, which can take over one second on a busy runner.
    expect(await screen.findByRole('heading', { name: 'Diagnostics' }, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText('Suggested fix')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Move Intendant to the top/i })).toBeInTheDocument();
    const checkArea = screen.getByRole('group', { name: 'Filter by check area' });
    fireEvent.click(within(checkArea).getByRole('button', { name: 'Installation' }));
    expect(screen.queryByRole('heading', { name: /Move Intendant to the top/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Prepare report' }));
    const reportDialog = screen.getByRole('dialog', { name: 'Diagnostics report' });
    const report = within(reportDialog).getByLabelText('Report preview') as HTMLTextAreaElement;
    expect(report.value).toContain('Findings included: 0');
    expect(report.value).not.toMatch(/Alder Community|Birch Workshop/);
    fireEvent.click(within(reportDialog).getByRole('button', { name: 'Close' }));
    fireEvent.click(within(checkArea).getByRole('button', { name: 'Permissions' }));
    expect(screen.getByRole('heading', { name: /Move Intendant to the top/i })).toBeInTheDocument();
    fireEvent.click(within(checkArea).getByRole('button', { name: 'All checks' }));

    fireEvent.click(screen.getByLabelText('Server'));
    fireEvent.click(await screen.findByRole('option', { name: /Birch Workshop/i }));
    expect(await screen.findByRole('heading', { name: /Bot channel access could not be verified/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Move Intendant to the top/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Restore Administrator for Intendant in Birch Workshop/i)).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: 'View audit activity' })).not.toBeInTheDocument();
    expect(screen.getByText('Features paused for this server')).toBeInTheDocument();
  });

  it('shows Setup actionable checklist, invite-to-recheck flow, and missing-permission remediation', async () => {
    openGuild();
    render(<FixtureAppRoot />);
    expect(await screen.findByRole('heading', { name: 'Alder Community' })).toBeInTheDocument();

    // Navigate to Setup on Alder (healthy)
    const sidebar = document.querySelector('[data-sidebar="sidebar"]') as HTMLElement;
    fireEvent.click(within(sidebar).getByRole('button', { name: /^Setup$/i }));
    expect(await screen.findByRole('heading', { name: 'Setup' })).toBeInTheDocument();
    expect(screen.getByText(/What needs doing/i)).toBeInTheDocument();
    expect(screen.getByText(/1\. Account can manage this server/i)).toBeInTheDocument();
    expect(screen.getByText(/2\. Intendant bot installed/i)).toBeInTheDocument();
    expect(screen.getByText(/3\. Administrator verified/i)).toBeInTheDocument();
    expect(screen.getByText(/Intendant role at the top/i)).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /Enable Diagnostics/i })).toBeInTheDocument();

    // Switch to Birch Workshop (missing View Channel)
    fireEvent.click(screen.getByLabelText('Server'));
    fireEvent.click(await screen.findByRole('option', { name: /Birch Workshop/i }));
    expect(
      await screen.findByText(/open Server Settings → Roles → Intendant, enable Administrator/i),
    ).toBeInTheDocument();

    // Switch fixture review state to Bot missing (remounts App at Overview), then open Setup
    fireEvent.click(screen.getByRole('button', { name: /Bot missing/i }));
    expect(
      (await screen.findAllByText(/Intendant is not installed on this server/i)).length,
    ).toBeGreaterThan(0);
    const sidebarAfterReset = document.querySelector('[data-sidebar="sidebar"]') as HTMLElement;
    fireEvent.click(within(sidebarAfterReset).getByRole('button', { name: /^Setup$/i }));
    expect(
      await screen.findByText(/In production, Setup generates server-specific Discord invites here/i),
    ).toBeInTheDocument();
  });

  it('supports server-specific Administrator invites and explicit installation recheck in live Setup mode', async () => {
    let installed = false;
    let movedToTop = false;
    const guild: GuildSummary = {
      id: '300000000000000003',
      name: 'Cedar Guild',
      iconHash: null,
      authorityReason: 'owner',
      installationStatus: 'not_installed',
      diagnosticStatus: 'not_installed',
      diagnosticsEnabled: true,
      lastDiagnosticAt: '2026-12-04T20:00:00Z',
      lastSuccessfulCheckAt: null,
    };

    const makeDetail = (): GuildDetail => ({
      guild: {
        ...guild,
        installationStatus: installed ? 'installed' : 'not_installed',
        diagnosticStatus: installed ? 'healthy' : 'not_installed',
        lastSuccessfulCheckAt: installed ? '2026-12-04T20:05:00Z' : null,
      },
      userAuthority: { authorized: true, reason: 'owner', checkedAt: '2026-12-04T20:05:00Z' },
      botAccess: {
        installationStatus: installed ? 'installed' : 'not_installed',
        hasAdministratorGrant: installed ? true : null,
        checkedAt: '2026-12-04T20:05:00Z',
        lastSuccessfulCheckAt: installed ? '2026-12-04T20:05:00Z' : null,
        summary: installed ? 'Bot installed with Administrator.' : 'Bot not installed.',
        roleHierarchy: installed ? {
          highestBotRoleName: 'Intendant',
          highestServerRoleName: movedToTop ? 'Intendant' : 'Community Admin',
          rolesAboveBot: movedToTop ? 0 : 1,
        } : undefined,
        permissions: [],
        channelScopeNote: 'Server-level scope.',
      },
      installSupport: {
        canGenerateInvite: true,
        inviteUrl:
          'https://discord.com/oauth2/authorize?client_id=123&integration_type=0&scope=bot%20applications.commands&permissions=8&guild_id=300000000000000003&disable_guild_select=true',
        adminInviteUrl:
          'https://discord.com/oauth2/authorize?client_id=123&integration_type=0&scope=bot%20applications.commands&permissions=8&guild_id=300000000000000003&disable_guild_select=true',
        integrationType: 0,
        scopes: ['bot', 'applications.commands'],
        requestedPermissionsBitfield: '8',
        requestedPermissionLabels: ['Administrator'],
        note: 'Uses Guild Install context. Opening the link does not confirm installation.',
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

    const adapter: IntendantAdapter = Object.assign<IntendantAdapter, Partial<IntendantAdapter>>(new FixturePreviewAdapter(), {
      ...makeBaseAdapterStubs(),
      mode: 'live',
      signInUrl: '/api/auth/login',
      getSession: async (): Promise<SessionResponse> => ({
        authenticated: true,
        configured: true,
        user: { id: '1', username: 'chase', globalName: 'Chase', avatarHash: null },
        csrfToken: 'csrf',
      }),
      getInstallUrls: async (id) => makeInstallUrls(id),
      listGuilds: async () => [guild],
      getGuildDetail: async () => makeDetail(),
      getGuildRoles: async () => makeStubRoles(guild),
      refreshDiagnostics: async () => {
        installed = true;
        return makeDetail();
      },
      setDiagnosticsEnabled: async () => makeDetail(),
      signOut: async () => {},
    });

    openGuild('300000000000000003');
    render(<App adapter={adapter} />);
    expect(await screen.findByRole('heading', { name: 'Cedar Guild' })).toBeInTheDocument();

    const sidebar = document.querySelector('[data-sidebar="sidebar"]') as HTMLElement;
    fireEvent.click(within(sidebar).getByRole('button', { name: /^Setup$/i }));

    const adminLink = await screen.findByRole('link', {
      name: /^Add to Discord$/i,
    });
    expect(adminLink).toHaveAttribute('href', expect.stringContaining('permissions=8'));
    expect(adminLink).toHaveAttribute('href', expect.stringContaining('integration_type=0'));
    expect(adminLink).toHaveAttribute('href', expect.stringContaining('guild_id=300000000000000003'));
    expect(adminLink).toHaveAttribute('href', expect.stringContaining('disable_guild_select=true'));
    expect(adminLink).toHaveAttribute('target', '_blank');



    // Clicking invite link marks awaiting recheck rather than assuming installation
    fireEvent.click(adminLink);
    expect(
      await screen.findByText(/Opening or canceling the link does not confirm installation/i),
    ).toBeInTheDocument();

    const recheckButton = screen.getByRole('button', { name: /Recheck installation/i });
    fireEvent.click(recheckButton);

    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /Install with limited permissions/i })).not.toBeInTheDocument();
    });
    expect(screen.getByText(/Confirmed in Cedar Guild/i)).toBeInTheDocument();
    expect(screen.getByText(/move Intendant above Community Admin/i)).toBeInTheDocument();

    const roleSetupLink = screen.getByRole('link', { name: /Open server in Discord/i });
    expect(roleSetupLink).toHaveAttribute('href', 'https://discord.com/channels/300000000000000003');
    fireEvent.click(roleSetupLink);
    movedToTop = true;
    fireEvent.focus(window);
    expect(await screen.findByText('Intendant is the highest server role.')).toBeInTheDocument();
  });

  it('routes the public landing sign-in to Apply without fetching a bot install link', async () => {
    const getInstallUrlsSpy = vi.fn(async (id?: string) => makeInstallUrls(id));
    const unauthAdapter: IntendantAdapter = Object.assign<IntendantAdapter, Partial<IntendantAdapter>>(new FixturePreviewAdapter(), {
      ...makeBaseAdapterStubs(),
      mode: 'live',
      signInUrl: '/api/auth/login',
      getSession: async () => ({
        authenticated: false,
        configured: true,
        user: null,
        csrfToken: null,
      }),
      getInstallUrls: getInstallUrlsSpy,
      listGuilds: async () => [],
      getGuildDetail: async () => {
        throw new Error('unused');
      },
      getGuildRoles: async () => {
        throw new Error('unused');
      },
      refreshDiagnostics: async () => {
        throw new Error('unused');
      },
      setDiagnosticsEnabled: async () => {
        throw new Error('unused');
      },
      signOut: async () => {},
    });

    render(<App adapter={unauthAdapter} />);
    const header = await screen.findByRole('banner');
    const signInLink = await within(header).findByRole('link', { name: 'Sign in with Discord' });
    expect(signInLink).toHaveAttribute('href', '/api/auth/login?returnTo=%2Fapply');
    expect(screen.queryByRole('button', { name: /Add to Discord/i })).not.toBeInTheDocument();
    expect(getInstallUrlsSpy).not.toHaveBeenCalled();
  });

  it('supports Add to Discord and Refresh servers without signing out when manageable servers list is empty', async () => {
    window.history.replaceState({}, '', '/app');
    let guilds: GuildSummary[] = [];
    const newGuild: GuildSummary = {
      id: '300000000000000003',
      name: 'Cedar Guild',
      iconHash: null,
      authorityReason: 'owner',
      installationStatus: 'not_installed',
      diagnosticStatus: 'not_installed',
      diagnosticsEnabled: true,
      lastDiagnosticAt: null,
      lastSuccessfulCheckAt: null,
    };

    const adapter: IntendantAdapter = Object.assign<IntendantAdapter, Partial<IntendantAdapter>>(new FixturePreviewAdapter(), {
      ...makeBaseAdapterStubs(),
      mode: 'live',
      signInUrl: '/api/auth/login',
      getSession: async () => ({
        authenticated: true,
        configured: true,
        user: { id: '1', username: 'chase', globalName: 'Chase', avatarHash: null },
        csrfToken: 'csrf',
      }),
      getInstallUrls: async (id) => makeInstallUrls(id),
      listGuilds: async (serverId) => serverId === newGuild.id ? [newGuild] : guilds,
      getGuildDetail: async () => ({
        guild: newGuild,
        userAuthority: { authorized: true, reason: 'owner', checkedAt: '2026-12-04T20:05:00Z' },
        botAccess: {
          installationStatus: 'not_installed',
          hasAdministratorGrant: null,
          checkedAt: '2026-12-04T20:05:00Z',
          lastSuccessfulCheckAt: null,
          summary: 'Bot is not installed yet.',
          permissions: [],
          channelScopeNote: 'Server-level scope.',
        },
        installSupport: {
          canGenerateInvite: true,
          inviteUrl: makeInstallUrls(newGuild.id).adminUrl,
          adminInviteUrl: makeInstallUrls(newGuild.id).adminUrl,
          integrationType: 0,
          scopes: ['bot', 'applications.commands'],
          requestedPermissionsBitfield: '8',
          requestedPermissionLabels: ['Administrator'],
          note: 'Minimal invite.',
        },
        module: {
          id: 'diagnostics',
          name: 'Diagnostics',
          enabled: true,
          description: 'Diagnostics description.',
        },
        attention: [],
        auditEvents: [],
      }),
      getGuildRoles: async () => makeStubRoles(newGuild),
      refreshDiagnostics: async () => {
        throw new Error('unused');
      },
      setDiagnosticsEnabled: async () => {
        throw new Error('unused');
      },
      signOut: async () => {},
    });

    const { unmount } = render(<App adapter={adapter} />);
    expect(
      await screen.findByText(/No manageable Discord servers found/i),
    ).toBeInTheDocument();

    // Never asks user to sign out and back in
    expect(screen.queryByText(/sign out and back in/i)).not.toBeInTheDocument();

    // Add to Discord works without a selected server
    const main = document.getElementById('main-content') as HTMLElement;
    fireEvent.click(within(main).getByRole('button', { name: /Add to Discord/i }));
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByRole('link', { name: /^Add to Discord$/i }),
    ).toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Server becomes manageable; Refresh servers loads it without signing out
    guilds = [{ ...newGuild, installationStatus: 'installed', diagnosticStatus: 'healthy' }];
    fireEvent.click(within(main).getByRole('button', { name: /Refresh servers/i }));
    expect(await within(main).findByRole('link', { name: 'Cedar Guild' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/app');
    fireEvent.click(within(main).getByRole('link', { name: 'Cedar Guild' }));
    expect(await screen.findByRole('heading', { name: 'Cedar Guild' })).toBeInTheDocument();

    unmount();
    window.history.replaceState({}, '', '/app');
    guilds = [];
    render(<App adapter={adapter} />);
    const serverId = await screen.findByLabelText('Discord server ID');
    fireEvent.change(serverId, { target: { value: newGuild.id } });
    fireEvent.submit(serverId.closest('form')!);
    expect(await screen.findByRole('heading', { name: 'Setup' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/app/servers/' + newGuild.id + '/setup');
    window.sessionStorage.removeItem('intendant:server:1');
  });

  it('shows pre-install servers with Invite bot, ignores forged URL params, and rechecks live Discord state on focus return', async () => {
    window.history.replaceState({}, '', '/app/servers/300000000000000003/overview?guild_id=300000000000000003&permissions=8');

    let installed = false;
    const baseCedar: GuildSummary = {
      id: '300000000000000003',
      name: 'Cedar Guild',
      iconHash: null,
      authorityReason: 'owner',
      installationStatus: 'not_installed',
      diagnosticStatus: 'not_installed',
      diagnosticsEnabled: true,
      lastDiagnosticAt: '2026-12-04T20:00:00Z',
      lastSuccessfulCheckAt: null,
    };
    const unavailableElm: GuildSummary = {
      id: '400000000000000004',
      name: 'Elm Outage Server',
      iconHash: null,
      authorityReason: 'manage_guild',
      installationStatus: 'unavailable',
      diagnosticStatus: 'unavailable',
      diagnosticsEnabled: true,
      lastDiagnosticAt: null,
      lastSuccessfulCheckAt: null,
    };

    const makeCedarDetail = (): GuildDetail => ({
      guild: {
        ...baseCedar,
        installationStatus: installed ? 'installed' : 'not_installed',
        diagnosticStatus: installed ? 'healthy' : 'not_installed',
        lastSuccessfulCheckAt: '2026-12-04T20:05:00Z',
      },
      userAuthority: { authorized: true, reason: 'owner', checkedAt: '2026-12-04T20:05:00Z' },
      botAccess: {
        installationStatus: installed ? 'installed' : 'not_installed',
        hasAdministratorGrant: installed ? true : null,
        checkedAt: '2026-12-04T20:05:00Z',
        lastSuccessfulCheckAt: '2026-12-04T20:05:00Z',
        summary: installed ? 'Verified installed.' : 'Discord returned 404 Unknown Guild.',
        permissions: [],
        channelScopeNote: 'Server-level scope.',
      },
      installSupport: {
        canGenerateInvite: true,
        inviteUrl: makeInstallUrls(baseCedar.id).adminUrl,
        adminInviteUrl: makeInstallUrls(baseCedar.id).adminUrl,
        integrationType: 0,
        scopes: ['bot', 'applications.commands'],
        requestedPermissionsBitfield: '8',
        requestedPermissionLabels: ['Administrator'],
        note: 'Minimal invite.',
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

    const listGuildsSpy = vi.fn(async () => [
      {
        ...baseCedar,
        installationStatus: installed ? ('installed' as const) : ('not_installed' as const),
        diagnosticStatus: installed ? ('healthy' as const) : ('not_installed' as const),
      },
      unavailableElm,
    ]);
    const getDetailSpy = vi.fn(async () => makeCedarDetail());

    const adapter: IntendantAdapter = Object.assign<IntendantAdapter, Partial<IntendantAdapter>>(new FixturePreviewAdapter(), {
      ...makeBaseAdapterStubs(),
      mode: 'live',
      signInUrl: '/api/auth/login',
      getSession: async () => ({
        authenticated: true,
        configured: true,
        user: { id: '1', username: 'chase', globalName: 'Chase', avatarHash: null },
        csrfToken: 'csrf',
      }),
      getInstallUrls: async (id) => makeInstallUrls(id),
      listGuilds: listGuildsSpy,
      getGuildDetail: getDetailSpy,
      getGuildRoles: async () => makeStubRoles(baseCedar),
      refreshDiagnostics: async () => makeCedarDetail(),
      setDiagnosticsEnabled: async () => makeCedarDetail(),
      signOut: async () => {},
    });

    render(<App adapter={adapter} />);
    expect(await screen.findByRole('heading', { name: 'Cedar Guild' })).toBeInTheDocument();

    // URL query parameters NEVER mark the bot installed
    const main = document.getElementById('main-content') as HTMLElement;
    expect(within(main).getByText('Not installed')).toBeInTheDocument();

    // Sidebar displays Invite bot for pre-install server + Add to Discord + distinct switcher hints
    const sidebar = document.querySelector('[data-sidebar="sidebar"]') as HTMLElement;
    expect(within(sidebar).getByRole('button', { name: /^Invite bot$/i })).toBeInTheDocument();
    expect(within(sidebar).getByRole('button', { name: /Add to Discord/i })).toBeInTheDocument();
    expect(within(sidebar).getByRole('button', { name: /Refresh servers/i })).toBeInTheDocument();

    fireEvent.click(within(sidebar).getByLabelText('Server'));
    expect(screen.queryByText("Couldn't verify")).not.toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });

    // Clicking Invite bot opens server-locked dialog; returning while still not_installed (canceled) keeps Not installed
    fireEvent.click(within(sidebar).getByRole('button', { name: /^Invite bot$/i }));
    const dialog = await screen.findByRole('dialog');
    const adminLink = await within(dialog).findByRole('link', {
      name: /^Add to Discord$/i,
    });
    expect(adminLink).toHaveAttribute('href', expect.stringContaining('guild_id=300000000000000003'));
    fireEvent.click(adminLink);
    expect(await within(dialog).findByText(/Waiting for Discord confirmation/i)).toBeInTheDocument();

    // User returns without installing (canceled)
    fireEvent(window, new Event('focus'));
    expect(
      await screen.findByText(/Intendant is still not installed on Cedar Guild/i),
    ).toBeInTheDocument();
    expect(within(main).getByText('Not installed')).toBeInTheDocument();

    // User installs with Administrator, then returns -> live check confirms installation
    installed = true;
    fireEvent.click(adminLink);
    fireEvent(window, new Event('focus'));

    expect(
      await screen.findByText(/Verified with Discord: Intendant is installed on Cedar Guild/i),
    ).toBeInTheDocument();
  });

  it('renders Roles & Permissions with hierarchy vs permissions separation, search, filters, and large/error states', async () => {
    openGuild();
    render(<FixtureAppRoot />);
    expect(await screen.findByRole('heading', { name: 'Alder Community' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Roles & Permissions/i }));
    expect(await screen.findByRole('heading', { name: 'Example Roles & Permissions' })).toBeInTheDocument();

    // First selected role is Community Admin (position 5, above bot ceiling)
    expect(await screen.findByRole('heading', { name: 'Community Admin' })).toBeInTheDocument();
    expect(screen.getByText(/Grants full server-wide control and bypasses all channel permission denies/i)).toBeInTheDocument();

    // Inspect Moderator (manageable + visible channel overwrite #announcements)
    const modRow = screen.getByRole('button', { name: /Moderator/i });
    fireEvent.click(modRow);
    const detailPanel = screen.getByLabelText('Selected role details');
    expect(await within(detailPanel).findByRole('heading', { name: 'Moderator' })).toBeInTheDocument();
    expect(within(detailPanel).getByText('#announcements')).toBeInTheDocument();
    expect(within(detailPanel).getByText(/Timeout Members/i)).toBeInTheDocument();

    // Switch to Birch Workshop (lacks Manage Roles & View Channel)
    fireEvent.click(screen.getByLabelText('Server'));
    fireEvent.click(await screen.findByRole('option', { name: /Birch Workshop/i }));
    expect(await screen.findByRole('heading', { name: 'Administrator permission required' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Example Roles & Permissions' })).not.toBeInTheDocument();

    // Exercise Large roles (59 roles) + Search + Filter
    fireEvent.click(screen.getByRole('button', { name: /Large roles/i }));
    expect(await screen.findByRole('heading', { name: 'Alder Community' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Roles & Permissions/i }));
    expect(await screen.findByText(/Showing 59 of 59/i)).toBeInTheDocument();

    const searchInput = screen.getByLabelText('Search roles or permissions');
    fireEvent.change(searchInput, { target: { value: 'Hardware #14' } });
    expect(await screen.findByText(/Showing 1 of 59/i)).toBeInTheDocument();
    fireEvent.change(searchInput, { target: { value: '' } });

    const filterGroup = screen.getByRole('group', { name: 'Filter roles' });
    fireEvent.click(within(filterGroup).getByRole('button', { name: /Above bot/i }));
    expect(await screen.findByText(/Showing 1 of 59/i)).toBeInTheDocument();

    // Exercise Bot missing + Unavailable recovery navigation
    fireEvent.click(screen.getByRole('button', { name: /Bot missing/i }));
    expect(await screen.findByRole('heading', { name: 'Alder Community' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Roles & Permissions/i })).not.toBeInTheDocument();
    expect((await screen.findAllByText(/Intendant is not installed on this server/i)).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /Unavailable/i }));
    expect(await screen.findByText(/Server verification unavailable/i)).toBeInTheDocument();
  });

  it('opens Role details in a mobile Sheet when viewport width is narrow', async () => {
    matchMediaMatches = true;
    window.innerWidth = 375;
    openGuild();
    render(<FixtureAppRoot />);
    expect(await screen.findByRole('heading', { name: 'Alder Community' })).toBeInTheDocument();

    // Open mobile nav sheet and go to Roles & Permissions
    fireEvent.click(screen.getAllByRole('button', { name: /Toggle Sidebar/i })[0]);
    fireEvent.click(await screen.findByRole('button', { name: /Roles & Permissions/i }));

    expect(await screen.findByRole('heading', { name: 'Example Roles & Permissions' })).toBeInTheDocument();
    const modRow = await screen.findByRole('button', { name: /Moderator/i });
    fireEvent.click(modRow);

    const detailSheet = await screen.findByRole('dialog');
    expect(detailSheet).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Role details' })).toBeInTheDocument();
    expect(screen.getByText('#announcements')).toBeInTheDocument();

    fireEvent.keyDown(detailSheet, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('exercises all fixture review states (empty, denied, unavailable, loading)', async () => {
    window.history.replaceState({}, '', '/app');
    const emptyAdapter = new FixturePreviewAdapter('dual_operator', 'empty');
    const { unmount: unmountEmpty } = render(<App adapter={emptyAdapter} />);
    expect(await screen.findByText(/No manageable Discord servers found/i)).toBeInTheDocument();
    unmountEmpty();

    openGuild();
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

  it('prevents stale responses from overwriting the newly selected server during rapid switching across Overview and Roles', async () => {
    let resolveGuildA!: (value: GuildDetail) => void;
    let resolveGuildB!: (value: GuildDetail) => void;
    let resolveRolesA!: (value: GuildRolesResponse) => void;
    let resolveRolesB!: (value: GuildRolesResponse) => void;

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
        lastSuccessfulCheckAt: '2026-12-04T20:00:00Z',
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
        lastSuccessfulCheckAt: '2026-12-04T20:00:00Z',
      },
    ];

    const makeDetail = (g: GuildSummary): GuildDetail => ({
      guild: g,
      userAuthority: { authorized: true, reason: g.authorityReason, checkedAt: '2026-12-04T20:00:00Z' },
      botAccess: {
        installationStatus: 'installed',
        hasAdministratorGrant: true,
        checkedAt: '2026-12-04T20:00:00Z',
        lastSuccessfulCheckAt: '2026-12-04T20:00:00Z',
        summary: `Summary for ${g.name}`,
        permissions: [],
        channelScopeNote: 'Server-level verified.',
      },
      installSupport: {
        canGenerateInvite: true,
        inviteUrl: `https://discord.com/oauth2/authorize?guild_id=${g.id}&permissions=8`,
        adminInviteUrl: `https://discord.com/oauth2/authorize?guild_id=${g.id}&permissions=8`,
        integrationType: 0,
        scopes: ['bot', 'applications.commands'],
        requestedPermissionsBitfield: '8',
        requestedPermissionLabels: ['Administrator'],
        note: 'Minimal invite.',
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
    const adapter: IntendantAdapter = Object.assign<IntendantAdapter, Partial<IntendantAdapter>>(new FixturePreviewAdapter(), {
      ...makeBaseAdapterStubs(),
      mode: 'live',
      signInUrl: '/api/auth/login',
      getSession: async (): Promise<SessionResponse> => ({
        authenticated: true,
        configured: true,
        user: { id: '1', username: 'chase', globalName: 'Chase', avatarHash: null },
        csrfToken: 'csrf',
      }),
      getInstallUrls: async (id) => makeInstallUrls(id),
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
      getGuildRoles: async (guildId: string) => {
        if (guildId === guilds[0].id) {
          return new Promise((res) => {
            resolveRolesA = res;
          });
        }
        return new Promise((res) => {
          resolveRolesB = res;
        });
      },
      refreshDiagnostics: async () => makeDetail(guilds[1]),
      setDiagnosticsEnabled: async () => makeDetail(guilds[1]),
      signOut: async () => {},
    });

    openGuild();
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

    // Now navigate to Roles & Permissions on Birch -> switch to Alder -> switch back to Birch
    fireEvent.click(screen.getByRole('button', { name: /Roles & Permissions/i }));
    resolveRolesB(makeStubRoles(guilds[1]));
    expect(await screen.findByText(/Checked 1 visible channel in Birch Server/i)).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Server'));
    fireEvent.click(await screen.findByRole('option', { name: /Alder Server/i }));
    resolveGuildA(makeDetail(guilds[0]));
    await waitFor(() => expect(resolveRolesA).toBeTypeOf('function'));

    const previousRolesB = resolveRolesB;
    fireEvent.click(screen.getByLabelText('Server'));
    fireEvent.click(await screen.findByRole('option', { name: /Birch Server/i }));
    resolveGuildB(makeDetail(guilds[1]));
    await waitFor(() => expect(resolveRolesB).not.toBe(previousRolesB));
    resolveRolesB(makeStubRoles(guilds[1]));

    expect(await screen.findByText(/Checked 1 visible channel in Birch Server/i)).toBeInTheDocument();

    // Stale Alder roles resolves last — must NOT overwrite Birch roles
    resolveRolesA(makeStubRoles(guilds[0]));
    await waitFor(() => {
      expect(screen.getByText(/Checked 1 visible channel in Birch Server/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Checked 1 visible channel in Alder Server/i)).not.toBeInTheDocument();
  });

  it('wires sign-in routing, diagnostics toggle feedback, and inline refresh error handling in live mode', async () => {
    const unauthAdapter: IntendantAdapter = Object.assign<IntendantAdapter, Partial<IntendantAdapter>>(new FixturePreviewAdapter(), {
      ...makeBaseAdapterStubs(),
      mode: 'live',
      signInUrl: '/api/auth/login',
      getSession: async () => ({
        authenticated: false,
        configured: true,
        user: null,
        csrfToken: null,
      }),
      getInstallUrls: async (id) => makeInstallUrls(id),
      listGuilds: async () => [],
      getGuildDetail: async () => {
        throw new Error('unused');
      },
      getGuildRoles: async () => {
        throw new Error('unused');
      },
      refreshDiagnostics: async () => {
        throw new Error('unused');
      },
      setDiagnosticsEnabled: async () => {
        throw new Error('unused');
      },
      signOut: async () => {},
    });

    const { unmount } = render(<App adapter={unauthAdapter} />);
    const publicHeader = await screen.findByRole('banner');
    const signInLink = await within(publicHeader).findByRole('link', { name: 'Sign in with Discord' });
    expect(signInLink).toHaveAttribute('href', '/api/auth/login?returnTo=%2Fapply');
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
      lastSuccessfulCheckAt: '2026-12-04T20:00:00Z',
    };
    let diagnosticsEnabled = true;
    const makeLiveDetail = (): GuildDetail => ({
      guild: { ...guild, diagnosticsEnabled },
      userAuthority: { authorized: true, reason: 'owner', checkedAt: '2026-12-04T20:00:00Z' },
      botAccess: {
        installationStatus: 'installed',
        hasAdministratorGrant: true,
        checkedAt: '2026-12-04T20:00:00Z',
        lastSuccessfulCheckAt: '2026-12-04T20:00:00Z',
        summary: 'Minimal permissions verified.',
        permissions: [],
        channelScopeNote: 'Server-level verified.',
      },
      installSupport: {
        canGenerateInvite: true,
        inviteUrl: 'https://discord.com/oauth2/authorize?guild_id=100000000000000001&permissions=8',
        adminInviteUrl: 'https://discord.com/oauth2/authorize?guild_id=100000000000000001&permissions=8',
        integrationType: 0,
        scopes: ['bot', 'applications.commands'],
        requestedPermissionsBitfield: '8',
        requestedPermissionLabels: ['Administrator'],
        note: 'Minimal invite.',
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

    const liveAdapter: IntendantAdapter = Object.assign<IntendantAdapter, Partial<IntendantAdapter>>(new FixturePreviewAdapter(), {
      ...makeBaseAdapterStubs(),
      mode: 'live',
      signInUrl: '/api/auth/login',
      getSession: async () => ({
        authenticated: true,
        configured: true,
        user: { id: '1', username: 'chase', globalName: 'Chase', avatarHash: null },
        csrfToken: 'csrf',
      }),
      getInstallUrls: async (id) => makeInstallUrls(id),
      listGuilds: async () => [guild],
      getGuildDetail: async () => makeLiveDetail(),
      getGuildRoles: async () => makeStubRoles(guild),
      refreshDiagnostics: refreshSpy,
      setDiagnosticsEnabled: toggleSpy,
      signOut: async () => {},
    });

    openGuild();
    render(<App adapter={liveAdapter} />);
    expect(await screen.findByRole('heading', { name: 'Live Guild' })).toBeInTheDocument();

    // Failed check keeps user on Overview and shows inline alert
    fireEvent.click(screen.getByRole('button', { name: /Run a check/i }));
    expect(await screen.findByText(/Discord temporarily rate-limited/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Live Guild' })).toBeInTheDocument();

    // Navigate to Setup and toggle Diagnostics switch
    const sidebar = document.querySelector('[data-sidebar="sidebar"]') as HTMLElement;
    fireEvent.click(within(sidebar).getByRole('button', { name: /^Setup$/i }));
    const switchEl = await screen.findByRole('switch', { name: /Enable Diagnostics/i });
    fireEvent.click(switchEl);

    await waitFor(() => {
      expect(toggleSpy).toHaveBeenCalledWith('100000000000000001', false);
    });
    expect(await screen.findByText(/Saved \(disabled\)/i)).toBeInTheDocument();
  });

  it('supports durable deep links, popstate Back/Forward, NotFoundRouteState, and safe unauthenticated returnTo', async () => {
    // 1. Unauthenticated deep link preserves sanitized returnTo on Continue with Discord
    window.history.replaceState(
      {},
      '',
      '/app/servers/200000000000000002/issues?severity=error&ignored=evil',
    );
    const unauthAdapter: IntendantAdapter = Object.assign<IntendantAdapter, Partial<IntendantAdapter>>(new FixturePreviewAdapter(), {
      ...makeBaseAdapterStubs(),
      mode: 'live',
      signInUrl: '/api/auth/login',
      getSession: async () => ({
        authenticated: false,
        configured: true,
        user: null,
        csrfToken: null,
      }),
      getInstallUrls: async (id) => makeInstallUrls(id),
      listGuilds: async () => [],
      getGuildDetail: async () => {
        throw new Error('unused');
      },
      getGuildRoles: async () => {
        throw new Error('unused');
      },
      refreshDiagnostics: async () => {
        throw new Error('unused');
      },
      setDiagnosticsEnabled: async () => {
        throw new Error('unused');
      },
      signOut: async () => {},
    });
    const { unmount } = render(<App adapter={unauthAdapter} />);
    const signIn = await screen.findByRole('link', { name: /Continue with Discord/i });
    expect(signIn).toHaveAttribute(
      'href',
      '/api/auth/login?returnTo=%2Fapp%2Fservers%2F200000000000000002%2Fissues%3Fseverity%3Derror',
    );
    unmount();

    // 2. Authenticated deep link boots directly into Birch Workshop Issues and supports popstate
    window.history.replaceState(
      {},
      '',
      '/app/servers/200000000000000002/issues?severity=error',
    );
    render(<FixtureAppRoot />);
    expect(await screen.findByRole('heading', { name: 'Diagnostics' })).toBeInTheDocument();
    expect(screen.getAllByText(/Birch Workshop/).length).toBeGreaterThan(0);
    expect(window.location.pathname).toBe('/app/servers/200000000000000002/issues');

    // Navigate to Overview on Birch, then trigger browser Back -> returns to Issues
    const sidebar = document.querySelector('[data-sidebar="sidebar"]') as HTMLElement;
    fireEvent.click(within(sidebar).getByRole('button', { name: /^Overview$/i }));
    expect(await screen.findByRole('heading', { name: 'Birch Workshop' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/app/servers/200000000000000002/overview');

    window.history.replaceState({}, '', '/app/servers/200000000000000002/issues');
    fireEvent(window, new PopStateEvent('popstate'));
    expect(await screen.findByRole('heading', { name: 'Diagnostics' })).toBeInTheDocument();

    // 3. Unknown route shows NotFoundRouteState and recovers cleanly
    window.history.replaceState({}, '', '/app/servers/nonexistent/route');
    fireEvent(window, new PopStateEvent('popstate'));
    expect(await screen.findByText('Page not found')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Return to server overview/i }));
    expect(await screen.findByRole('heading', { name: 'Birch Workshop' })).toBeInTheDocument();
  });

  it('supports Issues acknowledge/reopen, Notifications delivery & inbox, Members channel explainer, and Appearance mobile preview', async () => {
    openGuild();
    render(<FixtureAppRoot />);
    expect(await screen.findByRole('heading', { name: 'Alder Community' })).toBeInTheDocument();

    // Issues acknowledge & reopen
    const sidebar = document.querySelector('[data-sidebar="sidebar"]') as HTMLElement;
    fireEvent.click(within(sidebar).getByRole('button', { name: /^Diagnostics$/i }));
    expect(await screen.findByRole('heading', { name: 'Diagnostics' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Acknowledge$/i }));
    expect(await screen.findByRole('button', { name: /^Reopen$/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Reopen$/i }));
    expect(await screen.findByRole('button', { name: /^Acknowledge$/i })).toBeInTheDocument();

    // Notifications: Inbox -> Delivery & Channel -> Send test notification
    fireEvent.click(within(sidebar).getByRole('button', { name: /^Notifications$/i }));
    expect(await screen.findByRole('heading', { name: 'Notifications' })).toBeInTheDocument();
    const deliveryTab = screen.getByRole('tab', { name: /Delivery & Channel/i });
    fireEvent.mouseDown(deliveryTab, { button: 0 });
    fireEvent.click(deliveryTab);
    expect(await screen.findByText(/Digest preview & manual sends/i)).toBeInTheDocument();
    const sendTestBtn = screen.getByRole('button', { name: /Send test notification/i });
    fireEvent.click(sendTestBtn);
    await waitFor(() => {
      expect(screen.getAllByText(/Test notification/i).length).toBeGreaterThan(0);
    });

    // Members: open member Sheet & run Channel Access Explainer
    fireEvent.click(within(sidebar).getByRole('button', { name: /^Members$/i }));
    expect(await screen.findByRole('heading', { name: 'Members' })).toBeInTheDocument();
    const memberRow = await screen.findByRole('row', { name: /Ops Lead/ });
    fireEvent.click(memberRow);
    const sheet = await screen.findByRole('dialog');
    const checkAccessBtn = within(sheet).getByRole('button', { name: /Check channel access/i });
    fireEvent.click(checkAccessBtn);
    expect(await within(sheet).findByText(/Precedence factors/i)).toBeInTheDocument();
    fireEvent.keyDown(sheet, { key: 'Escape' });

    // Appearance: toggle Mobile preview & save workspace styling
    fireEvent.click(within(sidebar).getByRole('button', { name: /^Appearance$/i }));
    expect(await screen.findByRole('heading', { name: 'Appearance' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Mobile$/i }));
    expect(window.location.search).toContain('preview=mobile');
    fireEvent.click(screen.getByRole('button', { name: /Save workspace appearance/i }));
    expect(await screen.findByText(/version v2/i)).toBeInTheDocument();
  });

  it('supports Embed Studio library, field reordering, Components V2 preview, portable JSON export, Appearance 3 sections, and Social Alerts rules', async () => {
    openGuild();
    render(<FixtureAppRoot />);
    expect(await screen.findByRole('heading', { name: 'Alder Community' })).toBeInTheDocument();

    // 1. Navigate to Embed Studio
    const sidebar = document.querySelector('[data-sidebar="sidebar"]') as HTMLElement;
    fireEvent.click(within(sidebar).getByRole('button', { name: /^Embed Studio$/i }));
    expect(await screen.findByRole('heading', { name: 'Embed Studio' })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: /^Templates$/ }));
    expect(await screen.findByText('Server Announcement')).toBeInTheDocument();
    expect(screen.getByText('Weekly Ops Briefing (Components V2)')).toBeInTheDocument();

    // Verify field reorder button works and keeps zero .uppercase classes
    const moveDownBtn = screen.getByRole('button', { name: /Move field Topic down/i });
    fireEvent.click(moveDownBtn);
    expect(document.querySelectorAll('.uppercase').length).toBe(0);

    // Switching a mixed Classic draft to V2 must allow a clean revision.
    fireEvent.keyDown(screen.getByLabelText('Discord message mode'), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: /^Components V2$/ }));
    const publishRevision = screen.getByRole('button', { name: /Publish revision v2/i });
    expect(publishRevision).toBeEnabled();
    fireEvent.click(publishRevision);
    expect(await screen.findByText('Latest published revision: v2')).toBeInTheDocument();

    // Switch to Components V2 starter template and verify preview updates
    fireEvent.click(screen.getByRole('button', { name: /Weekly Ops Briefing \(Components V2\)/i }));
    expect(await screen.findByText(/Operations Weekly Briefing/i)).toBeInTheDocument();

    // Export JSON strips server-specific guild ID and secrets
    fireEvent.click(screen.getByRole('button', { name: /Export JSON/i }));
    const exportDialog = await screen.findByRole('dialog');
    expect(within(exportDialog).getByText('Portable template JSON export')).toBeInTheDocument();
    const exportTextArea = within(exportDialog).getByRole('textbox') as HTMLTextAreaElement;
    expect(exportTextArea.value).not.toContain('100000000000000001');
    fireEvent.keyDown(exportDialog, { key: 'Escape' });

    // 2. Navigate to Appearance & verify 3 distinct sections + add webhook sender profile
    fireEvent.click(within(sidebar).getByRole('button', { name: /^Appearance$/i }));
    expect(await screen.findByRole('heading', { name: 'Appearance' })).toBeInTheDocument();
    expect(screen.getByText('Discord server & bot profile')).toBeInTheDocument();
    expect(screen.getByText('Webhook & sender identities')).toBeInTheDocument();
    expect(screen.getByText('Intendant workspace styling')).toBeInTheDocument();

    const senderNameInput = screen.getByPlaceholderText('Sender display name');
    fireEvent.change(senderNameInput, { target: { value: 'Dispatch Relay' } });
    fireEvent.click(screen.getByRole('button', { name: /^Add$/i }));
    expect(await screen.findByText('Dispatch Relay')).toBeInTheDocument();

    // 3. Navigate to Social Alerts & verify provider readiness, pause/resume, test send, and new rule creation
    fireEvent.click(within(sidebar).getByRole('button', { name: /^Social Alerts$/i }));
    expect(await screen.findByRole('heading', { name: 'Social Alerts' })).toBeInTheDocument();
    expect(screen.getByText('Provider readiness')).toBeInTheDocument();
    expect(screen.getAllByText('AlderStreamer Twitch Live Alerts').length).toBeGreaterThan(0);

    const ruleActions = screen.getByRole('button', { name: 'More actions for AlderStreamer Twitch Live Alerts' });
    fireEvent.keyDown(ruleActions, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Pause alert' }));
    expect(await within(screen.getByRole('article', { name: 'AlderStreamer Twitch Live Alerts' })).findByText('Paused')).toBeInTheDocument();

    fireEvent.keyDown(ruleActions, { key: 'Enter' });
    expect(await screen.findByRole('menuitem', { name: 'Resume alert' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Send test' }));
    await waitFor(() => {
      expect(screen.getAllByText(/Test event/i).length).toBeGreaterThan(0);
    });

    // Open Create alert dialog and add a new alert
    fireEvent.click(screen.getByRole('button', { name: /Create alert/i }));
    const ruleDialog = await screen.findByRole('dialog');
    const source = within(ruleDialog).getByLabelText('Profile or feed URL');
    fireEvent.change(source, { target: { value: 'https://www.tiktok.com/@example' } });
    expect(within(ruleDialog).getByText(/TikTok does not support automatic alerts here/)).toBeVisible();
    expect(within(ruleDialog).getByRole('button', { name: 'Save alert' })).toBeDisabled();
    fireEvent.change(source, { target: { value: 'https://youtu.be/abcdefghijk' } });
    expect(within(ruleDialog).getByText(/not an individual video or clip/)).toBeVisible();
    expect(within(ruleDialog).getByRole('button', { name: 'Save alert' })).toBeDisabled();
    fireEvent.change(source, { target: { value: 'twitch.tv/alder_qa_stream' } });
    expect(within(ruleDialog).getByLabelText('Provider')).toHaveTextContent('Twitch');
    expect(within(ruleDialog).getByLabelText('Provider')).toBeDisabled();
    fireEvent.click(within(ruleDialog).getByRole('button', { name: 'Save alert' }));
    expect(within(ruleDialog).getByText('Select a Discord destination channel.')).toBeVisible();
    fireEvent.keyDown(within(ruleDialog).getByLabelText('Discord destination channel'), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: '#announcements' }));
    fireEvent.change(within(ruleDialog).getByLabelText(/Alert label/i), {
      target: { value: 'QA Stream Relay' },
    });
    fireEvent.click(within(ruleDialog).getByRole('button', { name: /Save alert/i }));
    expect(await screen.findByText('QA Stream Relay')).toBeInTheDocument();

    const card = screen.getByRole('article', { name: 'QA Stream Relay' });
    fireEvent.click(within(card).getByRole('button', { name: 'Edit message' }));
    const messageDialog = await screen.findByRole('dialog', { name: 'Edit alert message' });
    fireEvent.change(within(messageDialog).getByLabelText('Heading (optional)'), { target: { value: 'Custom alert heading' } });
    fireEvent.click(within(messageDialog).getByRole('button', { name: 'Save message' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(within(card).getByRole('button', { name: 'Edit message' }));
    expect(await screen.findByDisplayValue('Custom alert heading')).toBeInTheDocument();
    fireEvent.keyDown(await screen.findByRole('dialog', { name: 'Edit alert message' }), { key: 'Escape' });
    fireEvent.click(within(card).getByRole('button', { name: 'Edit delivery' }));
    const delivery = await screen.findByRole('dialog', { name: 'Edit alert delivery' });
    fireEvent.keyDown(within(delivery).getByLabelText('Discord destination channel'), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: '#event-stage-prep' }));
    const role = within(delivery).getAllByRole('checkbox')[0];
    fireEvent.click(role);
    fireEvent.click(within(delivery).getByRole('button', { name: 'Save delivery' }));
    expect(await within(card).findByText('#event-stage-prep')).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'Edit delivery' }));
    expect(within(await screen.findByRole('dialog', { name: 'Edit alert delivery' })).getAllByRole('checkbox')[0]).toBeChecked();

    // Confirm zero .uppercase classes and zero prohibited copy-link / shortcut hints
    expect(document.querySelectorAll('.uppercase').length).toBe(0);
    expect(screen.queryByRole('button', { name: /Copy link/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Share/i })).toBeNull();
    expect(screen.queryByText(/⌘K/)).toBeNull();
  });

  it('opens Campaign Briefs from the creator sidebar and a direct guild link', async () => {
    openGuild();
    const view = render(<FixtureAppRoot />);
    expect(await screen.findByRole('heading', { name: 'Alder Community' })).toBeInTheDocument();
    const sidebar = document.querySelector('[data-sidebar="sidebar"]') as HTMLElement;
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Campaign Briefs' }));
    expect(await screen.findByRole('heading', { name: 'Campaign Briefs' })).toBeInTheDocument();
    const url = '/app/servers/100000000000000001/campaign-briefs';
    expect(window.location.pathname).toBe(url);
    fireEvent.change(screen.getByLabelText('Campaign title'), { target: { value: 'Summer launch' } });
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Creator Hub' }));
    const leave = await screen.findByRole('alertdialog', { name: 'Leave Campaign Briefs?' });
    fireEvent.click(within(leave).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText('Campaign title')).toHaveValue('Summer launch');
    expect(window.location.pathname).toBe(url);
    fireEvent.click(screen.getByRole('button', { name: 'Save brief' }));
    expect(await screen.findByText('Brief saved in this browser.')).toBeInTheDocument();
    view.unmount();
    window.history.replaceState({}, '', url);
    render(<FixtureAppRoot />);
    expect(await screen.findByRole('heading', { name: 'Campaign Briefs' })).toBeInTheDocument();
    expect(window.location.pathname).toBe(url);
    expect(screen.getByRole('button', { name: /Summer launch/ })).toBeInTheDocument();
  });

  it('opens Review Queue through the sidebar and its direct scoped route', async () => {
    openGuild();
    const view = render(<FixtureAppRoot />);
    expect(await screen.findByRole('heading', { name: 'Alder Community' }, { timeout: 4_000 })).toBeInTheDocument();
    const sidebar = document.querySelector('[data-sidebar="sidebar"]') as HTMLElement;
    fireEvent.click(within(sidebar).getByRole('button', {name: 'Review Queue'}));
    expect(await screen.findByRole('heading', { name: 'Review Queue' }, { timeout: 4_000 })).toBeInTheDocument();
    const url = '/app/servers/100000000000000001/operator-review';
    expect(window.location.pathname).toBe(url);
    fireEvent.click(screen.getByRole('button', { name: 'Runbooks' }));
    expect(screen.getByRole('heading', { name: 'Runbooks' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New runbook' })).toBeVisible();
    view.unmount();
    window.history.replaceState({}, '', url);
    render(<FixtureAppRoot />);
    expect(await screen.findByRole('heading', { name: 'Review Queue' }, { timeout: 4_000 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', {name: 'Open Diagnostics'}));
    expect(window.location.pathname).toBe('/app/servers/100000000000000001/issues');
  });
});
