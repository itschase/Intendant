import { readAnnouncementDeliveryStatus } from '../lib/announcement-delivery-status';
import { bannerEvents, bannerInlineTemplateId, bannerPlainDraft, defaultBannerRuleId, isBannerEvent } from '../../shared/announcement-design';
import { activeAnnouncementDraft, announcementComposerIssue, announcementPayloadUsesEmbeds, announcementTestPayload, announcementMessageFromRevision, parseAnnouncementMessage, validateAnnouncementMessage } from '../../shared/announcement-message';
import { announcementHistoryCursorHeader, announcementReceiptLookupHeader, announcementReceiptLookupLimit, parseAnnouncementHistoryCursor } from '../../shared/announcement-history';
import type { EmbedMessageMode } from '../../shared/types';
import { bannerInitials, bannerProfile } from '../../shared/announcement-profile';
import { announcementPreviewSample, isAnnouncementPreviewCase } from '../../shared/announcement-preview-cases';
import { bannerNeedsAvatar, bannerVariables, decodePreviewAvatarPng, loadBannerInputs, saveBannerBackground } from '../lib/announcement-inputs';
import { computeBotChannelCapabilities, createDiscordBotMessage, defaultMemberCanViewChannel, deleteDiscordBotMessage, fetchDiscordCurrentUser, fetchDiscordGuildLiveContext, type FetchLike } from '../lib/discord-api';
import { ensureGuildParentRow, getGuildTemplateAndRevision, listGuildMediaAssets } from '../lib/embeds-store';
import { errorResponse, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import { resolveWorkerAppOrigin } from '../lib/publisher';
import { explicitlyHidesChannelFromEveryone } from '../lib/roles';
import { hasExternalAnnouncementReceiver, isManagedAnnouncementGuild } from '../lib/announcement-scope';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';
import { validateAndRenderEmbedDraft } from '../../shared/embed-validation';
import { announcementMessageIssue, parseAnnouncementArtwork, resolveAnnouncementArtworkText, type AnnouncementArtworkSettings } from '../../shared/announcement-artwork';
import { renderAnnouncementArtwork } from '../lib/announcement-artwork';
import { announcementTestNonce, readAnnouncementTestReceipt, signAnnouncementTestReceipt } from '../lib/announcement-test-receipt';
import { listAnnouncementRolePickerTargets } from '../lib/announcement-role-picker';
import { listAnnouncementSettingsHistory, readAnnouncementSettingVersion, settingsHistoryNotInstalled, writeAnnouncementSettings } from '../lib/announcement-settings-history';
import { limitedBytes } from '../lib/announcement-png-input';
import { announcementTestArtworkMax, announcementTestArtworkMime, announcementTestMetadataMax, isAnnouncementTestWebp, unpackAnnouncementTestArtwork } from '../../shared/announcement-test-artwork';

// The index matches each part of the inner ordering. Materialization caps rows
// considered before the unindexed message ID is tested, including on a miss.
export const announcementReceiptLookupSql = `WITH recent AS MATERIALIZED (
  SELECT rule_id, event_key, channel_id, queued_at, discord_message_id, status
  FROM announcement_deliveries INDEXED BY announcement_deliveries_by_queued
  WHERE guild_id = ?
  ORDER BY queued_at DESC, rule_id, event_key
  LIMIT ${announcementReceiptLookupLimit}
)
SELECT rule_id, channel_id, queued_at, discord_message_id FROM recent
WHERE status = 'sent' AND discord_message_id = ?
ORDER BY queued_at DESC, rule_id, event_key
LIMIT 1`;

async function activateExternalAnnouncementIntake(env: Env, guildId: string) {
  if (
    env.COMMUNITY_ANNOUNCEMENTS_ENABLED !== 'true' ||
    !hasExternalAnnouncementReceiver(env, guildId) ||
    !isManagedAnnouncementGuild(env, guildId)
  ) {
    return;
  }
  await env.DB.prepare(`INSERT INTO community_event_intake (guild_id, enabled) VALUES (?, 1)
    ON CONFLICT(guild_id) DO UPDATE SET enabled = 1 WHERE enabled = 0`).bind(guildId).run();
}

async function savedBannerAssetsExist(db:D1Database,guildId:string,artwork:AnnouncementArtworkSettings|null) {
  const ids=[...new Set([artwork?.backgroundImage?.assetId,...artwork?.layers?.filter(layer=>layer.kind==='image').map(layer=>layer.assetId)??[]].filter(Boolean))];
  if(!ids.length)return true;
  const {results}=await db.prepare("SELECT id FROM guild_media_assets WHERE guild_id=? AND id IN ("+ids.map(()=>'?').join(',')+") AND content_type='image/png' AND data_base64 IS NOT NULL")
    .bind(guildId,...ids).all();
  return results.length===ids.length;
}

export async function handleAnnouncements(request: Request, env: Env, guildId: string, fetcher: FetchLike) {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  const authorization = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authorization.ok) return authorization.response;
  if (!authorization.guild.owner) return errorResponse(403, 'Announcement settings require the server owner.', 'OWNER_REQUIRED');

  if (request.method === 'GET') {
    const receiptId = request.headers.get(announcementReceiptLookupHeader);
    if (receiptId !== null) {
      if (!isValidSnowflake(receiptId)) return errorResponse(400, 'Enter a Discord message ID.', 'INVALID_MESSAGE_ID');
      const receipt = await env.DB.prepare(announcementReceiptLookupSql).bind(guildId, receiptId).first();
      return jsonResponse({ receipt });
    }
    const query = new URL(request.url).searchParams;
    if(query.get('rolePickerTargets')==='1') {
      try {return jsonResponse({targets:await listAnnouncementRolePickerTargets(env.DB,guildId)});}
      catch {return errorResponse(503,'Could not load published role pickers.','ROLE_PICKER_TARGETS_UNAVAILABLE');}
    }
    if (query.has('settingsHistory')) {
      const kind=query.get('settingsHistory'),raw=query.get('version');
      const version=raw===null ? null : Number(raw);
      if(!isBannerEvent(kind) || (version!==null && (!/^[1-9][0-9]*$/.test(raw??'') || !Number.isSafeInteger(version)))) {
        return errorResponse(400,'Choose an announcement or a saved version.','INVALID_SETTINGS_HISTORY');
      }
      try {
        if(version===null)return jsonResponse({versions:await listAnnouncementSettingsHistory(env.DB,guildId,kind)});
        const settings=await readAnnouncementSettingVersion(env.DB,guildId,kind,version);
        return settings ? jsonResponse({settings}) : errorResponse(404,'This saved version is unavailable.','SETTINGS_VERSION_UNAVAILABLE');
      } catch(error) {
        if(!settingsHistoryNotInstalled(error))throw error;
        return errorResponse(503,'Version history is not available yet.','SETTINGS_HISTORY_UNAVAILABLE');
      }
    }
    if (query.get('readiness') === '1') {
      const intake = await env.DB.prepare('SELECT enabled FROM community_event_intake WHERE guild_id = ?').bind(guildId).first<{enabled: number}>();
      return jsonResponse(readAnnouncementDeliveryStatus(env, guildId, intake?.enabled === 1));
    }
    if (query.get('resources')==='1') {
      const [context,mediaAssets]=await Promise.all([
        fetchDiscordGuildLiveContext(env,guildId,auth.session.user_id,authorization.guild,fetcher),
        listGuildMediaAssets(env.DB,guildId,resolveWorkerAppOrigin(request.url,env)),
      ]);
      const {guild,channels,botMember}=context;
      if (guild && guild.owner_id!==auth.session.user_id) return errorResponse(403,'Announcement settings require the server owner.','OWNER_REQUIRED');
      const availableChannels=(guild&&channels&&botMember ? channels.filter(c=>c.type===0||c.type===5).map(channel=>{
        const permissions=computeBotChannelCapabilities({channel,guild,botMember});
        return {id:channel.id,name:channel.name??channel.id,type:channel.type,parentId:channel.parent_id??null,isThread:false,botCanSend:permissions.canSend,
          botCanAttach:permissions.canAttach,botCanEmbed:permissions.canEmbed,botCanManageWebhooks:permissions.canManageWebhooks,
          privateForEveryone:explicitlyHidesChannelFromEveryone(channel,guildId)};
      }) : []).sort((a,b)=>a.name.localeCompare(b.name));
      // Links are navigation targets, not delivery destinations. Reuse the server’s channel read.
      const linkTypes = new Set([0,2,5,13,15,16]);
      const linkChannels = (guild && channels ? channels.filter(channel => linkTypes.has(channel.type) &&
        isValidSnowflake(channel.id)).map(channel=>{
        const canView=defaultMemberCanViewChannel(guild,channel);
        const restricted=canView===false || (canView===undefined && explicitlyHidesChannelFromEveryone(channel,guildId));
        return {id:channel.id,name:channel.name??channel.id,...(restricted?{detail:'Needs a role',defaultMemberRestricted:true}:{})};
      }) : []).sort((a,b)=>a.name.localeCompare(b.name));
      return jsonResponse({guild:{id:guildId,name:guild?.name??authorization.guild.name},mediaAssets,availableChannels,linkChannels,
        channelsStatus:guild&&channels&&botMember?'available':context.status==='not_installed'?'not_installed':'unavailable',
        channelsNote:guild&&channels&&!botMember?'Could not verify the bot’s channel permissions.':context.statusMessage});
    }
    const rulesOffset = parsePageOffset(query.get('rulesOffset'));
    const historyOffset = parsePageOffset(query.get('historyOffset'));
    const historyAfter = request.headers.get(announcementHistoryCursorHeader);
    const cursor = historyAfter === null ? null : parseAnnouncementHistoryCursor(historyAfter);
    if (rulesOffset === null || historyOffset === null || (historyAfter !== null && !cursor)) {
      return errorResponse(400, 'Invalid page.', 'INVALID_PAGE');
    }
    const deliverySelect = `SELECT rule_id, event_key, channel_id, revision_id, status, discord_message_id, error_code, queued_at,
          attempted_at, attempt_count, next_attempt_at FROM announcement_deliveries WHERE guild_id = ?`;
    const deliveryOrder = ' ORDER BY queued_at DESC, rule_id, event_key LIMIT 21';
    // queued_at range can use the existing guild/queued index. IDs break ties in that same ordering.
    const deliveryHistory = cursor
      ? env.DB.prepare(deliverySelect + ' AND queued_at <= ? AND (queued_at < ? OR (rule_id,event_key) > (?,?))' + deliveryOrder)
        .bind(guildId, cursor.queued_at, cursor.queued_at, cursor.rule_id, cursor.event_key)
      : env.DB.prepare(deliverySelect + deliveryOrder + ' OFFSET ?').bind(guildId, historyOffset);
    const select = `SELECT r.*, CASE WHEN r.template_id = ? AND v.message_mode='classic' THEN json_extract(v.payload_json, '$.content') END AS inline_message,
      v.message_mode AS saved_mode, v.payload_json AS saved_payload, v.sample_vars_json AS saved_vars
      FROM announcement_rules r JOIN embed_template_revisions v ON v.id=r.revision_id AND v.guild_id=r.guild_id AND v.template_id=r.template_id WHERE r.guild_id=?`;
    const [rules, deliveries, intake, eventRules] = await env.DB.batch<Record<string,unknown>>([
      env.DB.prepare(select+' AND r.id NOT IN (?,?,?,?) ORDER BY r.published_at DESC,r.id LIMIT 21 OFFSET ?')
        .bind(bannerInlineTemplateId(guildId),guildId,...Object.keys(bannerEvents).map(k=>'announcement-'+k),rulesOffset),
      deliveryHistory,
      env.DB.prepare('SELECT enabled FROM community_event_intake WHERE guild_id = ?').bind(guildId),
      env.DB.prepare(select+' AND r.id IN (?,?,?,?)').bind(bannerInlineTemplateId(guildId),guildId,...Object.keys(bannerEvents).map(k=>'announcement-'+k)),
    ]);
    const eventSettings = eventRules.results.map(({saved_mode,saved_payload,saved_vars,...rule})=>{
      try {
        const payload:unknown = JSON.parse(String(saved_payload));
        const metadata = JSON.parse(String(saved_vars));
        const savedMode:unknown = metadata?.__announcementMode;
        const message = rule.template_id===bannerInlineTemplateId(guildId) && savedMode
          ? parseAnnouncementMessage({mode:savedMode,draft:payload})
          : announcementMessageFromRevision(saved_mode as EmbedMessageMode,payload);
        const disabled_artwork = rule.template_id===bannerInlineTemplateId(guildId) && !rule.artwork_json
          ? parseAnnouncementArtwork(metadata?.__disabledArtwork) : null;
        return {...rule,message,disabled_artwork};
      } catch { return {...rule,message:null}; }
    });
    const legacyRows = rules.results.slice(0,20).map(({saved_mode,saved_payload,saved_vars,...row})=>{
      void saved_mode; void saved_payload; void saved_vars;
      return row;
    });
    return jsonResponse({ rules:legacyRows, eventRules:eventSettings, recentDeliveries: deliveries.results.slice(0, 20),
      moreRules: rules.results.length > 20, moreDeliveries: deliveries.results.length > 20,
      ...readAnnouncementDeliveryStatus(env, guildId, intake.results[0]?.enabled === 1) });
  }
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'REQUEST_VERIFICATION_FAILED');
  }
  const upload = new URL(request.url).searchParams.get('background');
  if(request.method==='POST'&&upload!==null) {
    if(request.headers.get('content-type')!=='image/png')return errorResponse(415,'Choose an image to upload.','INVALID_BACKGROUND');
    await ensureGuildParentRow(env.DB,guildId,authorization.guild.name,authorization.guild.icon??null,new Date().toISOString());
    const asset=await saveBannerBackground(env.DB,guildId,auth.session.user_id,request.body,upload);
    return asset ? jsonResponse(asset,{status:201}) : errorResponse(400,'This image could not be decoded or is too large.','INVALID_BACKGROUND');
  }
  let input:unknown=null;
  let renderedTestArtwork:Uint8Array|undefined;
  const artworkUpload=request.method==='POST'&&request.headers.get('content-type')===announcementTestArtworkMime;
  try {
    const bytes=await limitedBytes(request.body,artworkUpload?announcementTestArtworkMax:announcementTestMetadataMax);
    if(!bytes)return errorResponse(413,'Announcement data is too large.','ANNOUNCEMENT_INPUT_TOO_LARGE');
    const packet=artworkUpload?unpackAnnouncementTestArtwork(bytes):null;
    if(artworkUpload&&!packet)return errorResponse(400,'The test banner attachment is invalid.','INVALID_TEST_ARTWORK');
    renderedTestArtwork=packet?.artwork;
    input=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:false}).decode(packet?.metadata??bytes));
  }catch{/* Invalid client input handled below. */}
  if (!input || typeof input !== 'object' || Array.isArray(input)) return errorResponse(400, 'Invalid announcement settings.', 'INVALID_RULE');
  const data = input as Record<string, unknown>;
  if(renderedTestArtwork&&(data.testSend!==true||data.preview===true||data.testAction==='delete')) {
    return errorResponse(400,'A generated banner attachment is only available for a new or replacement test.','INVALID_TEST_ARTWORK');
  }

  if ((request.method!=='POST'||data.preview!==true) && data.previewCase!==undefined) {
    return errorResponse(400,'A preview sample is only available for artwork previews.','INVALID_PREVIEW_CASE');
  }
  if (request.method === 'POST' && data.preview === true) {
    const scenario=data.previewCase===undefined?'standard':data.previewCase;
    if(!isAnnouncementPreviewCase(scenario))return errorResponse(400,'Invalid artwork preview sample.','INVALID_PREVIEW_CASE');
    const missingAvatar=scenario==='missing-avatar';
    if(missingAvatar&&data.previewAvatarPng!==undefined)return errorResponse(400,'This sample does not use a profile image.','INVALID_PREVIEW_AVATAR');
    const artwork = parseAnnouncementArtwork(data.artwork);
    const title = typeof data.name === 'string' ? data.name.trim().slice(0, 100) : '';
    if (!artwork) return errorResponse(400, 'Invalid announcement artwork.', 'INVALID_ARTWORK');
    const previewAt=data.previewAt??Date.now();
    if(typeof previewAt!=='number'||!Number.isSafeInteger(previewAt)||previewAt<946684800000||previewAt>=4102444800000) {
      return errorResponse(400,'Invalid preview date.','INVALID_PREVIEW_DATE');
    }
    const provided=data.previewAvatarPng===undefined?undefined:await decodePreviewAvatarPng(data.previewAvatarPng);
    if(provided===null || (provided&&!bannerNeedsAvatar(artwork))) {
      return errorResponse(400,'Invalid preview profile image.','INVALID_PREVIEW_AVATAR');
    }
    try {
      const kind=isBannerEvent(data.kind)?data.kind:'join';
      // Match the browser session avatar, which can be newer than the OAuth login row.
      const appearance=!missingAvatar&&bannerNeedsAvatar(artwork)&&!provided
        ? await fetchDiscordCurrentUser(auth.accessToken,fetcher,1300).catch(()=>null) : null;
      const live=appearance?.id===auth.session.user_id?appearance:null;
      const profile=bannerProfile({displayName:auth.session.global_name??auth.session.username,username:auth.session.username,
        avatarHash:live?live.avatar:auth.session.avatar_hash,discriminator:live&&'discriminator' in live?live.discriminator:undefined});
      const server=authorization.guild.name, rule=title||bannerEvents[kind].title;
      const sample=announcementPreviewSample(scenario,profile);
      const values=bannerVariables({memberId:auth.session.user_id,profile:sample.profile,guildId,guildName:server,kind,title:rule,at:previewAt,
        members:sample.members,boosts:sample.boosts,fallbackName:'Aster Lin'});
      const member=values['member.name'];
      const variables = {member,server,rule,values};
      const images=await loadBannerInputs(env.DB,guildId,artwork,auth.session.user_id,profile,fetcher,missingAvatar?null:provided);
      if(images.missing)return errorResponse(400,'The selected background is unavailable. Choose another image.','INVALID_BACKGROUND');
      const image = await renderAnnouncementArtwork(artwork, {
        ...resolveAnnouncementArtworkText(artwork, variables), variables, ...images, kind, initials:bannerInitials(member),
      });
      return new Response(Uint8Array.from(image.bytes), { headers: { 'Content-Type': image.contentType, 'Cache-Control': 'no-store',
        'X-Intendant-Preview-Avatar':images.avatarMode } });
    } catch {
      return errorResponse(503, 'Could not generate this card preview.', 'ARTWORK_UNAVAILABLE');
    }
  }

  if (request.method === 'POST' && data.testSend === true) {
    const userId=auth.session.user_id;
    const action=data.testAction??'send';
    if(action!=='send'&&action!=='replace'&&action!=='delete') return errorResponse(400,'Unrecognized test action.','INVALID_TEST_SEND');
    const receipt=action==='send'?null:await readAnnouncementTestReceipt(env.SESSION_SECRET,data.testReceipt,guildId,userId);
    if(action!=='send'&&(!receipt||receipt.kind!==data.kind)) {
      return errorResponse(400,'This test receipt is invalid or expired. Use the Discord link to manage the message.','INVALID_TEST_RECEIPT');
    }
    if(action==='delete'&&receipt) {
      const live=await fetchDiscordGuildLiveContext(env,guildId,userId,authorization.guild,fetcher);
      if(live.guild?.owner_id!==userId||!live.channels?.some(c=>c.id===receipt.channelId&&(c.type===0||c.type===5))) {
        return errorResponse(403,'The test channel is no longer accessible in this server.','TEST_DESTINATION_DENIED');
      }
      const removed=await deleteDiscordBotMessage(env,{targetChannelOrThreadId:receipt.channelId,messageId:receipt.messageId},fetcher);
      return removed.ok ? jsonResponse({deleted:true}) : errorResponse(removed.status,removed.error,'TEST_DELETE_FAILED');
    }
    const kind = data.kind;
    const destination = receipt?.channelId??data.testChannelId;
    const rawNonce = data.nonce ?? (receipt ? 'legacy-replace' : null);
    if (!isBannerEvent(kind) || typeof destination !== 'string' || !isValidSnowflake(destination) ||
        (receipt && data.testChannelId!==destination) ||
        (typeof rawNonce!=='string'||(!/^[a-f0-9]{24}$/.test(rawNonce) && !(receipt && rawNonce==='legacy-replace')))) {
      return errorResponse(400, 'Choose a test channel and announcement.', 'INVALID_TEST_SEND');
    }
    const scope={guildId,userId,channelId:destination,kind};
    const nonce=await announcementTestNonce(env.SESSION_SECRET,scope,receipt ? rawNonce+':replace:'+receipt.messageId : rawNonce);
    if(!nonce) return errorResponse(503,'Test message signing is unavailable.','TEST_SIGNING_UNAVAILABLE');
    const message = parseAnnouncementMessage(data.message);
    const artwork = data.artwork == null ? null : parseAnnouncementArtwork(data.artwork);
    if (!message || (data.artwork != null && !artwork)) {
      return errorResponse(400, 'Correct the message or banner before testing.', 'INVALID_TEST_MESSAGE');
    }
    if(renderedTestArtwork&&(!artwork||!isAnnouncementTestWebp(renderedTestArtwork,artwork.width,artwork.height))) {
      return errorResponse(400,'The test banner does not match the selected WebP size.','INVALID_TEST_ARTWORK');
    }
    const format=message.mode==='components_v2'?'v2':'classic';
    const live = await fetchDiscordGuildLiveContext(env, guildId, auth.session.user_id, authorization.guild, fetcher);
    const channel = live.channels?.find(c => c.id === destination && (c.type === 0 || c.type === 5));
    if (!channel || !live.guild || live.guild.owner_id !== auth.session.user_id ||
        (kind === 'ban' && !explicitlyHidesChannelFromEveryone(channel, guildId))) {
      return errorResponse(403, 'Choose an accessible test channel in this server.', 'TEST_DESTINATION_DENIED');
    }
    const access = computeBotChannelCapabilities({channel, guild:live.guild, botMember:live.botMember});
    if (artwork && access.canSend && !access.canAttach) {
      return errorResponse(403, 'Intendant needs Attach Files in that test channel to include the banner.', 'TEST_DESTINATION_DENIED');
    }
    if (!access.canSend) {
      return errorResponse(403, 'Intendant cannot send this test to that channel.', 'TEST_DESTINATION_DENIED');
    }
    const profile = bannerProfile({ displayName: auth.session.global_name ?? auth.session.username,
      username: auth.session.username, avatarHash: auth.session.avatar_hash });
    const server = live.guild.name;
    const rule = bannerEvents[kind].title;
    const at = Date.now();
    const values = { ...bannerVariables({ memberId: auth.session.user_id, profile, guildId, guildName: server,
      kind, title: rule, at, members: 125, boosts: 8 }), 'timestamp.iso': new Date(at).toISOString() };
    const rendered = validateAnnouncementMessage(message, values, Boolean(artwork));
    const issue = announcementComposerIssue(rendered, Boolean(artwork));
    if (issue) return errorResponse(400, issue, 'INVALID_TEST_MESSAGE');
    const test=announcementTestPayload(kind,rendered,artwork);
    if (test.issue) return errorResponse(400,test.issue,'TEST_LABEL_TOO_LARGE');
    if (announcementPayloadUsesEmbeds(test.payload) && !access.canEmbed) {
      return errorResponse(403, 'Intendant needs Embed Links in that test channel for this message or banner.', 'TEST_DESTINATION_DENIED');
    }
    let attachment: Awaited<ReturnType<typeof renderAnnouncementArtwork>> | undefined;
    if (renderedTestArtwork) {
      if(!await savedBannerAssetsExist(env.DB,guildId,artwork))return errorResponse(400,'The test banner background is unavailable.','INVALID_BACKGROUND');
      attachment={filename:test.filename,contentType:'image/webp',bytes:renderedTestArtwork};
    } else if (artwork) {
      try {
        const variables = { member: values['member.name'], server, rule, values };
        const images = await loadBannerInputs(env.DB, guildId, artwork, auth.session.user_id, profile, fetcher);
        if (images.missing) return errorResponse(400, 'The test banner background is unavailable.', 'INVALID_BACKGROUND');
        attachment = await renderAnnouncementArtwork(artwork, {
          ...resolveAnnouncementArtworkText(artwork, variables), variables, ...images, kind,
          initials: bannerInitials(values['member.name']),
        });
        attachment={...attachment,filename:test.filename};
      } catch {
        return errorResponse(503, 'The banner could not be rendered. Try Render exact to check the banner, or turn off Attach a generated banner and test the message by itself.', 'ARTWORK_UNAVAILABLE');
      }
    }
    const options={targetChannelOrThreadId:destination,allowedRoleIds:[],attachments:attachment?[attachment]:undefined};
    const sent=await createDiscordBotMessage(env,{...options,payload:{...test.payload,nonce,enforce_nonce:true}},fetcher);
    if (!sent.ok) return errorResponse(sent.statusCode, sent.kind === 'ambiguous'
      ? 'Discord did not confirm the test. Check the channel before retrying.' : sent.error, sent.errorCode);
    if (!isValidSnowflake(sent.messageId) || sent.channelId !== destination || (receipt && sent.messageId===receipt.messageId)) {
      return errorResponse(502, 'Discord did not confirm the test destination. Check the channel before retrying.', 'TEST_UNCONFIRMED');
    }
    const lease=await signAnnouncementTestReceipt(env.SESSION_SECRET,{...scope,messageId:sent.messageId,format});
    const channelUrl='https://discord.com/channels/'+guildId+'/'+destination+'/';
    let previousMessageUrl:string|undefined;
    if(receipt) {
      const removed=await deleteDiscordBotMessage(env,{targetChannelOrThreadId:destination,messageId:receipt.messageId},fetcher);
      if(!removed.ok) previousMessageUrl=channelUrl+receipt.messageId;
    }
    return jsonResponse({ messageUrl:channelUrl+sent.messageId, testReceipt:lease, previousMessageUrl });
  }

  if(data.previewAvatarPng!==undefined)return errorResponse(400,'A preview profile image cannot be saved.','INVALID_PREVIEW_AVATAR');
  const editing = request.method === 'PATCH';
  const ruleId = typeof data.id === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(data.id) ? data.id : null;
  if (editing && (!ruleId || typeof data.enabled !== 'boolean')) {
    return errorResponse(400, 'Choose an announcement to update.', 'INVALID_RULE');
  }
  if(editing && data.toggleOnly===true && data.enabled===true){
    const saved=await env.DB.prepare('SELECT kind,channel_id,artwork_json FROM announcement_rules WHERE guild_id=? AND id=?')
      .bind(guildId,ruleId).first<{kind:string;channel_id:string;artwork_json:string|null}>();
    if(!saved)return errorResponse(404,'Set up your announcement before enabling it.','RULE_NOT_FOUND');
    const live=await fetchDiscordGuildLiveContext(env,guildId,auth.session.user_id,authorization.guild,fetcher);
    const channel=live.channels?.find(c=>c.id===saved.channel_id&&(c.type===0||c.type===5));
    if(!channel||!live.guild||live.guild.owner_id!==auth.session.user_id||
        (saved.kind==='ban'&&!explicitlyHidesChannelFromEveryone(channel,guildId)))return errorResponse(403,'Choose an accessible destination first.','DESTINATION_DENIED');
    const access=computeBotChannelCapabilities({channel,guild:live.guild,botMember:live.botMember});
    if(!access.canSend||(saved.artwork_json&&!access.canAttach))return errorResponse(403,'Intendant cannot deliver to this channel.','DESTINATION_DENIED');
    const enable=env.DB.prepare('UPDATE announcement_rules SET enabled=1,published_by=? WHERE guild_id=? AND id=?').bind(auth.session.user_id,guildId,ruleId);
    if (isBannerEvent(saved.kind) && ruleId === defaultBannerRuleId(saved.kind)) {
      await writeAnnouncementSettings(env.DB,[enable],{guildId,ruleId,at:Date.now()});
      await activateExternalAnnouncementIntake(env, guildId);
    } else await enable.run();
    return new Response(null,{status:204});
  }
  if (editing && data.enabled === false && (data.toggleOnly===true || !data.kind)) {
    const canonical=Object.keys(bannerEvents).some(kind=>ruleId===defaultBannerRuleId(kind as keyof typeof bannerEvents));
    const [result] = await writeAnnouncementSettings(env.DB,[
      env.DB.prepare('UPDATE announcement_rules SET enabled = 0 WHERE guild_id = ? AND id = ?').bind(guildId, ruleId),
      env.DB.prepare(`UPDATE announcement_deliveries SET status = 'cancelled', error_code = 'RULE_DISABLED'
        WHERE guild_id = ? AND rule_id = ? AND status = 'pending' AND changes() = 1`).bind(guildId, ruleId),
    ],canonical && ruleId ? {guildId,ruleId,at:Date.now()} : undefined);
    return result.meta.changes === 1 ? new Response(null, { status: 204 }) : errorResponse(404, 'Announcement settings not found.', 'RULE_NOT_FOUND');
  }

  const { kind, channelId } = data;
  const inline=typeof data.inlineMessage==='string'?data.inlineMessage.trim():null;
  if(inline!==null && inline.length>2000)return errorResponse(400,'Discord messages must be 2,000 characters or fewer.','INVALID_ANNOUNCEMENT_MESSAGE');
  const message = data.message === undefined ? (inline === null ? null : {mode:'plain' as const,draft:bannerPlainDraft(inline)}) : parseAnnouncementMessage(data.message);
  if (data.message!==undefined && (!message || JSON.stringify(message.draft).length>60_000 || (!editing && data.defaultEvent!==true))) {
    return errorResponse(400,'Choose a supported announcement message format.','INVALID_ANNOUNCEMENT_MESSAGE');
  }
  const templateId=message?bannerInlineTemplateId(guildId):data.templateId;
  const revisionId=message?crypto.randomUUID():data.revisionId;
  const artwork = data.artwork == null ? null : parseAnnouncementArtwork(data.artwork);
  const disabledArtwork = message && !artwork && data.disabledArtwork != null ? parseAnnouncementArtwork(data.disabledArtwork) : null;
  if ((data.artwork != null && !artwork) || (message && !artwork && data.disabledArtwork != null && !disabledArtwork)) {
    return errorResponse(400, 'Invalid announcement artwork.', 'INVALID_ARTWORK');
  }
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  if (!name || name.length > 100 || !isBannerEvent(kind) ||
      typeof channelId !== 'string' || !isValidSnowflake(channelId) || typeof templateId !== 'string' || typeof revisionId !== 'string') {
    return errorResponse(400, 'Choose an announcement type, channel, and message.', 'INVALID_RULE');
  }
  const context = await fetchDiscordGuildLiveContext(env, guildId, auth.session.user_id, authorization.guild, fetcher);
  if (!context.guild || !context.channels) return errorResponse(503, 'Could not verify the Discord destination.', 'DISCORD_UNAVAILABLE');
  const channel = context.channels.find((item) => item.id === channelId && (item.type === 0 || item.type === 5));
  const access=channel?computeBotChannelCapabilities({channel,guild:context.guild,botMember:context.botMember}):null;
  if (context.guild.owner_id !== auth.session.user_id || !channel || !access?.canSend) {
    return errorResponse(403, 'The owner must select a channel Intendant can post in.', 'DESTINATION_DENIED');
  }
  if (kind === 'ban' && !explicitlyHidesChannelFromEveryone(channel, guildId)) {
    return errorResponse(400, 'Choose a moderation channel that explicitly denies View Channel to @everyone.', 'PRIVATE_CHANNEL_REQUIRED');
  }

  if(!await savedBannerAssetsExist(env.DB,guildId,artwork))return errorResponse(400,'Choose uploaded images from this server.','INVALID_BACKGROUND');
  if(editing && ruleId && (ruleId.startsWith('announcement-') || data.message!==undefined) && ruleId!==defaultBannerRuleId(kind)){
    return errorResponse(400,'Choose the matching announcement type.','INVALID_RULE');
  }
  const bundle = message ? null : await getGuildTemplateAndRevision(env.DB, guildId, templateId, revisionId);
  if (!message && (!bundle?.revision || bundle.template.archivedAt)) return errorResponse(404, 'Published message revision not found.', 'REVISION_NOT_FOUND');
  const values = bannerVariables({memberId:'100000000000000001',profile:{displayName:'Aster Lin',username:'aster'},guildId,
    guildName:context.guild.name,kind,title:name,at:Date.now(),members:125,boosts:8});
  const validation = message ? validateAnnouncementMessage(message,values,Boolean(artwork)) : validateAndRenderEmbedDraft({
    messageMode: bundle!.revision!.messageMode, draft: bundle!.revision!.payload, senderMode:'bot', variables:values,
  });
  const issue = message ? announcementComposerIssue(validation,Boolean(artwork)) : announcementMessageIssue(validation,Boolean(artwork));
  if (issue) return errorResponse(400, validation.errors[0]?.message ?? issue, 'INVALID_ANNOUNCEMENT_MESSAGE');
  if ((validation.stats.embedCount || artwork?.placement==='embed') && !access.canEmbed) {
    return errorResponse(403,'Intendant cannot embed links in this channel.','EMBED_DENIED');
  }
  if (artwork && !access.canAttach) {
    return errorResponse(403, 'Intendant cannot attach files in this channel.', 'ATTACHMENT_DENIED');
  }
  const now = Date.now();
  await ensureGuildParentRow(env.DB, guildId, context.guild.name, context.guild.icon ?? null, new Date(now).toISOString());
  const inlineStatements:D1PreparedStatement[]=[];
  if(message) {
    const at=new Date(now).toISOString(),owner=auth.session.user_id,payload=JSON.stringify(activeAnnouncementDraft(message));
    const mode = message.mode === 'components_v2' ? 'components_v2' : 'classic';
    inlineStatements.push(env.DB.prepare(`INSERT OR IGNORE INTO embed_templates
      (id,guild_id,name,category,message_mode,draft_payload_json,draft_sample_vars_json,created_by_user_id,updated_by_user_id,created_at,updated_at)
      VALUES (?,?,'Announcement messages','announcement','classic','{}','{}',?,?,?,?)`).bind(templateId,guildId,owner,owner,at,at));
    inlineStatements.push(env.DB.prepare(`INSERT INTO embed_template_revisions
      (id,guild_id,template_id,version,message_mode,payload_json,sample_vars_json,created_by_user_id,created_at)
      SELECT ?,?,?,COALESCE(MAX(version),0)+1,?,?,?,?,? FROM embed_template_revisions WHERE template_id=? AND guild_id=?`)
      .bind(revisionId,guildId,templateId,mode,payload,JSON.stringify({__announcementMode:message.mode,...(disabledArtwork ? {__disabledArtwork:disabledArtwork} : {})}),owner,at,templateId,guildId));
  }
  const dmEnabled = Number(data.dmEnabled === true && (kind === 'join' || kind === 'ban'));
  if (editing) {
    const nextEnabled = data.message!==undefined ? data.enabled===true : data.keepDisabled!==true;
    const results = await writeAnnouncementSettings(env.DB,[...inlineStatements,
      env.DB.prepare(`UPDATE announcement_rules SET name = ?, kind = ?, enabled = ?,
        wait_for_screening = ?, dm_enabled = ?, channel_id = ?, template_id = ?, revision_id = ?, published_by = ?, published_at = ?, artwork_json = ?
        WHERE guild_id = ? AND id = ?`)
        .bind(name, kind,Number(nextEnabled), Number(data.waitForScreening !== false), dmEnabled, channelId, templateId, revisionId,
          auth.session.user_id, now, artwork ? JSON.stringify(artwork) : null, guildId, ruleId),
      env.DB.prepare(`UPDATE announcement_deliveries SET status = 'cancelled', error_code = 'RULE_UPDATED'
        WHERE guild_id = ? AND rule_id = ? AND status = 'pending' AND changes() = 1`).bind(guildId, ruleId),
    ],ruleId===defaultBannerRuleId(kind) ? {guildId,ruleId,at:now,revisionId} : undefined);
    if (results[inlineStatements.length].meta.changes !== 1) return errorResponse(404, 'Announcement settings not found.', 'RULE_NOT_FOUND');
    if (nextEnabled && ruleId === defaultBannerRuleId(kind)) {
      await activateExternalAnnouncementIntake(env, guildId);
    }
    return jsonResponse({ id: ruleId });
  }
  const id = data.defaultEvent===true ? defaultBannerRuleId(kind) : crypto.randomUUID();
  if(data.defaultEvent===true && await env.DB.prepare('SELECT id FROM announcement_rules WHERE guild_id=? AND id=?').bind(guildId,id).first()){
    return errorResponse(409,'This event is already configured. Reopen it to edit.','ALREADY_CONFIGURED');
  }
  await writeAnnouncementSettings(env.DB,[...inlineStatements,env.DB.prepare(`INSERT INTO announcement_rules
    (guild_id, id, name, kind, enabled, wait_for_screening, dm_enabled, channel_id, template_id, revision_id, published_by, published_at, artwork_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(guildId, id, name, kind, Number(data.enabled === true), Number(data.waitForScreening !== false), dmEnabled, channelId,
      templateId, revisionId, auth.session.user_id, now, artwork ? JSON.stringify(artwork) : null)],
    id===defaultBannerRuleId(kind) ? {guildId,ruleId:id,at:now,revisionId} : undefined);
  if (data.enabled === true && id === defaultBannerRuleId(kind)) {
    await activateExternalAnnouncementIntake(env, guildId);
  }
  return jsonResponse({ id }, { status: 201 });
}

function parsePageOffset(input: string | null): number | null {
  if (input === null) return 0;
  if (!/^\d+$/.test(input)) return null;
  const value = Number(input);
  return Number.isSafeInteger(value) ? value : null;
}
