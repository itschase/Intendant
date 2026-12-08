import { DiscordPayloadPreview } from '@/components/DiscordPayloadPreview';
import { useId, useRef, type Ref } from 'react';
import { placeStudioBlock, type StudioDrop } from '@/lib/studio-v2-placement';
import { focusStudioBlock } from '@/components/StudioPreviewEditor';
import { IconArrowDown, IconArrowUp, IconCopy, IconTrash } from '@tabler/icons-react';
import type { ComponentsV2Block, GuildMediaAsset } from '../../shared/types';
import { DISCORD_LIMITS, type EmbedValidationResult } from '../../shared/embed-validation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { blockLabels, copyStudioBlock, makeStudioBlock, makeStudioLayout, moveStudioItem, newStudioId, studioLayouts } from '@/lib/studio-v2-builder';

type Block = ComponentsV2Block;
type Gallery = Extract<Block, { type: 'media_gallery' }>;
type LinkRow = Extract<Block, { type: 'action_row' }>;
const updateItem = <T,>(items: T[], index: number, value: T) => items.map((item, i) => i === index ? value : item);

function Field({ label, value, onChange, multiline = false }: { label: string; value: string; onChange: (value: string) => void; multiline?: boolean }) {
  const id = useId();
  return <div className="min-w-0 space-y-1">
    <Label htmlFor={id}>{label}</Label>
    {multiline
      ? <Textarea id={id} value={value} rows={3} onChange={event => onChange(event.target.value)} />
      : <Input id={id} value={value} onChange={event => onChange(event.target.value)} />}
  </div>;
}

function Check({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  const id = useId();
  return <div className="flex items-center gap-2"><Checkbox id={id} checked={value} onCheckedChange={checked => onChange(checked === true)} />
    <Label htmlFor={id}>{label}</Label>
  </div>;
}

function MediaField({ label, value, onChange, media }: { label: string; value: string; onChange: (value: string) => void; media: GuildMediaAsset[] }) {
  return <div className="space-y-1">
    <Field label={label} value={value} onChange={onChange} />
    {media.length > 0 && <Select value="" onValueChange={id => {
      const asset = media.find(item => item.id === id);
      if (asset) onChange(asset.discordFetchUrl);
    }}>
      <SelectTrigger aria-label={`Choose guild media for ${label}`}><SelectValue placeholder="Choose from Guild Media" /></SelectTrigger>
      <SelectContent>{media.map(asset => <SelectItem key={asset.id} value={asset.id}>{asset.name}</SelectItem>)}</SelectContent>
    </Select>}
  </div>;
}

function ItemActions({ label, index, length, onMove, onRemove, onCopy }: {
  label: string; index: number; length: number; onMove: (delta: -1 | 1) => void; onRemove: () => void; onCopy?: () => void;
}) {
  return <div className="flex flex-wrap items-center gap-0.5">
    <Button type="button" variant="ghost" size="icon" title={`Move ${label} up`} aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => onMove(-1)}><IconArrowUp aria-hidden="true" /></Button>
    <Button type="button" variant="ghost" size="icon" title={`Move ${label} down`} aria-label={`Move ${label} down`} disabled={index + 1 >= length} onClick={() => onMove(1)}><IconArrowDown aria-hidden="true" /></Button>
    {onCopy && <Button type="button" variant="ghost" size="icon" title={`Duplicate ${label}`} aria-label={`Duplicate ${label}`} onClick={onCopy}><IconCopy aria-hidden="true" /></Button>}
    <Button type="button" variant="ghost" size="icon" title={`Remove ${label}`} aria-label={`Remove ${label}`} onClick={onRemove}><IconTrash aria-hidden="true" /></Button>
  </div>;
}

