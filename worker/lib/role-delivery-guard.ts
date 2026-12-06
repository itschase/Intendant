import { discordRetryAfterSeconds, type FetchLike } from './discord-api';

/** A definite Discord throttle pauses the shared role pipeline, across ticks and feature sources. */
export function createRoleDeliveryGuard(db: D1Database, fetcher: FetchLike, now: number) {
  const backedOff = async () => Boolean(await db.prepare('SELECT 1 FROM auto_role_dispatch_backoff WHERE id = 1 AND resume_at > ?').bind(now).first());
  let pause: Promise<unknown> | undefined;
  const guardedFetch: FetchLike = async (input, init) => {
    if (pause) {
      await pause;
      return new Response(null, { status: 429 });
    }
    const result = await fetcher(input, init);
    if (result.status === 429) {
      const persist = async () => {
        // A concurrent read may discover a longer route or global limit.
        const seconds = await discordRetryAfterSeconds(result);
        const retryAt = now + 1000 * Math.max(60, seconds ?? 60);
        await db.prepare(`INSERT INTO auto_role_dispatch_backoff (id, resume_at) VALUES (1, ?)
          ON CONFLICT(id) DO UPDATE SET resume_at=MAX(resume_at,excluded.resume_at)`).bind(retryAt).run();
      };
      const priorPause = pause;
      pause = Promise.all([priorPause, persist()]);
      await pause;
    }
    return result;
  };
  return { fetcher: guardedFetch, backedOff, stopped: () => pause !== undefined };
}
