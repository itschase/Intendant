import { describe, expect, it } from 'vitest';
import {
  announcementComposerIssue, announcementComposerPayload, announcementImageToken, announcementMessageFromRevision,
  defaultAnnouncementMessage, parseAnnouncementMessage, previewAnnouncementMessage, validateAnnouncementMessage,
  type AnnouncementMessage,
} from '../shared/announcement-message';

const variables = {
  'member.name':'Aster {{server.name}} @everyone',
  'member.mention':'<@100000000000000002>',
  'server.name':'Operations',
  'server.members':'',
  'timestamp.iso':'2026-12-06T01:02:03.000Z',
};

describe('inline announcement messages', () => {
  it('renders aliases and a non-notifying verified member mention, without recursively expanding profile text',()=>{
    const d=defaultAnnouncementMessage('join');
    d.draft.content='Hi {user}; your name is {member.name} in {{server.name}}.';
    const result=validateAnnouncementMessage(d,variables,false);
    expect(result.valid).toBe(true);
    expect(result.rendered.content).toBe('Hi <@100000000000000002>; your name is Aster ｛｛server.name｝｝ @\u200beveryone in Operations.');
  });
  it('supports Classic authoring, fallback fields, exact event timestamps, and an in-embed banner',()=>{
    const d:AnnouncementMessage={...defaultAnnouncementMessage('join'),mode:'classic'};
    d.draft.embeds.push({id:'greeting',title:'Hi {member.name}',fields:[
      {id:'counter',name:'Count',value:'{membercount}',inline:true,missingBehavior:'hide_field'},
      {id:'counter-fallback',name:'Counter fallback',value:'{membercount}',inline:true,missingBehavior:'fallback',fallback:'Not available'},
    ],imageUrl:announcementImageToken,timestampMode:'event'});
    const result=validateAnnouncementMessage(d,variables,true);
    expect(announcementComposerIssue(result,true)).toBeNull();
    expect(result.rendered.embeds[0].fields.map(field=>field.value)).toEqual(['Not available']);
    expect(announcementComposerPayload(result,'welcome-card.webp','below')).toMatchObject({embeds:[{
      image:{url:'attachment://welcome-card.webp'},timestamp:'2026-12-06T01:02:03.000Z',
    }]});
    expect(previewAnnouncementMessage(result,'blob:test').rendered.embeds[0].imageUrl).toBe('blob:test');
    expect(announcementComposerIssue(validateAnnouncementMessage(d,variables,false),false)).toMatch(/turn on/i);
  });
  it('places the generated artwork in the chosen nested V2 gallery, not twice',()=>{
    const d:AnnouncementMessage={...defaultAnnouncementMessage('boost'),mode:'components_v2'};
    d.draft.componentsV2=[{id:'container',type:'container',blocks:[
      {id:'intro',type:'text_display',content:'Thanks {user.mention}!'},
      {id:'gallery',type:'media_gallery',items:[{id:'img',url:announcementImageToken}]},
    ]}];
    const result=validateAnnouncementMessage(d,variables,true);
    expect(announcementComposerIssue(result,true)).toBeNull();
    expect(announcementComposerPayload(result,'boost-card.png','above')).toEqual({flags:32768,components:[{
      type:17,components:[{type:10,content:'Thanks <@100000000000000002>!'},
        {type:12,items:[{media:{url:'attachment://boost-card.png'},description:undefined,spoiler:false}]}],
      accent_color:undefined,spoiler:false,
    }]});
  });
  it('rejects unsupported structures before the shared renderer and hydrates older drafts',()=>{
    const d=defaultAnnouncementMessage('leave');
    expect(announcementMessageFromRevision('classic',d.draft)).toEqual(d);
    expect(parseAnnouncementMessage({mode:'components_v2',draft:{...d.draft,componentsV2:[{type:'container',id:'c',blocks:[{type:'container',id:'nested',blocks:[]}]}]}})).toBeNull();
    expect(parseAnnouncementMessage({mode:'classic',draft:{...d.draft,embeds:[{id:'invalid',title:33,fields:[]}]}})).toBeNull();
    const c:AnnouncementMessage={...d,mode:'components_v2'};
    c.draft.componentsV2=[{id:'missing',type:'section',texts:['Section'],accessory:{type:'thumbnail',url:''}}];
    expect(announcementComposerIssue(validateAnnouncementMessage(c,variables,true),true)).toMatch(/needs an image/i);
  });
});
