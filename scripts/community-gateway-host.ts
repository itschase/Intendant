import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { communityIntakePath } from '../shared/community-ingest-auth';
import { createCommunityIntakeDelivery, connectGatewayWebSocket } from '../shared/community-gateway-adapters';
import { runGatewayCompanion } from '../shared/community-gateway-companion';
import type { GatewayCheckpoint } from '../shared/community-gateway';

const gatewayBotUrl = 'https://discord.com/api/v10/gateway/bot';
const gatewayUrlPattern = /^wss:\/\/gateway(?:-[a-z0-9-]+)?\.discord\.gg\/?$/;
// Guilds + Guild Members + Guild Moderation. No Message Content intent.
const intents = (1 << 0) | (1 << 1) | (1 << 2);
type HostsEnv = Record<string, string | undefined>;

function decodeScopedKeys(raw: string) {
  let input: unknown;
  try { input = JSON.parse(raw); } catch { throw new Error('Invalid guild key configuration.'); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid guild key configuration.');
  const pairs = Object.entries(input as Record<string, unknown>);
  if (!pairs.length || pairs.length > 100) throw new Error('Provide between 1 and 100 explicitly scoped guild keys.');
  return new Map(pairs.map(([id, value]) => {
    if (!/^\d{17,20}$/.test(id) || typeof value !== 'string' || !/^[0-9a-f]{64}$/i.test(value)) {
      throw new Error('Each guild requires its own 32-byte hex key.');
    }
    return [id, Uint8Array.from(Buffer.from(value, 'hex')).buffer];
  }));
}

export function readCommunityHostConfig(env: HostsEnv) {
  const url = new URL(env.INTENDANT_COMMUNITY_ENDPOINT ?? '');
  if (url.protocol !== 'https:' || url.pathname !== communityIntakePath || url.username || url.password || url.search || url.hash) {
    throw new Error('Set an explicit HTTPS Intendant event intake URL.');
  }
  const storage = env.INTENDANT_GATEWAY_STATE_DIR?.trim();
  if (!storage) throw new Error('Set a persistent checkpoint directory.');
  return { endpoint: url.href, storage: resolve(storage), keys: decodeScopedKeys(env.INTENDANT_COMMUNITY_GUILD_KEYS ?? '') };
}

export async function openSingleHostState(storage: string) {
  await mkdir(storage, { recursive: true, mode: 0o700 });
  const lockPath = join(storage, 'gateway.lock');
  const path = join(storage, 'checkpoint.json');
  const lock = await open(lockPath, 'wx', 0o600).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'EEXIST') throw new Error('Another Gateway process owns this directory, or left a stale lock.');
    throw error;
  });
  try { await lock.writeFile(String(process.pid)); } catch (error) {
    await lock.close();
    await unlink(lockPath);
    throw error;
  }
  return {
    async load(): Promise<GatewayCheckpoint | null> {
      let raw: string;
      try { raw = await readFile(path, 'utf8'); } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw error;
      }
      const data = JSON.parse(raw) as GatewayCheckpoint | null;
      if (data === null) return null;
      if (typeof data.sessionId !== 'string' || !/^[\w-]{1,128}$/.test(data.sessionId) ||
          !Number.isSafeInteger(data.sequence) || data.sequence < 0 || !gatewayUrlPattern.test(data.resumeUrl)) {
        throw new Error('Invalid Gateway checkpoint. Retain it for operator review.');
      }
      return data;
    },
    async save(checkpoint: GatewayCheckpoint | null) {
      const temporary = path + '.new';
      const file = await open(temporary, 'w', 0o600);
      try { await file.writeFile(JSON.stringify(checkpoint), 'utf8'); await file.sync(); }
      finally { await file.close(); }
      await rename(temporary, path);
    },
    async close() { await lock.close(); await unlink(lockPath); },
  };
}

async function readGatewayBudget(token: string, signal: AbortSignal, fetcher: typeof fetch) {
  const response = await fetcher(gatewayBotUrl, {
    headers: { Authorization: 'Bot ' + token }, redirect: 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (!response.ok) throw new Error('Discord Gateway preflight was refused (HTTP ' + response.status + ').');
  const value = await response.json() as { url?: string; shards?: number; session_start_limit?: { remaining?: number } };
  if (value.shards !== 1 || !value.url || !gatewayUrlPattern.test(value.url) ||
      !Number.isSafeInteger(value.session_start_limit?.remaining) || (value.session_start_limit?.remaining ?? 0) <= 0) {
    throw new Error('Discord did not grant a single-shard session-start budget.');
  }
  return value.url;
}

async function main() {
  if (process.argv[2] !== '--run' && process.env.INTENDANT_GATEWAY_START === '1') {
    throw new Error('Specify --run explicitly to start the Gateway.');
  }
  const config = readCommunityHostConfig(process.env);
  if (process.argv[2] !== '--run') {
    if (process.argv[2] && process.argv[2] !== '--check') throw new Error('Use --check or --run.');
    console.log('Configuration valid for ' + config.keys.size + ' guild(s). No network requests made.');
    return;
  }
  const token = process.env.DISCORD_BOT_TOKEN?.trim();
  if (!token || process.env.INTENDANT_GATEWAY_START !== '1') throw new Error('Explicit startup and a bot credential are both required.');
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
  const state = await openSingleHostState(config.storage);
  try {
    const url = await readGatewayBudget(token, controller.signal, fetch);
    let lastIdentify = 0;
    await runGatewayCompanion({
      token, url, shard: [0, 1], intents, connect: connectGatewayWebSocket,
      acquireIdentify: async (_shard, signal) => {
        await wait(Math.max(0, 5500 - (Date.now() - lastIdentify)), undefined, { signal });
        await readGatewayBudget(token, signal, fetch);
        lastIdentify = Date.now();
      },
      loadCheckpoint: () => state.load(), saveCheckpoint: checkpoint => state.save(checkpoint),
      deliver: createCommunityIntakeDelivery(config.endpoint, config.keys),
      report: (kind, reason) => console.error(JSON.stringify({ kind, reason })),
    }, controller.signal);
  } finally {
    process.off('SIGINT', stop); process.off('SIGTERM', stop);
    await state.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => {
    console.error('Gateway stopped: ' + (error instanceof Error && !/url|fetch failed/i.test(error.message) ? error.message : 'configuration or transport unavailable.'));
    process.exitCode = 1;
  });
}
