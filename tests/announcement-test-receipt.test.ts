// @vitest-environment node
import {expect,it} from 'vitest';
import {announcementTestNonce,readAnnouncementTestReceipt,signAnnouncementTestReceipt} from '../worker/lib/announcement-test-receipt';

const secret='fixture-signing-key';
const scope={guildId:'100000000000000001',userId:'100000000000000002',channelId:'100000000000000003',kind:'join'} as const;
const message={...scope,messageId:'100000000000000004',format:'v2'} as const;

it('round-trips a test receipt and rejects substitution of an arbitrary Discord message',async()=>{
  const receipt=(await signAnnouncementTestReceipt(secret,message))!;
  expect(await readAnnouncementTestReceipt(secret,receipt.token,scope.guildId,scope.userId)).toMatchObject(message);
  const [body,mac]=receipt.token.split('.');
  const replaced=btoa(atob(body).replace(message.messageId,'100000000000000005')).replace(/=/g,'');
  expect(await readAnnouncementTestReceipt(secret,replaced+'.'+mac,scope.guildId,scope.userId)).toBeNull();
  expect(await readAnnouncementTestReceipt(secret,receipt.token,'100000000000000009',scope.userId)).toBeNull();
  expect(await readAnnouncementTestReceipt(secret,receipt.token,scope.guildId,'100000000000000008')).toBeNull();
  expect(await readAnnouncementTestReceipt('wrong-key',receipt.token,scope.guildId,scope.userId)).toBeNull();
});

it('keeps test sends idempotent but hashes browser nonces into a test-only scoped namespace',async()=>{
  const input='deadbeef1234567890000000';
  const first=await announcementTestNonce(secret,scope,input);
  expect(first).toMatch(/^t[a-f0-9]{24}$/);
  expect(await announcementTestNonce(secret,scope,input)).toBe(first);
  expect(await announcementTestNonce(secret,{...scope,kind:'ban'},input)).not.toBe(first);
  expect(await announcementTestNonce(secret,{...scope,channelId:'100000000000000009'},input)).not.toBe(first);
});
