import { isReservedSiteSlug, normalizePublicSlug } from '../../shared/site-pages';
import type {
  AuditOutcome,
  IssueLifecycleStatus,
  IssueSeverity,
  NavTab,
  SocialProviderId,
} from '../../shared/types';

export const VALID_NAV_TABS: readonly NavTab[] = [
  'overview',
  'setup',
  'roles',
  'issues',
  'activity',
  'notifications',
  'members',
  'moderation',
  'appearance',
  'embeds',
  'announcements',
  'stats',
  'statistics-channels',
  'social',
  'creator-hub',
  'networks',
  'role-panels',
  'brand-kits',
  'content-bundles',
  'blueprints',
  'member-perks',
  'multi-server-publish',
  'creator-teams',
  'creator-sources',
  'campaign-briefs',
  'operator-review',
  'fan-subscriptions',
  'channel-directory',
  'launch-desk',
  'publishing-calendar',
  'server-operations',
] as const;

export type IssueStatusFilter = 'all' | IssueLifecycleStatus;
export type IssueSeverityFilter = 'all' | IssueSeverity;
export type ActivitySourceFilter = 'intendant' | 'discord';
export type ActivityOutcomeFilter = 'all' | AuditOutcome;
export type RoleFilter = 'all' | 'manageable' | 'above_bot' | 'managed' | 'elevated';
export type NotificationsSubTab = 'inbox' | 'delivery' | 'preferences';
export type MemberTypeFilter = 'all' | 'human' | 'bot';
export type ModerationActionFilter = 'all' | 'warn' | 'timeout' | 'untimeout' | 'kick' | 'ban' | 'unban';

export const creatorSourceViews = ['ready-alert', 'ready-hub', 'configured', 'attention', 'review'] as const;
export type CreatorSourceView = typeof creatorSourceViews[number];

export const channelChecks = ['canSend', 'canEmbed', 'canAttach', 'canManageWebhooks'] as const;
export type ChannelCheck = typeof channelChecks[number];

export interface RouteQueryState {
  channelCheck?: ChannelCheck;
  calendar?: 'conflicts';
  sourceView?: CreatorSourceView;
  ops?: 'display' | 'order' | 'fleet';
  q?: string;
  status?: IssueStatusFilter;
  severity?: IssueSeverityFilter;
  source?: ActivitySourceFilter;
  outcome?: ActivityOutcomeFilter;
  filter?: RoleFilter;
  tab?: NotificationsSubTab;
  unread?: boolean;
  type?: MemberTypeFilter;
  role?: string;
  action?: ModerationActionFilter;
  target?: string;
  page?: number;
  preview?: 'desktop' | 'mobile';
  studio?: 'compose' | 'templates' | 'scheduled' | 'sent' | 'managed';
  schedule?: string;
  archived?: boolean;
  provider?: SocialProviderId;
  panelTab?: 'color-roles';
}

export type AdminSection = 'servers' | 'access' | 'pages';
export type AdminAccessTab = 'applications' | 'users' | 'notifications' | 'cutover';

export interface ParsedDashboardRoute {
  kind: 'public' | 'root' | 'server' | 'admin' | 'not_found';
  publicSlug: string | null;
  adminSection: AdminSection | null;
  adminAccessTab: AdminAccessTab | null;
  adminPageId: string | null;
  guildId: string | null;
  tab: NavTab;
  issueId: string | null;
  auditId: string | null;
  memberId: string | null;
  templateId: string | null;
  ruleId: string | null;
  query: RouteQueryState;
}

const VALID_ISSUE_STATUSES = new Set<string>(['all', 'open', 'acknowledged', 'resolved', 'reopened']);
const VALID_ISSUE_SEVERITIES = new Set<string>(['all', 'error', 'warning', 'unknown']);
const VALID_ACTIVITY_SOURCES = new Set<string>(['intendant', 'discord']);
const VALID_ACTIVITY_OUTCOMES = new Set<string>([
  'all',
  'ok',
  'missing_permissions',
  'disabled',
  'denied',
  'not_installed',
  'unavailable',
  'unknown',
]);
const VALID_ROLE_FILTERS = new Set<string>(['all', 'manageable', 'above_bot', 'managed', 'elevated']);
const VALID_NOTIF_TABS = new Set<string>(['inbox', 'delivery', 'preferences']);
const VALID_MEMBER_TYPES = new Set<string>(['all', 'human', 'bot']);
const VALID_MODERATION_ACTIONS = new Set<string>(['all', 'warn', 'timeout', 'untimeout', 'kick', 'ban', 'unban']);
const VALID_SOCIAL_PROVIDERS = new Set<string>(['twitch', 'youtube', 'rss', 'kick', 'github', 'bluesky']);

