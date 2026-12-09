import { Fragment, useState, type ComponentProps, type ReactNode } from 'react';
import {
  IconAlertCircle as AlertCircle,
  IconAlertTriangle as AlertTriangle,
  IconExternalLink as ExternalLink,
  IconFile as FileIcon,
  IconDeviceDesktop as Monitor,
  IconDeviceMobile as Smartphone,
  IconPencil as Pencil,
} from '@tabler/icons-react';
import type {
  ComponentsV2Block,
  EmbedMessageMode,
  GuildMediaAsset,
} from '../../shared/types';
import {
  DISCORD_LIMITS,
  parseColorHexToInt,
  type EmbedValidationResult,
} from '../../shared/embed-validation';
import type { StudioPreviewControls } from '@/components/StudioPreviewEditor';
import type { WrapAnnouncementBlock } from './AnnouncementPreviewReorder';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

function previewInlineFormatting(text: string) {
  const markup = /(`[^`\n]+`|\*\*[^*\n]+\*\*|~~[^~\n]+~~|\*[^*\n]+\*|_[^_\n]+_)/g;
  return text.split(markup).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith('`')) return <code key={i} className="rounded bg-zinc-800 px-1 text-xs">{part.slice(1, -1)}</code>;
    if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('~~')) return <s key={i}>{part.slice(2, -2)}</s>;
    return <em key={i}>{part.slice(1, -1)}</em>;
  });
}

function previewUrl(raw: string): string | undefined {
  try {
    const url = new URL(raw);
    if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) return url.href;
  } catch { /* Keep invalid or incomplete markup as plain text. */ }
}