function GalleryFields({ block, media, onChange }: { block: Gallery; media: GuildMediaAsset[]; onChange: (block: Block) => void }) {
  const set = (items: Gallery['items']) => onChange({ ...block, items });
  return <div className="space-y-3">
    {block.items.map((item, i) => <div key={item.id} className="space-y-2 rounded-md border p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className="text-sm font-medium">Image {i + 1}</span>
        <ItemActions label={`image ${i + 1}`} index={i} length={block.items.length} onMove={dir => set(moveStudioItem(block.items, i, dir))} onRemove={() => set(block.items.filter((_, idx) => idx !== i))} />
      </div>
      <MediaField label={`Image ${i + 1} URL`} value={item.url} media={media} onChange={url => set(updateItem(block.items, i, { ...item, url }))} />
      <Check label={`Hide image ${i + 1} behind a spoiler`} value={Boolean(item.spoiler)} onChange={spoiler => set(updateItem(block.items, i, { ...item, spoiler }))} />
    </div>)}
    <Button type="button" size="sm" variant="outline" disabled={block.items.length >= DISCORD_LIMITS.V2_MEDIA_GALLERY_MAX}
      onClick={() => set([...block.items, { id: newStudioId(), url: '' }])}>Add image</Button>
  </div>;
}

function LinkFields({ block, onChange }: { block: LinkRow; onChange: (block: Block) => void }) {
  const set = (buttons: LinkRow['buttons']) => onChange({ ...block, buttons });
  return <div className="space-y-3">
    {block.buttons.map((button, i) => <div key={button.id} className="space-y-2 rounded-md border p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className="text-sm font-medium">Link {i + 1}</span>
        <ItemActions label={`link ${i + 1}`} index={i} length={block.buttons.length} onMove={dir => set(moveStudioItem(block.buttons, i, dir))} onRemove={() => set(block.buttons.filter((_, idx) => idx !== i))} />
      </div>
      <Field label={`Link ${i + 1} label`} value={button.label} onChange={label => set(updateItem(block.buttons, i, { ...button, label }))} />
      <Field label={`Link ${i + 1} URL`} value={button.url} onChange={url => set(updateItem(block.buttons, i, { ...button, url }))} />
    </div>)}
    <Button type="button" size="sm" variant="outline" disabled={block.buttons.length >= DISCORD_LIMITS.ACTION_ROW_BUTTONS_MAX}
      onClick={() => set([...block.buttons, { id: newStudioId(), label: 'Learn more', url: '' }])}>Add link</Button>
  </div>;
}

function SectionFields({ block, media, onChange }: { block: Extract<Block, { type: 'section' }>; media: GuildMediaAsset[]; onChange: (block: Block) => void }) {
  const { accessory, texts } = block;
  return <div className="space-y-3">
    {texts.map((value, i) => <div key={i} className="space-y-1">
      <Field label={`Section paragraph ${i + 1}`} value={value} multiline onChange={next => onChange({ ...block, texts: updateItem(texts, i, next) })} />
      <Button type="button" size="sm" variant="ghost" disabled={texts.length <= 1} onClick={() => onChange({ ...block, texts: texts.filter((_, idx) => idx !== i) })}>Remove paragraph {i + 1}</Button>
    </div>)}
    <Button type="button" size="sm" variant="outline" disabled={texts.length >= 3} onClick={() => onChange({ ...block, texts: [...texts, ''] })}>Add paragraph</Button>
    <Select value={accessory?.type ?? ''} onValueChange={type => onChange({ ...block, accessory: type === 'thumbnail'
      ? { type, url: accessory?.url ?? '' } : { type: 'link_button', label: 'Learn more', url: accessory?.url ?? '' } })}>
      <SelectTrigger aria-label="Section accessory"><SelectValue placeholder="Choose accessory" /></SelectTrigger>
      <SelectContent><SelectItem value="link_button">Link button</SelectItem><SelectItem value="thumbnail">Thumbnail</SelectItem></SelectContent>
    </Select>
    {accessory?.type === 'link_button' && <>
      <Field label="Section link label" value={accessory.label} onChange={label => onChange({ ...block, accessory: { ...accessory, label } })} />
      <Field label="Section link URL" value={accessory.url} onChange={url => onChange({ ...block, accessory: { ...accessory, url } })} />
    </>}
    {accessory?.type === 'thumbnail' && <MediaField label="Thumbnail URL" value={accessory.url} media={media} onChange={url => onChange({ ...block, accessory: { ...accessory, url } })} />}
  </div>;
}

type StudioPlacement = { cards: { id: string; label: string }[]; rootTargetId?: string; move: (id: string, drop: StudioDrop) => void };

