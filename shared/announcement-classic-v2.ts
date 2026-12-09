import { announcementComposerIssue, validateAnnouncementMessage, type AnnouncementMessage } from './announcement-message';
import { parseColorHexToInt, type EmbedValidationResult } from './embed-validation';
import type { ComponentsV2Block } from './types';

type Conversion={draft?:AnnouncementMessage;validation?:EmbedValidationResult;warnings:string[];errors:string[]};

export function reviewClassicV2Conversion(message:AnnouncementMessage,variables:Record<string,string>,hasArtwork:boolean):Conversion {
  const warnings:string[]=[];
  const errors:string[]=[];
  if(message.mode!=='classic')return {warnings,errors:['Choose Classic embed before converting.']};
  const classic=message.draft;
  const original=announcementComposerIssue(validateAnnouncementMessage(message,variables,hasArtwork),hasArtwork);
  if(original)errors.push(original);
  if(classic.attachments.length)errors.push('Remove legacy attachments or add them to an image block first. An attached file is not automatically converted.');
  if(classic.suppressEmbeds)warnings.push('Components V2 does not use the Classic suppress link previews setting.');
  if(classic.componentsV2.length)warnings.push('This replaces the existing Components V2 draft. You can restore it until you edit the conversion.');
  const blocks:ComponentsV2Block[]=[];
  const uid=(()=>{let index=0;return ()=> 'converted-'+ (++index);})();
  const text=(content:string):ComponentsV2Block=>({id:uid(),type:'text_display',content});
  const gallery=(url:string):ComponentsV2Block=>({id:uid(),type:'media_gallery',items:[{id:uid(),url}]});
  if(classic.content.trim())blocks.push(text(classic.content));
  classic.embeds.forEach((embed,index)=>{
    const prefix='Embed '+(index+1)+': ';
    const inside:ComponentsV2Block[]=[];
    const intro:string[]=[];
    if(embed.authorName?.trim())intro.push(embed.authorName);
    if(embed.title?.trim())intro.push('## '+embed.title);
    if(embed.description?.trim())intro.push(embed.description);
    if(embed.thumbnailUrl?.trim()) {
      if(intro.length)inside.push({id:uid(),type:'section',texts:intro,accessory:{type:'thumbnail',url:embed.thumbnailUrl}});
      else {
        inside.push(gallery(embed.thumbnailUrl));
        warnings.push(prefix+'thumbnail becomes a gallery image because there is no text beside it.');
      }
    } else inside.push(...intro.map(text));
    const headerButtons=[...(embed.authorUrl?.trim()?[{id:uid(),label:'Open author link',url:embed.authorUrl}]:[]),
      ...(embed.url?.trim()?[{id:uid(),label:'Open title link',url:embed.url}]:[])];
    if(headerButtons.length) {
      inside.push({id:uid(),type:'action_row',buttons:headerButtons});
      warnings.push(prefix+'author and title links become buttons.');
    }
    if(embed.authorIconUrl?.trim()||embed.footerIconUrl?.trim())errors.push(prefix+'author/footer icons have no matching V2 slot. Move them to a gallery or remove them first.');
    if(embed.timestampMode && embed.timestampMode!=='none')errors.push(prefix+'Classic timestamps do not convert automatically. Use an explicit Discord timestamp in text or disable the timestamp first.');
    if(embed.fields.some(field=>field.inline))warnings.push(prefix+'inline fields become stacked text.');
    for(const field of embed.fields) {
      if(field.missingBehavior)errors.push(prefix+'conditional fields cannot preserve their behavior. Replace the conditional field with ordinary text first.');
      inside.push(text('**'+field.name+'**\n'+field.value));
    }
    if(embed.imageUrl?.trim())inside.push(gallery(embed.imageUrl));
    if(embed.footerText?.trim()) {
      inside.push(text('-# '+embed.footerText));
      warnings.push(prefix+'footer becomes small text.');
    }
    if(embed.colorHex?.trim()&&parseColorHexToInt(embed.colorHex)===null)errors.push(prefix+'fix the accent color before converting.');
    if(inside.length)blocks.push({id:uid(),type:'container',...(embed.colorHex?.trim()&&parseColorHexToInt(embed.colorHex)!==null?{accentColorHex:embed.colorHex}:{}),blocks:inside});
    else if(embed.colorHex?.trim())errors.push(prefix+'an accent-only embed has no equivalent layout.');
  });
  if(classic.linkButtons.some(button=>button.action))errors.push('A special button action cannot be converted automatically. Use a normal link button first.');
  if(classic.linkButtons.length)blocks.push({id:uid(),type:'action_row',buttons:classic.linkButtons.map(button=>({...button,id:uid()}))});
  if(!blocks.length)errors.push('Add message text, a supported embed, or a link button before converting.');
  // The existing Classic fields remain intact as the inactive draft so switching formats is reversible.
  const draft:AnnouncementMessage={mode:'components_v2',draft:{...structuredClone(classic),componentsV2:blocks}};
  const validation=validateAnnouncementMessage(draft,variables,hasArtwork);
  const issue=announcementComposerIssue(validation,hasArtwork);
  if(issue)errors.push(issue);
  errors.push(...validation.errors.map(error=>error.message));
  return errors.length?{warnings,errors:[...new Set(errors)]}:{draft,validation,warnings,errors};
}