const inlineLink = /\[((?:\\.|[^\]\\\n])+)\]\((?:<([^<>\s]+)>|([^()\s]+))\)/g;
const unescapeLinkTitle = (title: string) => title.replace(/\\([\\[\]*_~`|<>])/g, '$1');

function previewInline(text: string, linksInteractive=true) {
  const output: ReactNode[] = [];
  let cursor = 0;
  for (const match of text.matchAll(inlineLink)) {
    const index = match.index;
    const href = previewUrl(match[2] || match[3]);
    if (!href) continue;
    const label = unescapeLinkTitle(match[1]);
    const end = index + match[0].length;
    const bold = index >= cursor + 2 && text.slice(index - 2, index) === '**' && text.slice(end, end + 2) === '**';
    output.push(<Fragment key={'text-' + cursor}>{previewInlineFormatting(text.slice(cursor, bold ? index - 2 : index))}</Fragment>);
    const className='break-words text-sky-300 underline underline-offset-2'+(bold?' font-semibold':'');
    output.push(linksInteractive
      ? <a key={'link-'+index} href={href} target="_blank" rel="noreferrer" className={className}>{label}</a>
      : <span key={'link-'+index} className={className}>{label}</span>);
    cursor = bold ? end + 2 : end;
  }
  output.push(<Fragment key={'text-' + cursor}>{previewInlineFormatting(text.slice(cursor))}</Fragment>);
  return output;
}

function PreviewImage({ className, ...props }: ComponentProps<'img'>) {
  const [failed, setFailed] = useState(false);
  return failed ? null : <img {...props} className={className + ' text-transparent'} onError={() => setFailed(true)} />;
}

function DiscordPreviewText({ text, editing=false }: { text: string; editing?:boolean }) {
  return <div className="min-w-0 whitespace-pre-wrap break-words text-sm leading-relaxed">
    {text.split('\n').map((line, i) => {
      const subtext = /^-#\s+(.+)$/.exec(line);
      if (subtext) return <div key={i} className="text-xs leading-snug text-zinc-400">{previewInline(subtext[1],!editing)}</div>;
      const heading = /^(#{1,3})\s+(.+)$/.exec(line);
      return heading ? (
        <div key={i} role="heading" aria-level={heading[1].length + 2} className="text-base leading-snug font-semibold">
          {previewInline(heading[2],!editing)}
        </div>
      ) : <div key={i}>{line ? previewInline(line,!editing) : <br />}</div>;
    })}
  </div>;
}

export type EmbedPreviewEditTarget = { path: readonly string[]; field: string };
type OpenPreviewField = (target:EmbedPreviewEditTarget)=>void;

function PreviewEdit({open,path,field,label,className='',children}:{open?:OpenPreviewField;path:readonly string[];field:string;label?:string;className?:string;children?:ReactNode}) {
  if(!open)return children;
  return <div className={'group/preview-edit relative min-w-0 rounded-sm '+className}>
    {children}
    <Button type="button" variant="ghost" aria-label={'Edit '+(label??field.toLowerCase())} onClick={()=>open({path,field})}
      className="absolute inset-0 z-[1] h-full min-h-0 w-full cursor-pointer justify-end rounded-sm bg-transparent px-1 hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white">
      <Pencil aria-hidden="true" className="size-3.5 shrink-0 rounded bg-zinc-900 text-zinc-100 opacity-0 group-hover/preview-edit:opacity-100 group-focus-within/preview-edit:opacity-100" />
    </Button>
  </div>;
}

interface EmbedPreviewProps {
  messageMode: EmbedMessageMode;
  validation: EmbedValidationResult;
  senderName: string;
  senderAvatarUrl?: string | null;
  mediaAssets?: GuildMediaAsset[];
  previewWidth: 'desktop' | 'mobile';
  onPreviewWidthChange: (width: 'desktop' | 'mobile') => void;
  socialComposer?: boolean;
  studioEditor?: StudioPreviewControls;
  enableV2PreviewLinks?: boolean;
  onEditField?: OpenPreviewField;
  wrapAnnouncementBlock?: WrapAnnouncementBlock;
  timestampLocale?: string;
  previewSocialRoles?: Array<{ id: string; name: string }>;
}

function resolveDisplayUrl(
  rawUrl: string | undefined,
  mediaAssets: GuildMediaAsset[],
): string | undefined {
  if (!rawUrl) return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('guild_media:')) {
    const assetId = trimmed.slice('guild_media:'.length);
    const hit = mediaAssets.find((a) => a.id === assetId);
    return hit?.previewUrl || hit?.discordFetchUrl;
  }
  const hitByDiscordUrl = mediaAssets.find((a) => a.discordFetchUrl === trimmed);
  return hitByDiscordUrl ? hitByDiscordUrl.previewUrl : trimmed;
}

function formatPreviewTimestamp(iso: string | undefined, locale?: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Date(ms).toLocaleString(locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

type V2BlockPreviewProps = {
  block: ComponentsV2Block;
  mediaAssets: GuildMediaAsset[];
  studioEditor?: StudioPreviewControls;
  enableV2PreviewLinks?: boolean;
  socialComposer?: boolean;
  onEditField?: OpenPreviewField;
  wrapAnnouncementBlock?: WrapAnnouncementBlock;
  parentPath?: readonly string[];
};

function V2BlockPreview(props: V2BlockPreviewProps) {
  const content = <V2BlockContent {...props} />;
  if(props.wrapAnnouncementBlock)return props.wrapAnnouncementBlock([...(props.parentPath??[]),props.block.id],props.block,content);
  return props.studioEditor ? props.studioEditor.wrap(props.block, content) : content;
}

function PreviewV2Link({ label, url, className, editing }: { label: string; url: string; className: string; editing: boolean }) {
  const href = previewUrl(url);
  const content = <><span className="min-w-0 break-words">{label}</span><ExternalLink className="size-3 shrink-0" aria-hidden="true" /></>;
  return href && !editing
    ? <a href={href} target="_blank" rel="noreferrer" className={className}>{content}</a>
    : <span className={className}>{content}</span>;
}

function V2BlockContent({ block, mediaAssets, studioEditor, socialComposer, enableV2PreviewLinks, onEditField, wrapAnnouncementBlock, parentPath = [] }: V2BlockPreviewProps) {
  const path = [...parentPath,block.id];
  if (block.type === 'text_display') {
    return (
      <div className="break-words whitespace-pre-wrap text-sm leading-relaxed text-zinc-100">
        <PreviewEdit open={onEditField} path={path} field="Text display"><DiscordPreviewText text={block.content} editing={Boolean(onEditField)} /></PreviewEdit>
      </div>
    );
  }
  if (block.type === 'separator') {
    return (
      <PreviewEdit open={onEditField} path={path} field="Spacing" label="separator spacing"><div
        className={`${onEditField ? 'min-h-5 content-center' : ''} ${block.spacing === 2 ? 'my-3' : 'my-1.5'} ${
          block.divider ? 'border-t border-zinc-700/80' : 'h-1'
        }`}
      /></PreviewEdit>
    );
  }
  if (block.type === 'media_gallery') {
    const wide = block.items.length === 1;
    return (
      <div className={wide ? "grid gap-2" : "grid gap-2 sm:grid-cols-2"}>
        {block.items.map((item) => {
          const src = resolveDisplayUrl(item.url, mediaAssets);
          return (
            <div
              key={item.id}
              className="overflow-hidden rounded border border-zinc-700 bg-zinc-950"
            >
              <PreviewEdit open={onEditField} path={[...path,item.id]} field="Image URL" label="gallery image">{src ? (
                <PreviewImage
                  key={src}
                  src={src}
                  alt={item.description || ''}
                  className={wide
                    ? "mx-auto block h-auto max-h-80 min-h-8 w-full object-contain"
                    : socialComposer ? "aspect-video w-full object-contain" : "aspect-video w-full object-cover"}
                  draggable={false}
                  referrerPolicy="no-referrer"
                />
              ) : onEditField ? <p className="px-2 py-3 text-xs text-zinc-400">Image not rendered</p> : null}</PreviewEdit>
            </div>
          );
        })}
      </div>
    );
  }
  if (block.type === 'section') {
    const thumbSrc =
      block.accessory?.type === 'thumbnail'
        ? resolveDisplayUrl(block.accessory.url, mediaAssets)
        : undefined;
    const links = /^hub-\d+-post-\d+$/.test(block.id) ? [...block.texts.join('\n').matchAll(inlineLink)] : [];
    const thumbnailHref = links.length === 1 ? previewUrl(links[0][2] || links[0][3]) : undefined;
    const thumbnail = block.accessory?.type === 'thumbnail' && thumbSrc ? (
      <PreviewImage key={thumbSrc} src={thumbSrc} alt={block.accessory.description || ''}
        className="size-16 shrink-0 rounded border border-zinc-700 object-cover" referrerPolicy="no-referrer" />
    ) : null;
    return (
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          {block.texts.map((t, i) => (
            <PreviewEdit key={i} open={onEditField} path={path} field={'Section text '+(i+1)}><DiscordPreviewText text={t} editing={Boolean(onEditField)} /></PreviewEdit>
          ))}
        </div>
        <PreviewEdit open={thumbnail?onEditField:undefined} path={path} field="Thumbnail URL" label="section thumbnail">{thumbnailHref && thumbnail && !onEditField ? (
          <a href={thumbnailHref} aria-label={unescapeLinkTitle(links[0][1])} tabIndex={-1}
            target="_blank" rel="noreferrer" className="shrink-0">{thumbnail}</a>
        ) : thumbnail}</PreviewEdit>
        {block.accessory?.type === 'link_button' ? (
          <PreviewEdit open={onEditField} path={path} field="Button label" label="section button" className="max-w-[55%]">
          <PreviewV2Link label={block.accessory.label} url={block.accessory.url} editing={!enableV2PreviewLinks}
            className={`inline-flex ${onEditField?'max-w-full':'max-w-[55%]'} min-w-0 items-center gap-1 rounded border border-zinc-600 bg-zinc-800 px-2.5 py-1 text-xs font-medium text-zinc-100`} />
          </PreviewEdit>
        ) : null}
      </div>
    );
  }
  if (block.type === 'action_row') {
    return (
      <div className="flex flex-wrap gap-2 pt-1">
        {block.buttons.map((btn) => btn.action === 'creator_directory' ? (
          <span key={btn.id} className="rounded border border-zinc-600 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100">{btn.label}</span>
        ) : (
          <PreviewEdit key={btn.id} open={onEditField} path={[...path,btn.id]} field="Button label" label={'button '+btn.label}>
          <PreviewV2Link label={btn.label} url={btn.url} editing={!enableV2PreviewLinks}
            className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded border border-zinc-600 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100" />
          </PreviewEdit>
        ))}
      </div>
    );
  }
  if (block.type === 'container') {
    const validHex =
      block.accentColorHex && parseColorHexToInt(block.accentColorHex) !== null
        ? block.accentColorHex
        : '#52525b';
    return (
      <div
        className="space-y-2.5 rounded border border-zinc-700 bg-zinc-900/90 p-3"
        style={{ borderLeftWidth: '4px', borderLeftColor: validHex }}
      >
        {onEditField&&<Button type="button" variant="ghost" size="sm" className="h-6 px-1 text-xs text-zinc-200 hover:bg-white/10 hover:text-white" onClick={()=>onEditField({path,field:'Container accent (hex)'})}><Pencil aria-hidden="true" className="size-3.5"/>Edit container</Button>}
        {block.blocks.map((child) => (
          <V2BlockPreview key={child.id} block={child} mediaAssets={mediaAssets} studioEditor={studioEditor} socialComposer={socialComposer} enableV2PreviewLinks={enableV2PreviewLinks} onEditField={onEditField} wrapAnnouncementBlock={wrapAnnouncementBlock} parentPath={path} />
        ))}
      </div>
    );
  }
  return null;
}

export function EmbedPreview({
  messageMode,
  validation,
  senderName,
  senderAvatarUrl,
  mediaAssets = [],
  previewWidth,
  onPreviewWidthChange,
  socialComposer,
  studioEditor,
  enableV2PreviewLinks,
  onEditField,
  wrapAnnouncementBlock,
  timestampLocale,
  previewSocialRoles = [],
}: EmbedPreviewProps) {
  const [cleanPreview, setCleanPreview] = useState(false);
  const editor = cleanPreview ? undefined : studioEditor;
  const { rendered, stats, errors, warnings } = validation;
  const resolvedAvatar = resolveDisplayUrl(senderAvatarUrl ?? undefined, mediaAssets);
  const rolePreview = socialComposer && previewSocialRoles.length > 0 ? (
    <div className="flex min-w-0 flex-wrap gap-1" aria-label="Preview of selected Discord roles">
      {previewSocialRoles.map((role) => <span className="min-w-0 break-words rounded bg-indigo-500/20 px-1 text-sm text-indigo-200" key={role.id}>@{role.name}</span>)}
    </div>
  ) : null;
  const includesIntro = rendered.componentsV2.some((block) => block.id === 'social-intro');

  return (
    <div className="space-y-3">
      {!socialComposer ? <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium text-foreground">Discord preview</p>
          <Badge variant="outline" className="text-xs">
            {messageMode === 'components_v2' ? 'Components V2' : 'Classic embed'}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {studioEditor && rendered.componentsV2.length > 0 && <Button
            type="button"
            variant={cleanPreview ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={cleanPreview}
            onClick={() => setCleanPreview(value => !value)}
          >Clean view</Button>}
          <Button
            type="button"
            variant={previewWidth === 'desktop' ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={previewWidth === 'desktop'}
            onClick={() => onPreviewWidthChange('desktop')}
          >
            <Monitor className="size-3.5" aria-hidden="true" />
            <span>Desktop</span>
          </Button>
          <Button
            type="button"
            variant={previewWidth === 'mobile' ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={previewWidth === 'mobile'}
            onClick={() => onPreviewWidthChange('mobile')}
          >
            <Smartphone className="size-3.5" aria-hidden="true" />
            <span>Mobile</span>
          </Button>
        </div>
      </div> : null}

      {editor && rendered.componentsV2.length > 0 && <>
        <p className="text-xs text-muted-foreground">Click a block to edit or drag its handle to move it.</p>
        <p role="status" className="sr-only">{editor.announcement}</p>
      </>}

      {/* Live Discord Character & Budget Counters */}
      {!socialComposer && !studioEditor ? <div className="flex flex-wrap gap-3 rounded-md border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground tabular-nums">
        {messageMode === 'classic' ? (
          <>
            <span>
              Content: {stats.contentLength}/{DISCORD_LIMITS.CONTENT_MAX}
            </span>
            <span>
              Embeds: {stats.embedCount}/{DISCORD_LIMITS.EMBEDS_MAX}
            </span>
            <span>
              Embed chars: {stats.totalEmbedChars}/{DISCORD_LIMITS.EMBED_TOTAL_CHARS_MAX}
            </span>
            <span>Fields: {stats.fieldCount}</span>
          </>
        ) : (
          <>
            <span>
              Components: {stats.componentCount}/{DISCORD_LIMITS.V2_TOTAL_COMPONENTS_MAX}
            </span>
            <span>
              V2 text: {stats.v2TextLength}/{DISCORD_LIMITS.V2_TEXT_TOTAL_MAX}
            </span>
          </>
        )}
        <span>
          Attachments: {stats.attachmentCount}/{DISCORD_LIMITS.ATTACHMENTS_MAX}
        </span>
      </div> : null}

      {!studioEditor && errors.length > 0 ? (
        <div
          role="alert"
          className="space-y-1 rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-3 text-xs text-[var(--status-danger-fg)]"
        >
          {errors.map((err, i) => (
            <div key={i} className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>{err.message}</span>
            </div>
          ))}
        </div>
      ) : null}

      {!studioEditor && warnings.length > 0 ? (
        <div className="space-y-1 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-xs text-[var(--status-warning-fg)]">
          {warnings.map((w, i) => (
            <div key={i} className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>{w.message}</span>
            </div>
          ))}
        </div>
      ) : null}

      <div
        data-testid="discord-message-preview"
        data-preview-width={previewWidth}
        data-editing-blocks={editor ? 'true' : undefined}
        className={`rounded-md border border-border bg-[#161618] p-4 text-zinc-100 ${
          previewWidth === 'mobile' ? 'mx-auto max-w-[340px]' : 'w-full'
        }`}
      >
        <div className="flex items-start gap-3">
          {resolvedAvatar ? (
            <PreviewImage
              key={resolvedAvatar}
              src={resolvedAvatar}
              alt=""
              className="size-10 shrink-0 rounded-full border border-zinc-700 object-cover"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full border border-zinc-700 bg-zinc-800 text-xs font-semibold text-zinc-200">
              {senderName.slice(0, 2)}
            </div>
          )}

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-zinc-100">
                {senderName}
              </span>
              <Badge
                variant="outline"
                className="border-zinc-700 bg-zinc-800 px-1.5 py-0 text-[11px] font-medium text-zinc-200"
              >
                App
              </Badge>
              <span className="text-xs text-zinc-400 tabular-nums">
                Today
              </span>
            </div>

            {messageMode === 'classic' && rendered.content ? (
              <PreviewEdit open={onEditField} path={[]} field="Message text"><p className="break-words whitespace-pre-wrap text-sm leading-relaxed text-zinc-100">
                {rendered.content}
              </p></PreviewEdit>
            ) : null}

            {messageMode === 'classic'
              ? rendered.embeds.map((embed) => {
                  const accent =
                    embed.colorHex && parseColorHexToInt(embed.colorHex) !== null
                      ? embed.colorHex
                      : '#52525b';
                  const authorIcon = resolveDisplayUrl(embed.authorIconUrl, mediaAssets);
                  const thumb = resolveDisplayUrl(embed.thumbnailUrl, mediaAssets);
                  const img = resolveDisplayUrl(embed.imageUrl, mediaAssets);
                  const footerIcon = resolveDisplayUrl(embed.footerIconUrl, mediaAssets);
                  const ts = formatPreviewTimestamp(embed.customTimestamp, timestampLocale);

                  return (
                    <div
                      key={embed.id}
                      className="rounded border border-zinc-700 bg-zinc-900/95 p-3 space-y-2.5"
                      style={{ borderLeftWidth: '4px', borderLeftColor: accent }}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1.5">
                          {embed.authorName ? (
                            <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
                              {authorIcon ? (
                                <PreviewImage
                                  key={authorIcon}
                                  src={authorIcon}
                                  alt=""
                                  className="size-4 rounded-full object-cover"
                                  referrerPolicy="no-referrer"
                                />
                              ) : null}
                              <PreviewEdit open={onEditField} path={[embed.id]} field="Author"><span>{embed.authorName}</span></PreviewEdit>
                            </div>
                          ) : null}

                          {embed.title ? (
                            <PreviewEdit open={onEditField} path={[embed.id]} field="Embed title"><p className="text-sm font-semibold text-zinc-50">
                              {embed.title}
                            </p></PreviewEdit>
                          ) : null}

                          {embed.description ? (
                            <PreviewEdit open={onEditField} path={[embed.id]} field="Embed description"><p className="break-words whitespace-pre-wrap text-sm leading-relaxed text-zinc-300">
                              {embed.description}
                            </p></PreviewEdit>
                          ) : null}

                          {embed.fields.length > 0 ? (
                            <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-3">
                              {embed.fields.map((field) => (
                                <div
                                  key={field.id}
                                  className={field.inline ? 'col-span-1' : 'sm:col-span-3'}
                                >
                                  <PreviewEdit open={onEditField} path={[embed.id,field.id]} field="Field name"><p className="text-xs font-semibold text-zinc-200">
                                    {field.name}
                                  </p></PreviewEdit>
                                  <PreviewEdit open={onEditField} path={[embed.id,field.id]} field="Field value"><p className="break-words whitespace-pre-wrap text-xs text-zinc-300">
                                    {field.value}
                                  </p></PreviewEdit>
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </div>

                        {thumb ? (
                          <PreviewEdit open={onEditField} path={[embed.id]} field="Thumbnail URL" label="embed thumbnail"><PreviewImage
                            key={thumb}
                            src={thumb}
                            alt=""
                            className="size-16 shrink-0 rounded border border-zinc-700 object-cover"
                            referrerPolicy="no-referrer"
                          /></PreviewEdit>
                        ) : null}
                      </div>

                      {img ? (
                        <PreviewEdit open={onEditField} path={[embed.id]} field="Image URL" label="embed image"><PreviewImage
                          key={img}
                          src={img}
                          alt=""
                          className="max-h-64 w-full rounded border border-zinc-700 object-cover"
                          referrerPolicy="no-referrer"
                        /></PreviewEdit>
                      ) : null}

                      {embed.footerText || ts ? (
                        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-zinc-400">
                          {footerIcon ? (
                            <PreviewImage
                              key={footerIcon}
                              src={footerIcon}
                              alt=""
                              className="size-4 rounded-full object-cover"
                              referrerPolicy="no-referrer"
                            />
                          ) : null}
                          {embed.footerText ? <PreviewEdit open={onEditField} path={[embed.id]} field="Footer"><span>{embed.footerText}</span></PreviewEdit> : null}
                          {embed.footerText && ts ? <span aria-hidden="true">·</span> : null}
                          {ts ? <span className="tabular-nums">{ts}</span> : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })
              : null}

            {messageMode === 'components_v2' ? (
              <div className="space-y-2.5">
                {!includesIntro ? rolePreview : null}
                {rendered.componentsV2.map((blk) => (
                  <Fragment key={blk.id}>
                    <V2BlockPreview block={blk} mediaAssets={mediaAssets} studioEditor={editor} socialComposer={socialComposer} enableV2PreviewLinks={enableV2PreviewLinks} onEditField={onEditField} wrapAnnouncementBlock={wrapAnnouncementBlock} />
                    {blk.id === 'social-intro' ? rolePreview : null}
                  </Fragment>
                ))}
              </div>
            ) : null}

            {rendered.attachments.length > 0 ? (
              <div className="flex flex-wrap gap-2 pt-1">
                {rendered.attachments.map((att) => (
                  <div
                    key={att.mediaAssetId}
                    className="inline-flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200"
                  >
                    <FileIcon className="size-3.5 text-zinc-400" aria-hidden="true" />
                    <span className="font-mono">{att.filename}</span>
                  </div>
                ))}
              </div>
            ) : null}

            {messageMode === 'classic' && rendered.linkButtons.length > 0 ? (
              <div className="flex flex-wrap gap-2 pt-1">
                {rendered.linkButtons.map((btn) => (
                  <PreviewEdit key={btn.id} open={onEditField} path={[btn.id]} field="Button label" label={'button '+btn.label}><span
                    className="inline-flex items-center gap-1.5 rounded border border-zinc-600 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100"
                  >
                    <span>{btn.label}</span>
                    <ExternalLink className="size-3" aria-hidden="true" />
                  </span></PreviewEdit>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