function BlockFields({ block, media, onChange, depth, path, placement }: { block: Block; media: GuildMediaAsset[]; onChange: (block: Block) => void; depth: number; path: string; placement: StudioPlacement }) {
  switch (block.type) {
    case 'text_display': return <Field label="Message text" value={block.content} multiline onChange={content => onChange({ ...block, content })} />;
    case 'separator': return <div className="space-y-2">
      <Check label="Show divider line" value={block.divider} onChange={divider => onChange({ ...block, divider })} />
      <Select value={String(block.spacing)} onValueChange={value => onChange({ ...block, spacing: value === '2' ? 2 : 1 })}>
        <SelectTrigger aria-label="Divider spacing"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="1">Small gap</SelectItem><SelectItem value="2">Large gap</SelectItem></SelectContent>
      </Select>
    </div>;
    case 'media_gallery': return <GalleryFields block={block} media={media} onChange={onChange} />;
    case 'action_row': return <LinkFields block={block} onChange={onChange} />;
    case 'section': return <SectionFields block={block} media={media} onChange={onChange} />;
    case 'container': return <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
        <Field label="Accent color (hex)" value={block.accentColorHex ?? ''} onChange={accentColorHex => onChange({ ...block, accentColorHex })} />
        <Check label="Hide card behind a spoiler" value={Boolean(block.spoiler)} onChange={spoiler => onChange({ ...block, spoiler })} />
      </div>
      {depth === 0 && <BlockList blocks={block.blocks} media={media} depth={1} parentPath={path + "."} parentId={block.id} placement={placement} onChange={blocks => onChange({ ...block, blocks })} />}
    </div>;
  }
}

function BlockList({ blocks, media, onChange, depth, placement, parentId, parentPath = "" }: {
  blocks: Block[]; media: GuildMediaAsset[]; onChange: (blocks: Block[]) => void; depth: number;
  placement: StudioPlacement; parentId?: string; parentPath?: string;
}) {

  return <div className="min-w-0 space-y-2">
    {blocks.map((block, i) => {
      const title = `${i + 1}. ${blockLabels[block.type]}`;
      const destinations = block.type === 'container' || (parentId && blocks.length === 1) ? [] : [
        ...(parentId && placement.rootTargetId ? [{ label: 'Main message', id: placement.rootTargetId, edge: 'after' as const }] : []),
        ...placement.cards.filter(card => card.id !== parentId).map(card => ({ ...card, edge: 'inside' as const })),
      ];
      return <details key={block.id} data-studio-block={parentPath + (i + 1)} data-studio-inspector={block.id} open className="min-w-0 rounded-md border bg-muted/20 focus-within:border-ring/60">
        <summary tabIndex={0} className="cursor-pointer rounded-md px-3 py-2 text-sm font-medium focus-visible:outline focus-visible:outline-ring">{title}</summary>
        <div className="space-y-2 px-2.5 pb-3 sm:px-3">
          <ItemActions label={title} index={i} length={blocks.length} onMove={dir => onChange(moveStudioItem(blocks, i, dir))}
            onRemove={() => onChange(blocks.filter((_, j) => i !== j))}
            onCopy={blocks.length < DISCORD_LIMITS.V2_TOTAL_COMPONENTS_MAX ? () => onChange([...blocks.slice(0, i + 1), copyStudioBlock(block), ...blocks.slice(i + 1)]) : undefined} />
          {destinations.length > 0 && <Select value="" onValueChange={value => {
            const destination = destinations.find(item => item.edge + ':' + item.id === value);
            if (destination) placement.move(block.id, destination);
          }}>
            <SelectTrigger aria-label={`Move ${title} to another section`}><SelectValue placeholder="Move to…" /></SelectTrigger>
            <SelectContent>{destinations.map(destination => <SelectItem key={destination.edge + ':' + destination.id} value={destination.edge + ':' + destination.id}>{destination.label}</SelectItem>)}</SelectContent>
          </Select>}
          <BlockFields block={block} media={media} depth={depth} path={parentPath + (i + 1)} placement={placement} onChange={next => onChange(updateItem(blocks, i, next))} />
        </div>
      </details>;
    })}
    <Select value="" onValueChange={value => {
      if (Object.hasOwn(blockLabels, value) && !(value === 'container' && depth > 0)) onChange([...blocks, makeStudioBlock(value as Block['type'])]);
    }} disabled={blocks.length >= DISCORD_LIMITS.V2_TOTAL_COMPONENTS_MAX}>
      <SelectTrigger aria-label={depth ? 'Add block to card' : 'Add block'}><SelectValue placeholder={depth ? 'Add block to card' : 'Add block'} /></SelectTrigger>
      <SelectContent>{(Object.keys(blockLabels) as Block['type'][]).filter(type => !depth || type !== 'container').map(type => <SelectItem key={type} value={type}>{blockLabels[type]}</SelectItem>)}</SelectContent>
    </Select>
  </div>;
}