function isSnowflake(val: string | undefined | null): val is string {
  return typeof val === 'string' && /^\d{17,20}$/.test(val);
}

function isSafeRecordId(val: string | undefined | null): val is string {
  return typeof val === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(val);
}

function sanitizeSearchQuery(raw: string | null): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().slice(0, 64);
  return cleaned.length > 0 ? cleaned : undefined;
}

function parsePositivePage(raw: string | null): number | undefined {
  if (!raw || !/^\d+$/.test(raw)) return undefined;
  const num = Number.parseInt(raw, 10);
  if (!Number.isFinite(num) || num < 1 || num > 999) return undefined;
  return num > 1 ? num : undefined;
}

function parseValidatedQuery(tab: NavTab, search: string): RouteQueryState {
  const params = new URLSearchParams(search);
  const query: RouteQueryState = {};

  if (tab === 'issues') {
    const q = sanitizeSearchQuery(params.get('q'));
    const status = params.get('status');
    const severity = params.get('severity');
    if (q) query.q = q;
    if (status && VALID_ISSUE_STATUSES.has(status) && status !== 'all') {
      query.status = status as IssueStatusFilter;
    }
    if (severity && VALID_ISSUE_SEVERITIES.has(severity) && severity !== 'all') {
      query.severity = severity as IssueSeverityFilter;
    }
  } else if (tab === 'activity') {
    const q = sanitizeSearchQuery(params.get('q'));
    const source = params.get('source');
    const outcome = params.get('outcome');
    const page = parsePositivePage(params.get('page'));
    if (q) query.q = q;
    if (source && VALID_ACTIVITY_SOURCES.has(source) && source !== 'intendant') {
      query.source = source as ActivitySourceFilter;
    }
    if (outcome && VALID_ACTIVITY_OUTCOMES.has(outcome) && outcome !== 'all') {
      query.outcome = outcome as ActivityOutcomeFilter;
    }
    if (page) query.page = page;
  } else if (tab === 'roles') {
    const q = sanitizeSearchQuery(params.get('q'));
    const filter = params.get('filter');
    if (q) query.q = q;
    if (filter && VALID_ROLE_FILTERS.has(filter) && filter !== 'all') {
      query.filter = filter as RoleFilter;
    }
  } else if (tab === 'notifications') {
    const subTab = params.get('tab');
    const unread = params.get('unread');
    if (subTab && VALID_NOTIF_TABS.has(subTab) && subTab !== 'inbox') {
      query.tab = subTab as NotificationsSubTab;
    }
    if (unread === '1' || unread === 'true') {
      query.unread = true;
    }
  } else if (tab === 'members') {
    const q = sanitizeSearchQuery(params.get('q'));
    const type = params.get('type');
    const role = params.get('role');
    const page = parsePositivePage(params.get('page'));
    if (q) query.q = q;
    if (type && VALID_MEMBER_TYPES.has(type) && type !== 'all') {
      query.type = type as MemberTypeFilter;
    }
    if (isSnowflake(role)) {
      query.role = role;
    }
    if (page) query.page = page;
  } else if (tab === 'moderation') {
    const q = sanitizeSearchQuery(params.get('q'));
    const action = params.get('action');
    const target = params.get('target');
    if (q) query.q = q;
    if (action && VALID_MODERATION_ACTIONS.has(action) && action !== 'all') {
      query.action = action as ModerationActionFilter;
    }
    if (isSnowflake(target)) {
      query.target = target;
    }
  } else if (tab === 'appearance') {
    const preview = params.get('preview');
    if (preview === 'mobile') {
      query.preview = 'mobile';
    }
  } else if (tab === 'embeds') {
    const q = sanitizeSearchQuery(params.get('q'));
    const archived = params.get('archived');
    const studio = params.get('studio');
    const schedule = params.get('schedule');
    if (studio === 'scheduled' && isSafeRecordId(schedule)) query.schedule = schedule;
    if (studio === 'compose' || studio === 'templates' || studio === 'scheduled' || studio === 'sent' || studio === 'managed') query.studio = studio;
    const preview = params.get('preview');
    if (q) query.q = q;
    if (archived === '1' || archived === 'true') query.archived = true;
    if (preview === 'mobile') query.preview = 'mobile';
  } else if (tab === 'channel-directory') {
    const permission = params.get('check');
    if (channelChecks.some(check => check === permission)) query.channelCheck = permission as ChannelCheck;
  } else if (tab === 'publishing-calendar') {
    if (params.get('calendar') === 'conflicts') query.calendar = 'conflicts';
  } else if (tab === 'creator-sources') {
    const source = params.get('view');
    if (creatorSourceViews.some(view => view === source)) query.sourceView = source as CreatorSourceView;
  } else if (tab === 'server-operations') {
    const ops = params.get('ops');
    if (ops === 'display' || ops === 'order' || ops === 'fleet') query.ops = ops;
  } else if (tab === 'social') {
    const provider = params.get('provider');
    if (provider && VALID_SOCIAL_PROVIDERS.has(provider)) {
      query.provider = provider as SocialProviderId;
    }
  } else if (tab === 'role-panels') {
    const panelTab = params.get('panelTab') ?? params.get('view');
    if (panelTab === 'color-roles') {
      query.panelTab = 'color-roles';
    }
  }

  return query;
}

