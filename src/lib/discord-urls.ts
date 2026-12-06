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

export function buildDiscordGuildIconUrl(
  guildId: string,
  iconHash: string | null | undefined,
  size = 128,
): string | null {
  if (!/^\d{17,20}$/.test(guildId) || !iconHash || !/^(?:a_)?[a-f0-9]{16,64}$/i.test(iconHash)) {
    return null;
  }
  const ext = iconHash.startsWith('a_') ? 'gif' : 'webp';
  return `https://cdn.discordapp.com/icons/${guildId}/${iconHash}.${ext}?size=${size}`;
}

export function buildDiscordGuildBannerUrl(
  guildId: string,
  bannerHash: string | null | undefined,
  size = 600,
): string | null {
  if (!/^\d{17,20}$/.test(guildId) || !bannerHash || !/^(?:a_)?[a-f0-9]{16,64}$/i.test(bannerHash)) {
    return null;
  }
  const ext = bannerHash.startsWith('a_') ? 'gif' : 'webp';
  return `https://cdn.discordapp.com/banners/${guildId}/${bannerHash}.${ext}?size=${size}`;
}
