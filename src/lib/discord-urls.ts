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

export function isSafeDiscordMessageUrl(url: string | null | undefined): url is string {
  return typeof url === 'string' && /^https:\/\/discord\.com\/channels\/\d{17,20}\/\d{17,20}\/\d{17,20}$/.test(url);
}
