import type { FetchLike } from './lib/discord-api';
import { errorResponse } from './lib/http';
import {
  handleAuthCallback,
  handleAuthLogin,
  handleAuthLogout,
  handleAuthSession,
} from './routes/auth';
import {
  handleGetGuildDetail,
  handleGetGuildRoles,
  handleGetInstallUrl,
  handleListGuilds,
  handleRefreshDiagnostics,
  handleUpdateGuildSettings,
} from './routes/guilds';
import { handleDiscordInteraction } from './routes/interactions';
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
