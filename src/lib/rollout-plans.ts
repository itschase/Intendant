export const MAX_ROLLOUT_TARGETS = 5;
export const MAX_ROLLOUT_PLANS = 5;
export const MAX_ROLLOUT_PLAN_NAME = 60;

export type RolloutTarget = { guildId: string; channelId: string };
export type RolloutPlan = {
  version: 1;
  id: string;
  label: string;
  message: string;
  targets: RolloutTarget[];
};

const snowflake = /^\d{17,20}$/;
const safeId = /^[a-z0-9-]{1,64}$/i;

export function parseRolloutPlans(value: string | null, messageLimit: number): RolloutPlan[] {
  if (!value || value.length > 72000) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed) || parsed.length > MAX_ROLLOUT_PLANS) return [];
    const plans: RolloutPlan[] = [];
    for (const row of parsed) {
      if (!row || row.version !== 1 || typeof row.id !== 'string' || !safeId.test(row.id) ||
        plans.some(plan => plan.id === row.id) || typeof row.label !== 'string' || !row.label.trim() || row.label !== row.label.trim() ||
        row.label.length > MAX_ROLLOUT_PLAN_NAME || typeof row.message !== 'string' || !row.message.trim() || row.message.length > messageLimit ||
        !Array.isArray(row.targets) || row.targets.length < 2 || row.targets.length > MAX_ROLLOUT_TARGETS) continue;
      const targets: RolloutTarget[] = [];
      for (const target of row.targets) {
        if (!target || typeof target.guildId !== 'string' || !snowflake.test(target.guildId) ||
          typeof target.channelId !== 'string' || !snowflake.test(target.channelId) || targets.some(item => item.guildId === target.guildId)) break;
        targets.push({ guildId: target.guildId, channelId: target.channelId });
      }
      if (targets.length !== row.targets.length) continue;
      plans.push({ version: 1, id: row.id, label: row.label, message: row.message, targets });
    }
    return plans;
  } catch { return []; }
}
