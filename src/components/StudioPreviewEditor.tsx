import { useEffect, useRef, useState, type ReactNode } from 'react';
import { IconGripVertical, IconPencil } from '@tabler/icons-react';
import type { ComponentsV2Block as Block } from '../../shared/types';
import { blockLabels } from '@/lib/studio-v2-builder';
import { placeStudioBlock, type StudioDrop } from '@/lib/studio-v2-placement';

export function focusStudioBlock(block?: HTMLDetailsElement) {
  if (!block) return;
  let node: HTMLDetailsElement | null = block;
  while (node) {
    node.open = true;
    node = node.parentElement?.closest('details') ?? null;
  }
  block.querySelector('summary')?.focus();
}

export type StudioPreviewControls = {
  wrap: (block: Block, content: ReactNode) => ReactNode;
  announcement: string;
};

export function useStudioPreviewEditor(
  blocks: Block[],
  onChange: (blocks: Block[]) => void,
  onInspect: (id: string) => void,
  { allowBlock, labelBlock, siblingsOnly = false }: {
    allowBlock?: (block: Block) => boolean;
    labelBlock?: (block: Block) => string | undefined;
    siblingsOnly?: boolean;
  } = {},
): StudioPreviewControls {
  const scope = useRef<HTMLElement | null>(null);
  const gesture = useRef<AbortController | null>(null);
  const clickToSuppress = useRef<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [drop, setDrop] = useState<StudioDrop | null>(null);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => () => gesture.current?.abort(), []);

  function locate(document: Document, event: Pick<PointerEvent, 'clientX' | 'clientY'>, source: string): StudioDrop | null {
    const node = document.elementFromPoint(event.clientX, event.clientY);
    let target = node?.closest<HTMLElement>('[data-studio-canvas-block]');
    if (!target || !scope.current || !scope.current.contains(target)) return null;
    const sourceIsCard = blocks.some(block => block.id === source && block.type === 'container');
    if (sourceIsCard) target = target.parentElement?.closest<HTMLElement>('[data-studio-canvas-block]') ?? target;
    // Pointer capture may carry an event beyond this preview; never accept another surface.
    const id = target.dataset.studioCanvasBlock;
    if (!id || id === source) return null;
    const rect = target.getBoundingClientRect();
    const position = (event.clientY - rect.top) / Math.max(rect.height, 1);
    const candidate: StudioDrop = { id, edge: !siblingsOnly && !sourceIsCard && target.dataset.kind === 'container' && position > .28 && position < .72
      ? 'inside' : position < .5 ? 'before' : 'after' };
    return placeStudioBlock(blocks, source, candidate) === blocks ? null : candidate;
  }

  function reset() {
    gesture.current?.abort();
    gesture.current = null;
    scope.current = null;
    setMoving(null);
    setDrop(null);
  }

  return {
    announcement,
    wrap(block, content) {
      if (allowBlock && !allowBlock(block)) return content;
      const label = labelBlock?.(block) ?? blockLabels[block.type];
      const edge = drop?.id === block.id ? drop.edge : null;
      const isRoot = blocks.some(root => root.id === block.id);
      return <div
        data-studio-canvas-block={block.id}
        data-kind={block.type}
        data-drop-edge={edge ?? undefined}
        data-dragging={moving === block.id || undefined}
        className="relative min-w-0 rounded-sm border border-transparent hover:border-zinc-600 focus-within:border-zinc-600 data-[dragging=true]:opacity-45 data-[drop-edge=inside]:border-ring"
      >
        {edge && edge !== 'inside' && <span aria-hidden="true" className={'pointer-events-none absolute inset-x-0 z-10 h-0.5 rounded bg-ring ' + (edge === 'before' ? '-top-0.5' : '-bottom-0.5')} />}
        <button type="button"
          aria-label={'Edit or drag ' + label}
          title={'Edit or drag ' + label}
          className={`absolute top-0.5 z-10 flex size-6 touch-none cursor-grab items-center justify-center rounded text-zinc-400 hover:bg-zinc-800 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing ${isRoot ? '-start-6' : '-end-6'}`}
          onPointerDown={event => {
            if (!event.isPrimary || event.button !== 0) return;
            gesture.current?.abort();
            clickToSuppress.current = null;
            const handle = event.currentTarget;
            const document = handle.ownerDocument;
            scope.current = handle.closest<HTMLElement>('[data-testid="discord-message-preview"]');
            const controller = new AbortController();
            gesture.current = controller;
            const options = { capture: true, signal: controller.signal };
            const { pointerId, clientX: startX, clientY: startY } = event;
            let moved = false;
            // Track the gesture even when a browser doesn't retarget pointer events to the grab handle.
            document.addEventListener('pointermove', next => {
              if (next.pointerId !== pointerId) return;
              if (!moved && Math.hypot(next.clientX - startX, next.clientY - startY) < 5) return;
              if (!moved) {
                moved = true;
                setAnnouncement('');
                setMoving(block.id);
              }
              const candidate = locate(document, next, block.id);
              setDrop(previous => previous?.id === candidate?.id && previous?.edge === candidate?.edge ? previous : candidate);
            }, options);
            document.addEventListener('pointerup', next => {
              if (next.pointerId !== pointerId) return;
              if (moved) {
                clickToSuppress.current = block.id;
                const destination = locate(document, next, block.id);
                if (destination) {
                  onChange(placeStudioBlock(blocks, block.id, destination));
                  const target = scope.current?.querySelectorAll<HTMLElement>('[data-studio-canvas-block]');
                  const kind = target && Array.from(target).find(item => item.dataset.studioCanvasBlock === destination.id)?.dataset.kind;
                  const destinationLabel = kind && Object.hasOwn(blockLabels, kind) ? blockLabels[kind as Block['type']].toLowerCase() : 'block';
                  const targetBlock = blocks.find(block => block.id === destination.id);
                  const targetLabel = targetBlock && labelBlock?.(targetBlock);
                  setAnnouncement(`${label} moved ${destination.edge} ${targetLabel || destinationLabel}.`);
                }
              }
              reset();
            }, options);
            document.addEventListener('pointercancel', next => {
              if (next.pointerId === pointerId) reset();
            }, options);
            document.defaultView?.addEventListener('blur', reset, options);
            handle.setPointerCapture(pointerId);
          }}
          onKeyDown={event => {
            if (event.key === 'Escape' && gesture.current) {
              clickToSuppress.current = block.id;
              reset();
            }
          }}
          onClick={event => {
            if (event.detail !== 0 && clickToSuppress.current === block.id) {
              clickToSuppress.current = null;
              return;
            }
            onInspect(block.id);
          }}>
          <IconGripVertical className="size-4" aria-hidden="true" />
        </button>
        <div onClick={event => {
          if ((event.target as Element).closest('a, button, [data-studio-canvas-block]') !== event.currentTarget.parentElement) return;
          if (event.currentTarget.ownerDocument.getSelection()?.toString()) return;
          onInspect(block.id);
        }} className="min-w-0 cursor-pointer">
          {content}
          {block.type === 'text_display' && !block.content.trim() &&
            <span className="inline-flex items-center gap-1 text-xs text-zinc-400"><IconPencil className="size-3" aria-hidden="true" /> Add text</span>}
        </div>
      </div>;
    },
  };
}
