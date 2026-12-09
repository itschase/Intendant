export type AnnouncementRolePickerTarget = {
  title: string;
  channelId: string;
  messageId: string;
  kind: 'roles' | 'colors';
};

export function announcementDiscordMessageUrl(guildId:string,channelId:string,messageId:string) {
  return 'https://discord.com/channels/'+guildId+'/'+channelId+'/'+messageId;
}

export function announcementDiscordMessageTarget(value:string,guildId:string|undefined) {
  const match=/^https:\/\/discord\.com\/channels\/(\d{17,20})\/(\d{17,20})\/(\d{17,20})\/?$/i.exec(value.trim());
  return guildId&&match?.[1]===guildId ? {channelId:match[2],messageId:match[3]} : undefined;
}
