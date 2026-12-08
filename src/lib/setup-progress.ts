export const setupGoalKeys = ['announcements', 'creator', 'network', 'roles'] as const;
export type SetupGoalKey = (typeof setupGoalKeys)[number];

export const setupGoalItems = {
  announcements: ['Choose the destination channel', 'Review the welcome and goodbye messages', 'Send a test and confirm it arrived'],
  creator: ['Add your creator profiles', 'Review the hub preview', 'Choose the publishing channel'],
  network: ['Choose the other server', 'Review how the connection will be approved', 'Confirm the connection from Server Network'],
  roles: ['Choose which roles members can claim', 'Check the bot is above those roles', 'Review the panel before posting'],
} as const satisfies Record<SetupGoalKey, readonly string[]>;

type SetupProgress = { selected: SetupGoalKey; checked: Partial<Record<SetupGoalKey, number[]>> };

export function createSetupProgress(): SetupProgress {
  return { selected: 'announcements', checked: {} };
}

export function setupProgressKey(
  guildId: string,
  accountId: string | undefined,
  fixture: boolean,
): string | null {
  if (!accountId || accountId.length > 80 || !guildId || guildId.length > 80) return null;
  return ['intendant:setup-progress:v1', fixture ? 'fixture' : 'live', encodeURIComponent(accountId), encodeURIComponent(guildId)].join(':');
}

export function readSetupProgress(key: string | null): SetupProgress {
  if (!key) return createSetupProgress();
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(key) ?? 'null');
    if (!raw || typeof raw !== 'object') return createSetupProgress();
    const { selected, checked } = raw as Record<string, unknown>;
    const goal = setupGoalKeys.find(candidate => candidate === selected);
    if (!goal) return createSetupProgress();
    const next: SetupProgress = { selected: goal, checked: {} };
    if (checked && typeof checked === 'object') {
      const entries = checked as Record<string, unknown>;
      for (const candidate of setupGoalKeys) {
        const values = entries[candidate];
        if (!Array.isArray(values)) continue;
        const valid = setupGoalItems[candidate].flatMap((_, index) => values.includes(index) ? [index] : []);
        if (valid.length) next.checked[candidate] = valid;
      }
    }
    return next;
  } catch {
    return createSetupProgress();
  }
}

export function writeSetupProgress(key: string | null, next: SetupProgress | null): boolean {
  if (!key) return false;
  try {
    if (next) window.localStorage.setItem(key, JSON.stringify(next));
    else window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
