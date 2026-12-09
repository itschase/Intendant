// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useState } from 'react';
import { AnnouncementLayoutTransfer } from '../src/components/AnnouncementLayoutTransfer';
import { reviewClassicV2Conversion } from '../shared/announcement-classic-v2';
import { announcementImageToken, defaultAnnouncementMessage, type AnnouncementMessage } from '../shared/announcement-message';

afterEach(cleanup);

function classic() {
  const message=defaultAnnouncementMessage('join');
  message.mode='classic';
  message.draft.content='Message before the embed';
  message.draft.embeds=[{id:'embed',title:'Welcome',description:'Read the guide.',url:'https://example.com/guide',
    colorHex:'#123456',thumbnailUrl:'https://example.com/thumbnail.webp',imageUrl:announcementImageToken,
    fields:[{id:'field',name:'Field',value:'Details',inline:true}],footerText:'Footer'}];
  message.draft.linkButtons=[{id:'button',url:'https://example.com/',label:'Open'}];
  return message;
}

it('maps message, header, layout accents, native link buttons and generated banner without mutating Classic data',()=>{
  const source=classic();
  const converted=reviewClassicV2Conversion(source,{},true);
  expect(converted.errors).toEqual([]);
  expect(converted.warnings).toEqual(expect.arrayContaining(['Embed 1: inline fields become stacked text.','Embed 1: author and title links become buttons.']));
  expect(converted.draft?.draft.embeds).toEqual(source.draft.embeds);
  expect(converted.draft?.draft.componentsV2).toMatchObject([
    {type:'text_display',content:'Message before the embed'},
    {type:'container',accentColorHex:'#123456',blocks:[
      {type:'section',texts:['## Welcome','Read the guide.'],accessory:{type:'thumbnail',url:'https://example.com/thumbnail.webp'}},
      {type:'action_row',buttons:[{label:'Open title link',url:'https://example.com/guide'}]},
      {type:'text_display',content:'**Field**\nDetails'},
      {type:'media_gallery',items:[{url:announcementImageToken}]},
      {type:'text_display',content:'-# Footer'},
    ]},
    {type:'action_row',buttons:[{label:'Open',url:'https://example.com/'}]},
  ]);
});

it('blocks Discord limit overflow and unsupported attachments, timing and author/footer metadata rather than dropping them',()=>{
  const source=classic();
  source.draft.embeds[0].authorIconUrl='https://example.com/icon.webp';
  source.draft.embeds[0].timestampMode='event';
  source.draft.embeds[0].fields[0].missingBehavior='hide_field';
  source.draft.attachments=[{mediaAssetId:'old-image',filename:'old.webp'}];
  source.draft.embeds[0].description='a'.repeat(3600);
  source.draft.content='b'.repeat(700);
  const review=reviewClassicV2Conversion(source,{},true);
  expect(review.draft).toBeUndefined();
  expect(review.errors).toEqual(expect.arrayContaining([
    expect.stringMatching(/icons have no matching/),expect.stringMatching(/timestamps do not convert/),expect.stringMatching(/conditional fields/),
    expect.stringMatching(/legacy attachments/),expect.stringMatching(/cannot exceed 4000/),
  ]));
});

function Harness({initial}:{initial:AnnouncementMessage}) {
  const [message,setMessage]=useState(initial);
  return <><output data-testid="draft">{message.mode}</output><AnnouncementLayoutTransfer guildId="100000000000000001"
    value={message} onApply={setMessage} hasArtwork variables={{}} channels={[]} assets={[]}/></>;
}

it('previews before apply, requires accepting approximation, and restores the exact unsaved draft',()=>{
  render(<Harness initial={classic()}/>);
  fireEvent.click(screen.getByText('Import or export layout'));
  fireEvent.click(screen.getByRole('button',{name:'Review Classic to V2'}));
  expect(screen.getByTestId('draft')).toHaveTextContent('classic');
  expect(screen.getByText('Message before the embed')).toBeVisible();
  const apply=screen.getByRole('button',{name:'Apply V2 to draft'});
  expect(apply).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox',{name:'Accept these layout changes'}));
  fireEvent.click(apply);
  expect(screen.getByTestId('draft')).toHaveTextContent('components_v2');
  fireEvent.click(screen.getByRole('button',{name:'Undo conversion'}));
  expect(screen.getByTestId('draft')).toHaveTextContent('classic');
});