export function StudioV2Builder({ blocks, media, validation, onChange, inspectorRef }: { blocks: Block[]; media: GuildMediaAsset[]; validation: EmbedValidationResult; onChange: (blocks: Block[]) => void; inspectorRef?: Ref<HTMLElement> }) {
  const editor = useRef<HTMLElement | null>(null);
  function focusBlock(path: string) {
    focusStudioBlock(Array.from(editor.current?.querySelectorAll<HTMLDetailsElement>('[data-studio-block]') ?? [])
      .find(block => block.dataset.studioBlock === path));
  }
  return <section ref={node => {
    editor.current = node;
    if (typeof inspectorRef === 'function') inspectorRef(node);
    else if (inspectorRef) inspectorRef.current = node;
  }} aria-label="Components V2 builder" className="min-w-0 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-medium">Blocks</h3>
      <Button type="button" size="sm" variant="outline" disabled={blocks.length >= DISCORD_LIMITS.V2_TOTAL_COMPONENTS_MAX} onClick={() => onChange([...blocks, makeStudioBlock('text_display')])}>Add text</Button>
    </div>
    {blocks.length === 0 && <div className="flex flex-wrap gap-2">
      {Object.entries(studioLayouts).map(([id, label]) => <Button key={id} type="button" variant="outline" size="sm" onClick={() => onChange(makeStudioLayout(id as keyof typeof studioLayouts))}>{label}</Button>)}
    </div>}
    <BlockList blocks={blocks} media={media} onChange={onChange} depth={0} placement={{
      cards: blocks.flatMap((block, index) => block.type === 'container' ? [{ id: block.id, label: `Card ${index + 1}` }] : []),
      rootTargetId: blocks.at(-1)?.id,
      move: (id, destination) => {
        const next = placeStudioBlock(blocks, id, destination);
        if (next === blocks) return;
        onChange(next);
        requestAnimationFrame(() => focusStudioBlock(Array.from(editor.current?.querySelectorAll<HTMLDetailsElement>('[data-studio-inspector]') ?? [])
          .find(block => block.dataset.studioInspector === id)));
      },
    }} />
    {blocks.length > 0 && <section aria-label="Message review" className="space-y-2 rounded-md border px-3 py-2 text-sm">
      <div className="flex flex-wrap justify-between gap-2"><h3 className="font-medium">Message review</h3><span className="text-xs text-muted-foreground">
        {validation.stats.componentCount}/{DISCORD_LIMITS.V2_TOTAL_COMPONENTS_MAX} components · {validation.stats.v2TextLength}/{DISCORD_LIMITS.V2_TEXT_TOTAL_MAX} text characters
      </span></div>
      {validation.errors.length === 0 && validation.warnings.length === 0 ? <p className="text-xs text-muted-foreground">No message issues found.</p> :
        <ul className="space-y-1">{[...validation.errors, ...validation.warnings].map((issue, i) => {
          const path = [...issue.path.matchAll(/(?:componentsV2|blocks)\[(\d+)\]/g)].map(match => Number(match[1]) + 1);
          return <li key={i} className={issue.severity === 'error' ? 'text-destructive' : 'text-muted-foreground'}>
            {path.length > 0 && <button type="button" className="font-medium underline underline-offset-2" onClick={() => focusBlock(path.join('.'))}>Block {path.join('.')}</button>}{path.length > 0 ? ': ' : ''}{issue.message}
          </li>;
        })}</ul>}
    </section>}
    {blocks.length > 0 && <DiscordPayloadPreview validation={validation} />}
  </section>;
}
