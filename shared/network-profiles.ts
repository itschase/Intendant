export const profileLabelLimit = 80;
export const profileDescriptionLimit = 280;

export type NetworkProfile = { displayName: string; description: string; accentHex: string; version: number };
export type LocalServerProfile = { label: string; description: string; version: number };
export type NetworkProfiles = {
  networkName: string | null;
  serverName: string;
  network: NetworkProfile | null;
  server: LocalServerProfile;
};
export type NetworkProfileChange =
  | ({ scope: 'network' } & NetworkProfile)
  | ({ scope: 'server' } & LocalServerProfile);

const asText = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  // Labels/descriptions are plain text; do not allow hidden control characters.
  return trimmed.length <= max && !Array.from(trimmed).some(ch => {
    const cp = ch.codePointAt(0) ?? 0;
    return (cp < 32 && cp !== 10 && cp !== 13) || cp === 127 || (cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069);
  }) ? trimmed : null;
};

export function parseNetworkProfileChange(raw: unknown): NetworkProfileChange | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const body = raw as Record<string, unknown>;
  const { scope, version } = body;
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0 || version >= Number.MAX_SAFE_INTEGER) return null;
  const description = asText(body.description, profileDescriptionLimit);
  if (description === null) return null;
  if (scope === 'network') {
    if (Object.keys(body).some(key => !['scope', 'version', 'description', 'displayName', 'accentHex'].includes(key))) return null;
    const displayName = asText(body.displayName, profileLabelLimit);
    const accentHex = typeof body.accentHex === 'string' ? body.accentHex.trim().toUpperCase() : null;
    return displayName !== null && !/[\r\n]/.test(displayName) && accentHex !== null && (accentHex === '' || /^#[0-9A-F]{6}$/.test(accentHex))
      ? { scope, version, description, displayName, accentHex } : null;
  }
  if (scope === 'server') {
    if (Object.keys(body).some(key => !['scope', 'version', 'description', 'label'].includes(key))) return null;
    const label = asText(body.label, profileLabelLimit);
    return label !== null && !/[\r\n]/.test(label) ? { scope, version, description, label } : null;
  }
  return null;
}
