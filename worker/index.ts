import type { FetchLike } from './lib/discord-api';
import { errorResponse } from './lib/http';
import {
  handleAuthCallback,
  handleAuthLogin,
  handleAuthLogout,
  handleAuthSession,
} from './routes/auth';
import {
  handleGetGuildAppearance,
  handleResetGuildAppearance,
  handleUpdateGuildAppearance,
} from './routes/appearance';
import {
  handleAcknowledgeGuildIssue,
  handleGetAuditEventDetail,
  handleGetDiscordNativeAuditLog,
  handleGetGuildDetail,
  handleGetGuildRoles,
  handleGetInstallUrl,
  handleListGuildIssues,
  handleListGuilds,
  handleRefreshDiagnostics,
  handleReopenGuildIssue,
  handleUpdateGuildSettings,
} from './routes/guilds';
import { handleDiscordInteraction } from './routes/interactions';
import {
  handleGetGuildMembers,
  handleGetMemberChannelAccess,
} from './routes/members';
import {
  handleGetNotifications,
  handleMarkNotificationRead,
  handleSendStaffNotification,
  handleUpdateNotificationPreferences,
} from './routes/notifications';
import type { Env } from './types';

export interface WorkerHandlerDeps {
  fetcher?: FetchLike;
  nowMs?: number;
}

export function createWorkerHandler(deps: WorkerHandlerDeps = {}) {
  const fetcher = deps.fetcher ?? fetch;

  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      const url = new URL(request.url);
      const { pathname } = url;

      if (pathname === '/interactions') {
        if (request.method !== 'POST') {
          return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
        }
        return handleDiscordInteraction(request, env, {
          fetcher,
          nowMs: deps.nowMs,
        });
      }

      if (pathname === '/api/auth/login' && request.method === 'GET') {
        return handleAuthLogin(request, env);
      }

      if (pathname === '/api/auth/callback' && request.method === 'GET') {
        return handleAuthCallback(request, env, fetcher);
      }

      if (pathname === '/api/auth/session' && request.method === 'GET') {
        return handleAuthSession(request, env);
      }

      if (pathname === '/api/auth/logout' && request.method === 'POST') {
        return handleAuthLogout(request, env);
      }

      if (pathname === '/api/install-url' && request.method === 'GET') {
        return handleGetInstallUrl(request, env, fetcher);
      }

      if (pathname === '/api/guilds' && request.method === 'GET') {
        return handleListGuilds(request, env, fetcher);
      }

      const guildMatch = pathname.match(/^\/api\/guilds\/([^/]+)$/);
      if (guildMatch && request.method === 'GET') {
        return handleGetGuildDetail(request, env, guildMatch[1], fetcher);
      }

      const rolesMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/roles$/);
      if (rolesMatch && request.method === 'GET') {
        return handleGetGuildRoles(request, env, rolesMatch[1], fetcher);
      }

      const refreshMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/diagnostics\/refresh$/);
      if (refreshMatch && request.method === 'POST') {
        return handleRefreshDiagnostics(request, env, refreshMatch[1], fetcher);
      }

      const settingsMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/settings$/);
      if (settingsMatch && request.method === 'PATCH') {
        return handleUpdateGuildSettings(request, env, settingsMatch[1], fetcher);
      }

      const issuesListMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/issues$/);
      if (issuesListMatch && request.method === 'GET') {
        return handleListGuildIssues(request, env, issuesListMatch[1], fetcher);
      }

      const issueAckMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/issues\/([^/]+)\/acknowledge$/);
      if (issueAckMatch && request.method === 'POST') {
        return handleAcknowledgeGuildIssue(request, env, issueAckMatch[1], decodeURIComponent(issueAckMatch[2]), fetcher);
      }

      const issueReopenMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/issues\/([^/]+)\/reopen$/);
      if (issueReopenMatch && request.method === 'POST') {
        return handleReopenGuildIssue(request, env, issueReopenMatch[1], decodeURIComponent(issueReopenMatch[2]), fetcher);
      }

      const discordAuditMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/discord-audit-log$/);
      if (discordAuditMatch && request.method === 'GET') {
        return handleGetDiscordNativeAuditLog(request, env, discordAuditMatch[1], fetcher);
      }

      const auditDetailMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/audit\/([^/]+)$/);
      if (auditDetailMatch && request.method === 'GET') {
        return handleGetAuditEventDetail(request, env, auditDetailMatch[1], decodeURIComponent(auditDetailMatch[2]), fetcher);
      }

      const notifGetMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/notifications$/);
      if (notifGetMatch && request.method === 'GET') {
        return handleGetNotifications(request, env, notifGetMatch[1], fetcher);
      }

      const notifPrefsMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/notifications\/preferences$/);
      if (notifPrefsMatch && request.method === 'PATCH') {
        return handleUpdateNotificationPreferences(request, env, notifPrefsMatch[1], fetcher);
      }

      const notifReadMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/notifications\/([^/]+)\/read$/);
      if (notifReadMatch && request.method === 'POST') {
        return handleMarkNotificationRead(request, env, notifReadMatch[1], decodeURIComponent(notifReadMatch[2]), fetcher);
      }

      const notifTestMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/notifications\/test$/);
      if (notifTestMatch && request.method === 'POST') {
        return handleSendStaffNotification(request, env, notifTestMatch[1], 'test', fetcher);
      }

      const notifDeliverMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/notifications\/deliver$/);
      if (notifDeliverMatch && request.method === 'POST') {
        return handleSendStaffNotification(request, env, notifDeliverMatch[1], 'digest', fetcher);
      }

      const membersMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/members$/);
      if (membersMatch && request.method === 'GET') {
        return handleGetGuildMembers(request, env, membersMatch[1], fetcher);
      }

      const memberAccessMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/members\/([^/]+)\/access$/);
      if (memberAccessMatch && request.method === 'GET') {
        return handleGetMemberChannelAccess(request, env, memberAccessMatch[1], decodeURIComponent(memberAccessMatch[2]), fetcher);
      }

      const appearanceMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/appearance$/);
      if (appearanceMatch && request.method === 'GET') {
        return handleGetGuildAppearance(request, env, appearanceMatch[1], fetcher);
      }
      if (appearanceMatch && request.method === 'PATCH') {
        return handleUpdateGuildAppearance(request, env, appearanceMatch[1], fetcher);
      }

      const appearanceResetMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/appearance\/reset$/);
      if (appearanceResetMatch && request.method === 'POST') {
        return handleResetGuildAppearance(request, env, appearanceResetMatch[1], fetcher);
      }

      // Never allow /api/* routes to fall through to the SPA asset handler
      if (pathname.startsWith('/api/')) {
        return errorResponse(404, 'API endpoint not found.', 'NOT_FOUND');
      }

      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }

      return errorResponse(404, 'Not found.', 'NOT_FOUND');
    },
  };
}

export default createWorkerHandler();
