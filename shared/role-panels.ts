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
  allowDeselect?: boolean;
  maxSelections?: number;
  prerequisiteRoleId: string | null;
  options: { roleId: string; label: string; prerequisiteRoleId?: string; buttonStyle?: RolePanelButtonStyle }[];
};
export type RolePanel = RolePanelSettings & { id: string; revision: string; messageId: string | null; enabled: boolean };
export const panelLimit = 25;
export const rolePanelSnowflake = (value: unknown): value is string => typeof value === 'string' && /^\d{17,20}$/.test(value);
export const rolePanelKey = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);

export function parseRolePanelSettings(input: unknown): RolePanelSettings | null {
  if (!input || typeof input !== 'object') return null;
  const { channelId, title, description, layout, mode, prerequisiteRoleId, options, purpose, allowDeselect, maxSelections } = input as Record<string, unknown>;
  if ((purpose !== undefined && purpose !== 'fan-subscriptions') || (purpose === 'fan-subscriptions' && mode !== 'many') ||
    !rolePanelSnowflake(channelId) || typeof title !== 'string' || !title.trim() || title.length > 100 ||
    typeof description !== 'string' || description.length > 1500 ||
    (layout !== 'buttons' && layout !== 'select') || (mode !== 'one' && mode !== 'many') ||
    (allowDeselect !== undefined && typeof allowDeselect !== 'boolean') ||
    (maxSelections !== undefined && (mode !== 'many' || typeof maxSelections !== 'number' ||
      !Number.isSafeInteger(maxSelections) || maxSelections < 1 || maxSelections > 10)) ||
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
  return { ...(purpose === 'fan-subscriptions' ? { purpose } : {}), channelId, title: title.trim(), description: description.trim(),
    layout, mode, prerequisiteRoleId, options: normalized, ...(allowDeselect === false ? { allowDeselect } : {}),
    ...(typeof maxSelections === 'number' ? { maxSelections } : {}) };
}

export function rolePanelOptionPrerequisites(settings: RolePanelSettings): string[] {
  return [...new Set(settings.options.flatMap(option => option.prerequisiteRoleId ? [option.prerequisiteRoleId] : []))];
}

export function rolePanelControlPrefix(settings: RolePanelSettings): 'irp' | 'irp2' | 'irp3' {
  // Previous Workers must reject controls whose newer limits they cannot enforce.
  if (settings.allowDeselect === false || settings.maxSelections !== undefined) return 'irp3';
  return rolePanelOptionPrerequisites(settings).length ? 'irp2' : 'irp';
}

export function rolePanelSelectionLimit(settings: RolePanelSettings): number {
  return settings.mode === 'one' ? 1 : Math.min(settings.maxSelections ?? settings.options.length, settings.options.length);
}

export function exceedsRolePanelLimit(settings: RolePanelSettings, current: readonly string[], add: readonly string[], remove: readonly string[]): boolean {
  if (!add.length || settings.mode !== 'many' || settings.maxSelections === undefined) return false;
  const held = settings.options.filter(({ roleId }) => (current.includes(roleId) && !remove.includes(roleId)) || add.includes(roleId));
  return held.length > rolePanelSelectionLimit(settings);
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
        min_values: settings.allowDeselect === false ? 1 : 0, max_values: rolePanelSelectionLimit(settings),
        options: settings.options.map(option => ({ label: option.label, value: option.roleId })) }],
    }],
  };
}

export function planRolePanelSelection(settings: RolePanelSettings, choice: string, values: unknown, current: readonly string[]) {
  const ids = settings.options.map(option => option.roleId);
  if (settings.prerequisiteRoleId && !current.includes(settings.prerequisiteRoleId)) return null;
  if (choice === 's') {
    if (settings.layout !== 'select' || !Array.isArray(values) || values.length > rolePanelSelectionLimit(settings) ||
      new Set(values).size !== values.length || !values.every(role => ids.includes(role))) return null;
    const retain = settings.allowDeselect === false && (settings.mode === 'many' || values.length === 0);
    return { add: values.filter((role: string) => !current.includes(role)) as string[],
      remove: retain ? [] : ids.filter(role => current.includes(role) && !values.includes(role)) };
  }
  if (settings.layout !== 'buttons' || !/^[0-4]$/.test(choice) || values !== undefined) return null;
  const role = ids[Number(choice)];
  if (!role) return null;
  if (settings.mode === 'many') return current.includes(role)
    ? { add: [], remove: settings.allowDeselect === false ? [] : [role] } : { add: [role], remove: [] };
  return { add: current.includes(role) ? [] : [role], remove: ids.filter(id => id !== role && current.includes(id)) };
}
