export const rolePanelButtonStyles = [
  { id: 'primary', name: 'Primary · Blue', discordStyle: 1 },
  { id: 'neutral', name: 'Neutral · Gray', discordStyle: 2 },
  { id: 'success', name: 'Success · Green', discordStyle: 3 },
  { id: 'danger', name: 'Danger · Red', discordStyle: 4 },
] as const;
export type RolePanelButtonStyle = (typeof rolePanelButtonStyles)[number]['id'];
export type RolePanelSettings = {
  purpose?: 'fan-subscriptions';
  channelId: string;
  title: string;
  description: string;
  layout: 'buttons' | 'select';
  mode: 'one' | 'many';
  prerequisiteRoleId: string | null;
  options: { roleId: string; label: string; prerequisiteRoleId?: string; buttonStyle?: RolePanelButtonStyle }[];
};
export type RolePanel = RolePanelSettings & { id: string; revision: string; messageId: string | null; enabled: boolean };
export const panelLimit = 25;
export const rolePanelSnowflake = (value: unknown): value is string => typeof value === 'string' && /^\d{17,20}$/.test(value);
export const rolePanelKey = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);

export function parseRolePanelSettings(input: unknown): RolePanelSettings | null {
  if (!input || typeof input !== 'object') return null;
  const { channelId, title, description, layout, mode, prerequisiteRoleId, options, purpose } = input as Record<string, unknown>;
  if ((purpose !== undefined && purpose !== 'fan-subscriptions') || (purpose === 'fan-subscriptions' && mode !== 'many') ||
    !rolePanelSnowflake(channelId) || typeof title !== 'string' || !title.trim() || title.length > 100 ||
    typeof description !== 'string' || description.length > 1500 ||
    (layout !== 'buttons' && layout !== 'select') || (mode !== 'one' && mode !== 'many') ||
    (prerequisiteRoleId !== null && !rolePanelSnowflake(prerequisiteRoleId)) ||
    !Array.isArray(options) || options.length < 1 || options.length > (layout === 'buttons' ? 5 : 10)) return null;
  if (!options.every(option => option && rolePanelSnowflake(option.roleId) &&
    typeof option.label === 'string' && option.label.trim() && option.label.length <= 80 &&
    (option.prerequisiteRoleId === undefined || rolePanelSnowflake(option.prerequisiteRoleId)) &&
    (option.buttonStyle === undefined || rolePanelButtonStyles.some(style => style.id === option.buttonStyle)))) return null;
  const normalized = options.map(({ roleId, label, prerequisiteRoleId: optionGate, buttonStyle }): RolePanelSettings['options'][number] => (
    { roleId, label: label.trim(), ...(optionGate ? { prerequisiteRoleId: optionGate } : {}), ...(buttonStyle ? { buttonStyle } : {}) }));
  const optionIds = new Set(normalized.map(option => option.roleId));
  if (optionIds.size !== normalized.length || (prerequisiteRoleId && optionIds.has(prerequisiteRoleId)) ||
    normalized.some(option => option.prerequisiteRoleId && optionIds.has(option.prerequisiteRoleId))) return null;
  return { ...(purpose === 'fan-subscriptions' ? { purpose } : {}), channelId, title: title.trim(), description: description.trim(), layout, mode, prerequisiteRoleId, options: normalized };
}

export function rolePanelOptionPrerequisites(settings: RolePanelSettings): string[] {
  return [...new Set(settings.options.flatMap(option => option.prerequisiteRoleId ? [option.prerequisiteRoleId] : []))];
}

export function rolePanelControlPrefix(settings: RolePanelSettings): 'irp' | 'irp2' {
  // A previous Worker only recognizes irp. A rollback must fail closed instead
  // of allowing selection without enforcing an option-level role gate.
  return rolePanelOptionPrerequisites(settings).length ? 'irp2' : 'irp';
}

export function lacksRolePanelOptionPrerequisite(settings: RolePanelSettings, additions: readonly string[], current: readonly string[]): boolean {
  return settings.options.some(option => option.prerequisiteRoleId && additions.includes(option.roleId) &&
    !current.includes(option.prerequisiteRoleId));
}

export function buildRolePanelMessage(settings: RolePanelSettings, id: string, revision: string, disabled = false) {
  const prefix = `${rolePanelControlPrefix(settings)}:${id}:${revision}:`;
  return {
    content: '',
    embeds: [{ title: settings.title, ...(settings.description ? { description: settings.description } : {}) }],
    allowed_mentions: { parse: [] },
    components: disabled ? [] : [{ type: 1, components: settings.layout === 'buttons'
      ? settings.options.map((option, index) => ({ type: 2, style: rolePanelButtonStyles.find(style => style.id === option.buttonStyle)?.discordStyle ?? 2,
          label: option.label, custom_id: prefix + index }))
      : [{ type: 3, custom_id: prefix + 's', placeholder: settings.purpose ? 'Choose alerts to follow' : 'Choose roles',
        min_values: 0, max_values: settings.mode === 'one' ? 1 : settings.options.length,
        options: settings.options.map(option => ({ label: option.label, value: option.roleId })) }],
    }],
  };
}

export function planRolePanelSelection(settings: RolePanelSettings, choice: string, values: unknown, current: readonly string[]) {
  const ids = settings.options.map(option => option.roleId);
  if (settings.prerequisiteRoleId && !current.includes(settings.prerequisiteRoleId)) return null;
  if (choice === 's') {
    if (settings.layout !== 'select' || !Array.isArray(values) || values.length > (settings.mode === 'one' ? 1 : ids.length) ||
      new Set(values).size !== values.length || !values.every(role => ids.includes(role))) return null;
    return { add: values.filter((role: string) => !current.includes(role)) as string[],
      remove: ids.filter(role => current.includes(role) && !values.includes(role)) };
  }
  if (settings.layout !== 'buttons' || !/^[0-4]$/.test(choice) || values !== undefined) return null;
  const role = ids[Number(choice)];
  if (!role) return null;
  if (settings.mode === 'many') return current.includes(role) ? { add: [], remove: [role] } : { add: [role], remove: [] };
  return { add: current.includes(role) ? [] : [role], remove: ids.filter(id => id !== role && current.includes(id)) };
}
