import type { EmbedPublicationRecord } from './types';

// Historical lookup is exact so it can use the primary-key index.
export const STUDIO_RECORD_ID = /^pub_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export type StudioReceiptRecord = Pick<EmbedPublicationRecord,
  'id' | 'guildId' | 'status' | 'isTest' | 'channelId' | 'channelName'
  | 'threadId' | 'threadName' | 'discordMessageId' | 'createdAt' | 'errorCode'>;
