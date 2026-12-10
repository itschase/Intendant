import type { GuildDetail, NavTab } from './types';

export function isRecoveryTab(tab: NavTab): boolean {
  return tab === 'overview' || tab === 'issues' || tab === 'setup';
}

export function hasServerAdministrator(access: Pick<GuildDetail['botAccess'], 'installationStatus' | 'hasAdministratorGrant'>): boolean {
  return access.installationStatus === 'installed' && access.hasAdministratorGrant === true;
}

export const administratorRequiredCopy =
  'Intendant needs Administrator to work in this server. In Discord, open Server Settings > Roles, select Intendant’s role, and turn on Administrator. Then recheck permissions in Setup.';
