import { administratorRequiredCopy, hasServerAdministrator } from '../../shared/server-permission-lock';
import { inspectBotInstallation, type FetchLike } from './discord-api';
import { errorResponse } from './http';
import type { Env } from '../types';

export type ServerPermissionState = 'ready' | 'missing' | 'not_installed' | 'unverified';

/** Memoize only within one operation or scheduled batch, never across requests. */
export function createServerPermissionCheck(env: Env, fetcher: FetchLike, timeoutMs = 1800, forceCheck = false) {
  const observed = new Map<string, Promise<ServerPermissionState>>();
  return function check(guildId: string): Promise<ServerPermissionState> {
    if (!forceCheck && env.REQUIRE_BOT_ADMINISTRATOR !== 'true') return Promise.resolve('ready');
    let pending = observed.get(guildId);
    if (!pending) {
      pending = inspectBotInstallation(env, guildId, fetcher, timeoutMs).then(access =>
        hasServerAdministrator(access) ? 'ready'
          : access.installationStatus === 'not_installed' ? 'not_installed'
          : access.hasAdministratorGrant === false ? 'missing' : 'unverified');
      observed.set(guildId, pending);
    }
    return pending;
  };
}

export function serverPermissionMessage(state: Exclude<ServerPermissionState, 'ready'>): string {
  if (state === 'missing') return administratorRequiredCopy;
  if (state === 'not_installed') return 'Intendant is not installed or has lost access. Reconnect it with Administrator from Setup.';
  return 'Intendant could not verify its permissions with Discord. Features are paused for this server. Recheck permissions in Setup.';
}

export function serverPermissionResponse(state: ServerPermissionState): Response | null {
  return state === 'ready' ? null : errorResponse(
    state === 'unverified' ? 503 : 403,
    serverPermissionMessage(state),
    state === 'unverified' ? 'BOT_PERMISSIONS_UNVERIFIED' : 'BOT_ADMINISTRATOR_REQUIRED',
  );
}

/** Recovery is a method-specific allowlist. Any new guild route starts restricted. */
export function isServerRecoveryRequest(method: string, path: string): boolean {
  if (method === 'GET') return path === '' || path === '/issues';
  if (method === 'POST') return path === '/diagnostics/refresh'
    || /^\/issues\/[^/]+\/(acknowledge|reopen)$/.test(path);
  return false;
}
