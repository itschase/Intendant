// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AnnouncementLayoutTransfer } from '../src/components/AnnouncementLayoutTransfer';
import { emptyLayoutMappings, exportAnnouncementLayout, reviewAnnouncementLayout } from '../shared/announcement-layout';
import { announcementImageToken, defaultAnnouncementMessage, type AnnouncementMessage } from '../shared/announcement-message';

const first='100000000000000001',second='100000000000000002',sourceChannel='100000000000000005',targetChannel='100000000000000006';
const sourceImage='https://intendant.example/api/media/public/example-source/redact-this-token';
const targetImage='https://intendant.example/api/media/public/target-image/target-token';
const channels=[{id:targetChannel,name:'new-home'}];
const assets=[{id:'target-image',name:'Server logo',discordFetchUrl:targetImage,previewUrl:targetImage}];

afterEach(cleanup);

function design():AnnouncementMessage {
  const base=defaultAnnouncementMessage('join');
  base.mode='components_v2';
  base.draft.componentsV2=[{id:'box',type:'container',blocks:[
    {id:'gallery',type:'media_gallery',items:[{id:'item',url:sourceImage}]},
    {id:'row',type:'action_row',buttons:[{id:'button',label:'Start',url:'https://discord.com/channels/'+first+'/'+sourceChannel}]},
  ]}];
  return base;
}

it('redacts tokenized current-server assets in exports and requires valid image/channel mappings including nested blocks',()=>{
  const raw=exportAnnouncementLayout(design(),first);
  expect(raw).not.toContain('redact-this-token');
  expect(raw).toContain('intendant-media:example-source');
  expect(reviewAnnouncementLayout(raw,second,channels,assets,emptyLayoutMappings,{},false)).toMatchObject({
    references:[{type:'media',id:'example-source'},{type:'channel',id:sourceChannel}],issue:expect.stringContaining('Choose replacements'),
  });
  const result=reviewAnnouncementLayout(raw,second,channels,assets,{
    ...emptyLayoutMappings, channels:{[sourceChannel]:targetChannel}, media:{'example-source':'target-image'},
  },{},false);
  expect(result.issue).toBeUndefined();
  const applied=JSON.stringify(result.draft);
  expect(applied).toContain(targetImage);
  expect(applied).toContain('https://discord.com/channels/'+second+'/'+targetChannel);
  expect(applied).not.toContain(sourceChannel);
  expect(applied).not.toContain('redact-this-token');
});

it('preserves the generated-banner token and validates it against the destination event settings',()=>{
  const source=design();
  source.draft.componentsV2=[{id:'gallery',type:'media_gallery',items:[{id:'item',url:announcementImageToken}]}];
  const raw=exportAnnouncementLayout(source,first);
  expect(reviewAnnouncementLayout(raw,second,channels,assets,emptyLayoutMappings,{},false).issue).toMatch(/generated banner/);
  expect(reviewAnnouncementLayout(raw,second,channels,assets,emptyLayoutMappings,{},true).draft).toEqual(source);
});

it('does not drop legacy attachments without an explicit opt-in and does not accept other formats',()=>{
  const original=defaultAnnouncementMessage('join');
  original.draft.content='Hi';
  original.draft.attachments=[{mediaAssetId:'legacy',filename:'legacy.png'}];
  const raw=exportAnnouncementLayout(original,first);
  expect(reviewAnnouncementLayout(raw,second,[],[],emptyLayoutMappings,{},false).draft).toBeUndefined();
  expect(reviewAnnouncementLayout(raw,second,[],[],{...emptyLayoutMappings,dropLegacyAttachments:true},{},false).draft?.draft.attachments).toEqual([]);
  expect(reviewAnnouncementLayout('{"version":2}',second,[],[],emptyLayoutMappings,{},false).issue).toMatch(/version 1/);
});

it('requires an explicit apply after review and never commits or sends',()=>{
  const onApply=vi.fn();
  const message=defaultAnnouncementMessage('join');
  message.draft.content='Imported example';
  render(<AnnouncementLayoutTransfer guildId={second} value={defaultAnnouncementMessage('leave')} channels={channels} assets={assets}
    variables={{}} hasArtwork={false} onApply={onApply}/>);
  fireEvent.click(screen.getByText('Import or export layout'));
  fireEvent.change(screen.getByRole('textbox',{name:'Paste layout JSON'}),{target:{value:exportAnnouncementLayout(message,first)}});
  fireEvent.click(screen.getByRole('button',{name:'Review import'}));
  expect(screen.getByText('Imported example')).toBeVisible();
  expect(onApply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Apply to message draft'}));
  expect(onApply).toHaveBeenCalledExactlyOnceWith(message);
  expect(screen.getByRole('status')).toHaveTextContent('Nothing was sent');
});