function emptyParsedRoute(kind: ParsedDashboardRoute['kind']): ParsedDashboardRoute {
  return {
    kind,
    publicSlug: null,
    adminSection: null,
    adminAccessTab: null,
    adminPageId: null,
    guildId: null,
    tab: 'overview',
    issueId: null,
    auditId: null,
    memberId: null,
    templateId: null,
    ruleId: null,
    query: {},
  };
}

export function parseDashboardUrl(pathname: string, search = ''): ParsedDashboardRoute {
  const normalized = pathname.replace(/\/+$/, '') || '/';

  if (normalized === '/' || normalized === '/features' || normalized === '/apply') {
    return {
      ...emptyParsedRoute('public'),
      publicSlug: normalized,
    };
  }

  if (normalized === '/app') {
    return emptyParsedRoute('root');
  }

  const segments = normalized.split('/').filter(Boolean);

  if (segments[0] === 'admin') {
    if (segments.length === 1 || (segments.length === 2 && segments[1] === 'servers')) {
      return {
        ...emptyParsedRoute('admin'),
        adminSection: 'servers',
      };
    }
    if (segments[1] === 'access') {
      if (segments.length === 2 || (segments.length === 3 && segments[2] === 'applications')) {
        return {
          ...emptyParsedRoute('admin'),
          adminSection: 'access',
          adminAccessTab: 'applications',
        };
      }
      if (segments.length === 3 && (segments[2] === 'users' || segments[2] === 'notifications' || segments[2] === 'cutover')) {
        return {
          ...emptyParsedRoute('admin'),
          adminSection: 'access',
          adminAccessTab: segments[2],
        };
      }
      return emptyParsedRoute('not_found');
    }
    if (segments[1] === 'pages') {
      if (segments.length === 2) {
        return {
          ...emptyParsedRoute('admin'),
          adminSection: 'pages',
          adminPageId: null,
        };
      }
      if (segments.length === 3 && isSafeRecordId(segments[2])) {
        return {
          ...emptyParsedRoute('admin'),
          adminSection: 'pages',
          adminPageId: segments[2],
        };
      }
      return emptyParsedRoute('not_found');
    }
    return emptyParsedRoute('not_found');
  }

  if (segments[0] === 'app' && segments[1] === 'servers' && segments.length >= 3) {
    const guildId = segments[2];
    if (!isSnowflake(guildId)) {
      return emptyParsedRoute('not_found');
    }

    if (segments.length === 3) {
      return {
        ...emptyParsedRoute('server'),
        guildId,
      };
    }

    const rawTab = segments[3] as NavTab;
    if (!VALID_NAV_TABS.includes(rawTab)) {
      return {
        ...emptyParsedRoute('not_found'),
        guildId,
      };
    }

    if (segments.length === 4) {
      return {
        ...emptyParsedRoute('server'),
        guildId,
        tab: rawTab,
        query: parseValidatedQuery(rawTab, search),
      };
    }

    if (segments.length === 5) {
      let rawDetailId: string;
      try {
        rawDetailId = decodeURIComponent(segments[4]);
      } catch {
        return {
          ...emptyParsedRoute('not_found'),
          guildId,
          tab: rawTab,
        };
      }

      if (rawTab === 'issues' && isSafeRecordId(rawDetailId)) {
        return {
          ...emptyParsedRoute('server'),
          guildId,
          tab: 'issues',
          issueId: rawDetailId,
          query: parseValidatedQuery('issues', search),
        };
      }

      if (rawTab === 'activity' && isSafeRecordId(rawDetailId)) {
        return {
          ...emptyParsedRoute('server'),
          guildId,
          tab: 'activity',
          auditId: rawDetailId,
          query: parseValidatedQuery('activity', search),
        };
      }

      if (rawTab === 'members' && isSnowflake(rawDetailId)) {
        return {
          ...emptyParsedRoute('server'),
          guildId,
          tab: 'members',
          memberId: rawDetailId,
          query: parseValidatedQuery('members', search),
        };
      }

      if (rawTab === 'embeds' && isSafeRecordId(rawDetailId)) {
        return {
          ...emptyParsedRoute('server'),
          guildId,
          tab: 'embeds',
          templateId: rawDetailId,
          query: parseValidatedQuery('embeds', search),
        };
      }

      if (rawTab === 'social' && isSafeRecordId(rawDetailId)) {
        return {
          ...emptyParsedRoute('server'),
          guildId,
          tab: 'social',
          ruleId: rawDetailId,
          query: parseValidatedQuery('social', search),
        };
      }

      if (rawTab === 'role-panels' && rawDetailId === 'color-roles') {
        return {
          ...emptyParsedRoute('server'),
          guildId,
          tab: 'role-panels',
          query: { ...parseValidatedQuery('role-panels', search), panelTab: 'color-roles' },
        };
      }
    }
    return emptyParsedRoute('not_found');
  }

  // Non-reserved normalized public slugs resolve to public site pages (or custom 404 in PublicSiteShell)
  const publicCandidate = normalizePublicSlug(normalized);
  if (publicCandidate && !isReservedSiteSlug(publicCandidate) && publicCandidate !== '/404') {
    return {
      ...emptyParsedRoute('public'),
      publicSlug: publicCandidate,
    };
  }

  return emptyParsedRoute('not_found');
}

