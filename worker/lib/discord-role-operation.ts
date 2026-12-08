import { isValidSnowflake } from './http';
import { FULL_DISCORD_PERMISSIONS as bits, isRoleStrictlyLowerThan } from './roles';
import type { DiscordRole } from '../types';

const maxRoles = 300;
type Json = Record<string, unknown>;
const record = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const snowflake = (value: unknown): value is string => typeof value === 'string' && isValidSnowflake(value);
const numericPosition = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export async function readRoleOperationJson(request: Pick<Request, 'headers' | 'body'>, maxBytes: number): Promise<unknown> {
  if (Number(request.headers.get('content-length')) > maxBytes) throw new RangeError('Request body is too large.');
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let text = '';
  let count = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      count += chunk.value.byteLength;
      if (count > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new RangeError('Request body is too large.');
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } finally {
    reader.releaseLock();
  }
}

export function sortRoles(guildId: string, raw: unknown): DiscordRole[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > maxRoles) return null;
  const roles: DiscordRole[] = [];
  const ids = new Set<string>();
  for (const item of raw as unknown[]) {
    if (!record(item) || !snowflake(item.id) || ids.has(item.id) || !numericPosition(item.position) ||
        typeof item.name !== 'string' || typeof item.permissions !== 'string' || !/^\d{1,40}$/.test(item.permissions) ||
        typeof item.managed !== 'boolean' || (item.tags != null && !record(item.tags))) return null;
    ids.add(item.id);
    roles.push(item as unknown as DiscordRole);
  }
  if (!roles.some(role => role.id === guildId && role.position === 0)) return null;
  return roles.sort((a, b) => a.id === b.id ? 0 : a.id === guildId ? 1 : b.id === guildId ? -1 : isRoleStrictlyLowerThan(a, b) ? 1 : -1);
}

export function memberScope(raw: unknown, id: string, roles: DiscordRole[]) {
  if (!record(raw) || !record(raw.user) || raw.user.id !== id || raw.pending === true ||
      !Array.isArray(raw.roles) || !raw.roles.every(snowflake)) return null;
  const ids = new Set<string>(raw.roles);
  const highest = roles.find(role => ids.has(role.id));
  const held = roles.filter(role => ids.has(role.id));
  if (held.length !== ids.size) return null;
  const everyone = roles[roles.length - 1];
  const permissions = held.reduce((all, role) => all | BigInt(role.permissions), BigInt(everyone.permissions));
  return { ids, highest, canManage: (permissions & (bits.ADMINISTRATOR | bits.MANAGE_ROLES)) !== 0n };
}

export async function retrySeconds(response: Response) {
  const header = Number(response.headers.get('retry-after'));
  if (Number.isFinite(header) && header > 0) return Math.ceil(header);
  const body: unknown = await response.json().catch(() => null);
  return record(body) && typeof body.retry_after === 'number' && Number.isFinite(body.retry_after) && body.retry_after > 0
    ? Math.ceil(body.retry_after) : undefined;
}
