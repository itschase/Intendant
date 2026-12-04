const prefix = "cf.workersBuilds.worker.";
const statuses = {
  "build.started": ["Build in progress", 0x3498DB],
  "build.succeeded": ["Deployment succeeded", 0x2ECC71],
  "build.failed": ["Build or deployment failed", 0xE74C3C],
  "build.canceled": ["Build canceled", 0x95A5A6],
};
export function notification(event) {
  if (event?.source?.type !== "workersBuilds.worker" || event.source.workerName !== "intendant" ||
      typeof event.type !== "string" || !event.type.startsWith(prefix)) return null;
  const kind = event.type.slice(prefix.length);
  if (!Object.hasOwn(statuses, kind)) return null;
  const [label, color] = statuses[kind];
  const p = event.payload ?? {};
  const meta = p.buildTriggerMetadata ?? {};
  const branch = typeof meta.branch === "string" && /^[a-zA-Z0-9_./-]{1,100}$/.test(meta.branch) ? meta.branch : null;
  const sha = typeof meta.commitHash === "string" && /^[a-f0-9]{7,64}$/i.test(meta.commitHash) ? meta.commitHash.slice(0, 7) : null;
  const fields = [
    ...(branch ? [{ name: "Branch", value: branch, inline: true }] : []),
    ...(sha ? [{ name: "Commit", value: sha, inline: true }] : []),
    ...(typeof p.buildUuid === "string" && /^[a-zA-Z0-9-]{1,80}$/.test(p.buildUuid) ? [{ name: "Build ID", value: p.buildUuid, inline: false }] : []),
  ];
  const date = new Date(event.metadata?.eventTimestamp ?? "");
  const live = kind === "build.succeeded" && branch === "main";
  return { allowed_mentions: { parse: [] }, embeds: [{
    title: "Intendant · " + (kind === "build.succeeded" && !live ? "Build succeeded" : label),
    ...(live ? { url: "https://intendant.itschase.workers.dev/" } : {}),
    color, fields, ...(Number.isFinite(date.getTime()) ? { timestamp: date.toISOString() } : {}),
  }] };
}
export default {
  async queue(batch, env) {
    for (const msg of batch.messages) {
      const event = msg.body;
      const body = notification(event);
      if (!body) { msg.ack(); continue; }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      let phase = 'binding';
      try {
        const url = new URL(String(env.DISCORD_BUILD_WEBHOOK ?? '').trim());
        if (url.origin !== "https://discord.com" || !/^\/api\/webhooks\/\d+\/[\w-]+$/.test(url.pathname) || url.username || url.password) throw new Error("Invalid webhook binding");
        url.searchParams.set("wait", "true");
        phase = "request";
        const res = await fetch(url.href, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), redirect: "manual", signal: controller.signal });
        if (!res.ok) {
          const delay = res.status === 429 ? Math.ceil(Number(res.headers.get("Retry-After")) || 30) : 30;
          console.warn("discord_webhook_rejected", res.status, event.type);
          msg.retry({ delaySeconds: Math.min(600, Math.max(1, delay)) });
          continue;
        }
        const sent = await res.json().catch(() => ({}));
        console.log("discord_build_notification_delivered", event.type, event.payload?.buildUuid, sent.id);
        msg.ack();
      } catch (error) {
        console.warn("discord_webhook_delivery_failed", event.type, phase, error?.name ?? "Error");
        msg.retry({ delaySeconds: 30 });
      } finally {
        clearTimeout(timer);
      }
    }
  },
};
