export function isSafeDiscordAuthorizeUrl(
  url: string | null | undefined,
): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'discord.com' &&
      parsed.pathname === '/oauth2/authorize'
    );
  } catch {
    return false;
  }
}