export function buildAdminPath(input: {
  section: AdminSection;
  accessTab?: AdminAccessTab | null;
  pageId?: string | null;
}): string {
  if (input.section === 'servers') return '/admin/servers';
  if (input.section === 'pages') {
    return input.pageId && isSafeRecordId(input.pageId)
      ? `/admin/pages/${encodeURIComponent(input.pageId)}`
      : '/admin/pages';
  }
  const tab = input.accessTab ?? 'applications';
  return tab === 'applications' ? '/admin/access/applications' : `/admin/access/${tab}`;
}

export function buildDashboardPath(input: {
  guildId: string;
  tab: NavTab;
  issueId?: string | null;
  auditId?: string | null;
  memberId?: string | null;
  templateId?: string | null;
  ruleId?: string | null;
  query?: RouteQueryState;
}): string {
  let base = `/app/servers/${encodeURIComponent(input.guildId)}/${input.tab}`;

  if (input.tab === 'issues' && input.issueId && isSafeRecordId(input.issueId)) {
    base += `/${encodeURIComponent(input.issueId)}`;
  } else if (input.tab === 'activity' && input.auditId && isSafeRecordId(input.auditId)) {
    base += `/${encodeURIComponent(input.auditId)}`;
  } else if (input.tab === 'members' && input.memberId && isSnowflake(input.memberId)) {
    base += `/${encodeURIComponent(input.memberId)}`;
  } else if (input.tab === 'embeds' && input.templateId && isSafeRecordId(input.templateId)) {
    base += `/${encodeURIComponent(input.templateId)}`;
  } else if (input.tab === 'social' && input.ruleId && isSafeRecordId(input.ruleId)) {
    base += `/${encodeURIComponent(input.ruleId)}`;
  }

  const params = new URLSearchParams();
  const q = input.query;
  if (q) {
    if (q.q && q.q.trim()) params.set('q', q.q.trim().slice(0, 64));
    if (input.tab === 'issues') {
      if (q.status && q.status !== 'all') params.set('status', q.status);
      if (q.severity && q.severity !== 'all') params.set('severity', q.severity);
    } else if (input.tab === 'activity') {
      if (q.source && q.source !== 'intendant') params.set('source', q.source);
      if (q.outcome && q.outcome !== 'all') params.set('outcome', q.outcome);
      if (q.page && q.page > 1) params.set('page', String(q.page));
    } else if (input.tab === 'roles') {
      if (q.filter && q.filter !== 'all') params.set('filter', q.filter);
    } else if (input.tab === 'notifications') {
      if (q.tab && q.tab !== 'inbox') params.set('tab', q.tab);
      if (q.unread) params.set('unread', '1');
    } else if (input.tab === 'members') {
      if (q.type && q.type !== 'all') params.set('type', q.type);
      if (q.role && isSnowflake(q.role)) params.set('role', q.role);
      if (q.page && q.page > 1) params.set('page', String(q.page));
    } else if (input.tab === 'moderation') {
      if (q.action && q.action !== 'all') params.set('action', q.action);
      if (q.target && isSnowflake(q.target)) params.set('target', q.target);
    } else if (input.tab === 'appearance') {
      if (q.preview === 'mobile') params.set('preview', 'mobile');
    } else if (input.tab === 'embeds') {
      if (q.archived) params.set('archived', '1');
      if (q.studio) params.set('studio', q.studio);
      if (q.studio === 'scheduled' && isSafeRecordId(q.schedule)) params.set('schedule', q.schedule);
      if (q.preview === 'mobile') params.set('preview', 'mobile');
    } else if (input.tab === 'channel-directory') {
      if (q.channelCheck && channelChecks.includes(q.channelCheck)) params.set('check', q.channelCheck);
    } else if (input.tab === 'publishing-calendar') {
      if (q.calendar === 'conflicts') params.set('calendar', 'conflicts');
    } else if (input.tab === 'creator-sources') {
      if (q.sourceView && creatorSourceViews.includes(q.sourceView)) params.set('view', q.sourceView);
    } else if (input.tab === 'server-operations') {
      if (q.ops === 'display' || q.ops === 'order' || q.ops === 'fleet') params.set('ops', q.ops);
    } else if (input.tab === 'social') {
      if (q.provider && VALID_SOCIAL_PROVIDERS.has(q.provider)) params.set('provider', q.provider);
    } else if (input.tab === 'role-panels') {
      if (q.panelTab === 'color-roles') params.set('panelTab', 'color-roles');
    }
  }

  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

/**
 * Strictly validates an application return path for post-OAuth redirection.
 * Rejects external URLs, protocol-relative URLs, backslashes, and unrecognized paths.
 */
export function sanitizeAppReturnPath(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '/';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return '/';
  if (trimmed.startsWith('//') || trimmed.includes('\\')) return '/';
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return '/';
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed, 'https://intendant.local');
  } catch {
    return '/';
  }
  if (parsedUrl.origin !== 'https://intendant.local') {
    return '/';
  }

  if (/^\/(?:perks|creator-team)\/\d{17,20}\/[a-f0-9]{32}$/.test(parsedUrl.pathname)) {
    return parsedUrl.pathname;
  }
  const route = parseDashboardUrl(parsedUrl.pathname, parsedUrl.search);
  if (route.kind === 'root') {
    return '/app';
  }
  if (route.kind === 'admin' && route.adminSection) {
    return buildAdminPath({
      section: route.adminSection,
      accessTab: route.adminAccessTab,
      pageId: route.adminPageId,
    });
  }
  if (route.kind === 'public' && (route.publicSlug === '/' || route.publicSlug === '/features' || route.publicSlug === '/apply')) {
    return route.publicSlug;
  }
  if (route.kind === 'server' && route.guildId) {
    return buildDashboardPath({
      guildId: route.guildId,
      tab: route.tab,
      issueId: route.issueId,
      auditId: route.auditId,
      memberId: route.memberId,
      templateId: route.templateId,
      ruleId: route.ruleId,
      query: route.query,
    });
  }
  return '/';
}
