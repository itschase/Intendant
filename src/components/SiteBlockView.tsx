import { useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import {
  IconBell,
  IconCheck,
  IconChevronDown,
  IconGlobe,
  IconLayersIntersect,
  IconLock,
  IconPalette,
  IconShieldCheck,
  IconSparkles,
  IconTerminal2,
  IconUsers,
} from '@tabler/icons-react';
import {
  normalizeHexColor,
  sanitizePublicHref,
  type SiteBlock,
  type SiteBlockStyle,
  type SiteDeviceBreakpoint,
  type SiteDocument,
  type SiteIconName,
  type SiteMediaAsset,
  type SiteRichTextSpan,
} from '../../shared/site-pages';
import { cn } from '@/lib/utils';

export interface SiteBlockViewProps {
  blocks: SiteBlock[];
  site: SiteDocument;
  media: Array<Pick<SiteMediaAsset, 'id' | 'filename' | 'contentType' | 'width' | 'height' | 'altDefault' | 'decorative' | 'previewUrl' | 'sha256'>>;
  devicePreview?: SiteDeviceBreakpoint;
  selectedBlockId?: string | null;
  onSelectBlock?: (blockId: string) => void;
  onNavigate?: (path: string) => void;
  renderApplyPortal?: (block: Extract<SiteBlock, { type: 'apply_portal' }>) => ReactNode;
  depth?: number;
  seenSharedIds?: Set<string>;
}

function renderIcon(name: SiteIconName | null | undefined) {
  const cls = 'size-4 shrink-0 text-muted-foreground';
  switch (name) {
    case 'shield':
      return <IconShieldCheck className={cls} aria-hidden="true" />;
    case 'bell':
      return <IconBell className={cls} aria-hidden="true" />;
    case 'layers':
      return <IconLayersIntersect className={cls} aria-hidden="true" />;
    case 'users':
      return <IconUsers className={cls} aria-hidden="true" />;
    case 'sparkles':
      return <IconSparkles className={cls} aria-hidden="true" />;
    case 'check':
      return <IconCheck className={cls} aria-hidden="true" />;
    case 'terminal':
      return <IconTerminal2 className={cls} aria-hidden="true" />;
    case 'lock':
      return <IconLock className={cls} aria-hidden="true" />;
    case 'globe':
      return <IconGlobe className={cls} aria-hidden="true" />;
    case 'palette':
      return <IconPalette className={cls} aria-hidden="true" />;
    default:
      return null;
  }
}

function paddingClassY(scale: 'none' | 'sm' | 'md' | 'lg' | 'xl' | undefined): string {
  switch (scale) {
    case 'none':
      return 'py-0';
    case 'sm':
      return 'py-3';
    case 'md':
      return 'py-6';
    case 'lg':
      return 'py-10';
    case 'xl':
      return 'py-16';
    default:
      return '';
  }
}

function paddingClassX(scale: 'none' | 'sm' | 'md' | 'lg' | undefined): string {
  switch (scale) {
    case 'none':
      return 'px-0';
    case 'sm':
      return 'px-3';
    case 'md':
      return 'px-5';
    case 'lg':
      return 'px-8';
    default:
      return '';
  }
}

function resolveResponsive(style: SiteBlockStyle | undefined, devicePreview?: SiteDeviceBreakpoint) {
  if (!style) return undefined;
  const desktop = style.desktop ?? {};
  const tablet = style.tablet ?? {};
  const mobile = style.mobile ?? {};
  if (devicePreview === 'mobile') return { ...desktop, ...tablet, ...mobile };
  if (devicePreview === 'tablet') return { ...desktop, ...tablet };
  return desktop;
}

function surfaceClasses(style?: SiteBlockStyle, defaultSurface = ''): string {
  const variant = style?.surfaceVariant;
  const base =
    variant === 'card'
      ? 'rounded-[var(--is-radius,10px)] border border-border bg-card p-5'
      : variant === 'muted'
        ? 'rounded-[var(--is-radius,10px)] bg-popover p-5'
        : variant === 'bordered'
          ? 'rounded-[var(--is-radius,10px)] border border-border p-5'
          : defaultSurface;
  const radius =
    style?.radius === 'none'
      ? 'rounded-none'
      : style?.radius === 'sm'
        ? 'rounded-sm'
        : style?.radius === 'md'
          ? 'rounded-md'
          : style?.radius === 'lg'
            ? 'rounded-xl'
            : '';
  return cn(base, radius);
}

function isSpaInternalHref(href: string): boolean {
  if (!href.startsWith('/')) return false;
  if (href.startsWith('/api/')) return false;
  if (href.startsWith('/assets/')) return false;
  return true;
}

function RichSpans({
  spans,
  onNavigate,
}: {
  spans: SiteRichTextSpan[];
  onNavigate?: (path: string) => void;
}) {
  return (
    <>
      {spans.map((span, idx) => {
        let content: ReactNode = span.text;
        if (span.code) {
          content = (
            <code className="rounded bg-popover px-1.5 py-0.5 font-mono text-[0.85em] text-foreground">
              {content}
            </code>
          );
        }
        if (span.bold) {
          content = <strong className="font-semibold text-foreground">{content}</strong>;
        }
        if (span.italic) {
          content = <em>{content}</em>;
        }
        if (span.href) {
          const safe = sanitizePublicHref(span.href);
          if (safe) {
            const external = safe.startsWith('http');
            return (
              <a
                key={idx}
                href={safe}
                target={external ? '_blank' : undefined}
                rel={external ? 'noopener noreferrer' : undefined}
                onClick={(e) => {
                  if (onNavigate && isSpaInternalHref(safe) && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    onNavigate(safe);
                  }
                }}
                className="font-medium text-foreground underline underline-offset-4 hover:opacity-85"
              >
                {content}
              </a>
            );
          }
        }
        return <span key={idx}>{content}</span>;
      })}
    </>
  );
}

function FaqAccordion({ heading, items }: { heading?: string; items: Array<{ id: string; question: string; answer: string }> }) {
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set(items.slice(0, 1).map((it) => it.id)));

  const toggle = (id: string) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <section className="space-y-3">
      {heading ? (
        <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{heading}</h2>
      ) : null}
      <div className="space-y-2.5">
        {items.map((item) => {
          const isOpen = openIds.has(item.id);
          return (
            <div key={item.id} className="overflow-hidden rounded-[var(--is-radius,10px)] border border-border bg-card">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => toggle(item.id)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-sm font-medium text-foreground transition-colors hover:bg-popover/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
              >
                <span>{item.question}</span>
                <IconChevronDown
                  className={cn('size-4 shrink-0 text-muted-foreground transition-transform', isOpen && 'rotate-180')}
                  aria-hidden="true"
                />
              </button>
              {isOpen ? (
                <div className="border-t border-border px-4 py-3 text-sm leading-relaxed text-muted-foreground">
                  {item.answer}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function SiteBlockView({
  blocks,
  site,
  media,
  devicePreview,
  selectedBlockId,
  onSelectBlock,
  onNavigate,
  renderApplyPortal,
  depth = 0,
  seenSharedIds,
}: SiteBlockViewProps) {
  if (depth > 8) return null;

  const mediaMap = new Map(media.map((m) => [m.id, m]));
  const resolveMedia = (assetId: string | null | undefined) => {
    if (!assetId) return null;
    return mediaMap.get(assetId)?.previewUrl ?? null;
  };

  const handleLinkClick = (href: string, event: MouseEvent<HTMLAnchorElement>) => {
    if (
      onNavigate &&
      isSpaInternalHref(href) &&
      event.button === 0 &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey
    ) {
      event.preventDefault();
      onNavigate(href);
    }
  };

  const wrapBlock = (block: SiteBlock, content: ReactNode, extraClass = '') => {
    const resolvedStyle = resolveResponsive(block.style, devicePreview);
    const hiddenNow = resolvedStyle?.hidden === true;
    const isSelected = Boolean(selectedBlockId && selectedBlockId === block.id);

    if (hiddenNow && !onSelectBlock) return null;

    const responsiveHiddenClasses =
      !devicePreview && !onSelectBlock
        ? cn(
            block.style?.desktop?.hidden && 'lg:hidden',
            block.style?.tablet?.hidden && 'md:hidden lg:block',
            block.style?.mobile?.hidden && 'max-md:hidden',
          )
        : '';

    const padCls = cn(
      paddingClassY(resolvedStyle?.paddingY),
      paddingClassX(resolvedStyle?.paddingX),
      resolvedStyle?.align === 'center' && 'text-center',
    );

    if (!onSelectBlock) {
      return (
        <div
          key={block.id}
          data-site-block-id={block.id}
          data-site-block-type={block.type}
          className={cn(padCls, responsiveHiddenClasses, extraClass)}
        >
          {content}
        </div>
      );
    }

    return (
      <div
        key={block.id}
        data-site-block-id={block.id}
        data-site-block-type={block.type}
        role="button"
        tabIndex={0}
        onClick={(e) => {
          e.stopPropagation();
          onSelectBlock(block.id);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            onSelectBlock(block.id);
          }
        }}
        className={cn(
          'group relative rounded-md transition-all focus-visible:outline-2 focus-visible:outline-ring',
          padCls,
          extraClass,
          hiddenNow && 'opacity-45 ring-1 ring-dashed ring-zinc-600',
          isSelected
            ? 'ring-2 ring-zinc-100 ring-offset-2 ring-offset-background'
            : 'hover:ring-1 hover:ring-zinc-500/70',
        )}
      >
        <div
          className={cn(
            'pointer-events-none absolute -top-2.5 left-2 z-10 rounded border border-border bg-popover px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground opacity-0 transition-opacity',
            isSelected ? 'opacity-100 text-foreground border-zinc-400' : 'group-hover:opacity-100',
          )}
        >
          {block.layerName || block.type}
          {hiddenNow ? ' (hidden at this size)' : ''}
        </div>
        {content}
      </div>
    );
  };

  return (
    <>
      {blocks.map((block) => {
        switch (block.type) {
          case 'hero': {
            const imgUrl = resolveMedia(block.mediaAssetId);
            const ctas = [
              block.primaryCta ? { ...block.primaryCta, variant: 'primary' as const } : null,
              block.secondaryCta ? { ...block.secondaryCta, variant: 'outline' as const } : null,
            ]
              .filter((c): c is NonNullable<typeof c> => Boolean(c))
              .slice(0, 2);

            return wrapBlock(
              block,
              <section
                className={cn(
                  'flex flex-col gap-4 py-6 sm:py-8',
                  block.align === 'center' && 'items-center text-center',
                  surfaceClasses(block.style),
                )}
              >
                {block.eyebrow ? (
                  <p className="text-xs font-medium tracking-wide text-muted-foreground">{block.eyebrow}</p>
                ) : null}
                <h1 className="max-w-3xl text-3xl font-semibold tracking-tight text-foreground sm:text-4xl lg:text-[2.65rem] lg:leading-[1.12]">
                  {block.title}
                </h1>
                {block.subtitle ? (
                  <p className="max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                    {block.subtitle}
                  </p>
                ) : null}
                {ctas.length > 0 ? (
                  <div className={cn('mt-1 flex flex-wrap gap-3', block.align === 'center' && 'justify-center')}>
                    {ctas.map((cta, idx) => {
                      const safeHref = sanitizePublicHref(cta.href) ?? '#';
                      const cls =
                        cta.variant === 'primary'
                          ? 'inline-flex items-center justify-center rounded-[var(--is-radius,10px)] bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90'
                          : 'inline-flex items-center justify-center rounded-[var(--is-radius,10px)] border border-border bg-transparent px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-popover';
                      return (
                        <a
                          key={idx}
                          href={safeHref}
                          onClick={(e) => handleLinkClick(safeHref, e)}
                          className={cls}
                        >
                          {cta.label}
                        </a>
                      );
                    })}
                  </div>
                ) : null}
                {imgUrl ? (
                  <div className="mt-3 w-full overflow-hidden rounded-[var(--is-radius,10px)] border border-border bg-popover">
                    <img
                      src={imgUrl}
                      alt={block.mediaDecorative ? '' : (block.mediaAlt ?? '')}
                      className="h-auto w-full object-cover"
                    />
                  </div>
                ) : null}
              </section>,
            );
          }

          case 'heading': {
            const cls = cn(
              'font-semibold tracking-tight text-foreground',
              block.level === 1 && 'text-2xl sm:text-3xl',
              block.level === 2 && 'text-xl sm:text-2xl',
              block.level === 3 && 'text-lg',
              block.level === 4 && 'text-base',
              surfaceClasses(block.style),
            );
            const node =
              block.level === 1 ? (
                <h1 className={cls}>{block.text}</h1>
              ) : block.level === 2 ? (
                <h2 className={cls}>{block.text}</h2>
              ) : block.level === 3 ? (
                <h3 className={cls}>{block.text}</h3>
              ) : (
                <h4 className={cls}>{block.text}</h4>
              );
            return wrapBlock(block, node);
          }

          case 'rich_text': {
            return wrapBlock(
              block,
              <div className={cn('space-y-3 text-sm leading-relaxed text-muted-foreground sm:text-[15px]', surfaceClasses(block.style))}>
                {block.nodes.map((node) => {
                  if (node.kind === 'heading') {
                    const lvl = node.level ?? 3;
                    const hCls = cn('font-semibold text-foreground', lvl === 2 ? 'text-xl' : lvl === 3 ? 'text-lg' : 'text-base');
                    if (lvl === 2) return <h2 key={node.id} className={hCls}><RichSpans spans={node.spans} onNavigate={onNavigate} /></h2>;
                    if (lvl === 4) return <h4 key={node.id} className={hCls}><RichSpans spans={node.spans} onNavigate={onNavigate} /></h4>;
                    return <h3 key={node.id} className={hCls}><RichSpans spans={node.spans} onNavigate={onNavigate} /></h3>;
                  }
                  if (node.kind === 'quote') {
                    return (
                      <blockquote key={node.id} className="border-l-2 border-border pl-4 italic text-muted-foreground">
                        <RichSpans spans={node.spans} onNavigate={onNavigate} />
                      </blockquote>
                    );
                  }
                  if (node.kind === 'bullet_list' || node.kind === 'ordered_list') {
                    const Tag = node.kind === 'ordered_list' ? 'ol' : 'ul';
                    return (
                      <Tag
                        key={node.id}
                        className={cn('space-y-1.5 pl-5', node.kind === 'ordered_list' ? 'list-decimal' : 'list-disc')}
                      >
                        {(node.items ?? [node.spans]).map((item, i) => (
                          <li key={i}><RichSpans spans={item} onNavigate={onNavigate} /></li>
                        ))}
                      </Tag>
                    );
                  }
                  return (
                    <p key={node.id}>
                      <RichSpans spans={node.spans} onNavigate={onNavigate} />
                    </p>
                  );
                })}
              </div>,
            );
          }

          case 'list': {
            const Tag = block.ordered ? 'ol' : 'ul';
            return wrapBlock(
              block,
              <Tag className={cn('space-y-2 pl-5 text-sm text-muted-foreground', block.ordered ? 'list-decimal' : 'list-disc', surfaceClasses(block.style))}>
                {block.items.map((item) => {
                  const safe = item.linkHref ? sanitizePublicHref(item.linkHref) : null;
                  return (
                    <li key={item.id}>
                      {safe ? (
                        <a
                          href={safe}
                          onClick={(e) => handleLinkClick(safe, e)}
                          className="font-medium text-foreground underline underline-offset-4 hover:opacity-85"
                        >
                          {item.title}
                        </a>
                      ) : (
                        <span className="font-medium text-foreground">{item.title}</span>
                      )}
                      {item.detail ? <span> — {item.detail}</span> : null}
                    </li>
                  );
                })}
              </Tag>,
            );
          }

          case 'callout': {
            const ctaHref = block.cta ? sanitizePublicHref(block.cta.href) : null;
            return wrapBlock(
              block,
              <aside
                className={cn(
                  surfaceClasses(block.style, 'rounded-[var(--is-radius,10px)] border border-border bg-card p-5'),
                  block.tone === 'warning' && 'border-amber-500/40 bg-amber-950/20',
                )}
              >
                <h3 className="text-base font-semibold text-foreground">{block.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{block.body}</p>
                {ctaHref && block.cta ? (
                  <div className="mt-4">
                    <a
                      href={ctaHref}
                      onClick={(e) => handleLinkClick(ctaHref, e)}
                      className="inline-flex items-center rounded-[var(--is-radius,10px)] border border-border px-3.5 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-popover"
                    >
                      {block.cta.label}
                    </a>
                  </div>
                ) : null}
              </aside>,
            );
          }

          case 'card': {
            const imgUrl = resolveMedia(block.imageAssetId);
            const ctaHref = block.cta ? sanitizePublicHref(block.cta.href) : null;
            return wrapBlock(
              block,
              <article
                className={cn(
                  'flex h-full flex-col justify-between gap-3',
                  surfaceClasses(block.style, 'rounded-[var(--is-radius,10px)] border border-border bg-card p-5'),
                )}
              >
                <div className="space-y-2.5">
                  {imgUrl ? (
                    <div className="overflow-hidden rounded-md border border-border bg-popover">
                      <img
                        src={imgUrl}
                        alt={block.imageDecorative ? '' : (block.imageAlt ?? '')}
                        className="h-auto w-full object-cover"
                      />
                    </div>
                  ) : null}
                  {block.eyebrow || block.tag || block.iconName ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-muted-foreground">{block.eyebrow ?? ''}</span>
                      <div className="flex items-center gap-2">
                        {block.tag ? (
                          <span className="rounded-md border border-border bg-popover px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                            {block.tag}
                          </span>
                        ) : null}
                        {renderIcon(block.iconName)}
                      </div>
                    </div>
                  ) : null}
                  <h3 className="text-base font-semibold text-foreground">{block.title}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">{block.description}</p>
                  {block.children?.length ? (
                    <div className="space-y-3 pt-2">
                      <SiteBlockView
                        blocks={block.children}
                        site={site}
                        media={media}
                        devicePreview={devicePreview}
                        selectedBlockId={selectedBlockId}
                        onSelectBlock={onSelectBlock}
                        onNavigate={onNavigate}
                        renderApplyPortal={renderApplyPortal}
                        depth={depth + 1}
                        seenSharedIds={seenSharedIds}
                      />
                    </div>
                  ) : null}
                </div>
                {ctaHref && block.cta ? (
                  <div className="pt-1">
                    <a
                      href={ctaHref}
                      onClick={(e) => handleLinkClick(ctaHref, e)}
                      className="inline-flex items-center rounded-[var(--is-radius,10px)] border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-popover"
                    >
                      {block.cta.label}
                    </a>
                  </div>
                ) : null}
              </article>,
            );
          }

          case 'container': {
            const resolved = resolveResponsive(block.style, devicePreview);
            const cols =
              devicePreview === 'mobile'
                ? (resolved?.columns ?? block.columnsMobile ?? 1)
                : devicePreview === 'tablet'
                  ? (resolved?.columns ?? block.columnsTablet ?? Math.min(block.columnsDesktop, 2))
                  : (resolved?.columns ?? block.columnsDesktop);
            const gapCls =
              resolved?.gap === 'sm' ? 'gap-3' : resolved?.gap === 'lg' ? 'gap-7' : 'gap-4';
            const layoutCls =
              block.direction === 'grid'
                ? cn(
                    'grid',
                    gapCls,
                    devicePreview
                      ? cols === 4
                        ? 'grid-cols-4'
                        : cols === 3
                          ? 'grid-cols-3'
                          : cols === 2
                            ? 'grid-cols-2'
                            : 'grid-cols-1'
                      : cn(
                          'grid-cols-1',
                          (block.columnsTablet ?? Math.min(block.columnsDesktop, 2)) >= 2 && 'md:grid-cols-2',
                          (block.columnsTablet ?? 1) === 3 && 'md:grid-cols-3',
                          block.columnsDesktop === 2 && 'lg:grid-cols-2',
                          block.columnsDesktop === 3 && 'lg:grid-cols-3',
                          block.columnsDesktop === 4 && 'lg:grid-cols-4',
                        ),
                  )
                : block.direction === 'row'
                  ? cn('flex flex-wrap items-stretch', gapCls)
                  : cn('flex flex-col', gapCls);

            return wrapBlock(
              block,
              <div className={cn(layoutCls, surfaceClasses(block.style))}>
                <SiteBlockView
                  blocks={block.children}
                  site={site}
                  media={media}
                  devicePreview={devicePreview}
                  selectedBlockId={selectedBlockId}
                  onSelectBlock={onSelectBlock}
                  onNavigate={onNavigate}
                  renderApplyPortal={renderApplyPortal}
                  depth={depth + 1}
                  seenSharedIds={seenSharedIds}
                />
              </div>,
            );
          }

          case 'divider': {
            return wrapBlock(
              block,
              <hr
                className={cn(
                  'w-full border-0 border-t border-border',
                  block.spacing === 'sm' ? 'my-2' : block.spacing === 'lg' ? 'my-7' : 'my-4',
                )}
              />,
            );
          }

          case 'spacer': {
            return wrapBlock(block, <div style={{ height: `${block.heightPx}px` }} aria-hidden="true" />);
          }

          case 'image': {
            const url = resolveMedia(block.assetId);
            const aspectCls =
              block.aspect === '16:9'
                ? 'aspect-video'
                : block.aspect === '4:3'
                  ? 'aspect-[4/3]'
                  : block.aspect === '1:1'
                    ? 'aspect-square'
                    : '';
            return wrapBlock(
              block,
              url ? (
                <figure className="space-y-2">
                  <div className={cn('overflow-hidden rounded-[var(--is-radius,10px)] border border-border bg-popover', aspectCls)}>
                    <img
                      src={url}
                      alt={block.decorative ? '' : block.alt}
                      className="h-full w-full"
                      style={{
                        objectFit: block.objectFit,
                        objectPosition: `${Math.max(0, Math.min(100, block.focalX))}% ${Math.max(0, Math.min(100, block.focalY))}%`,
                      }}
                    />
                  </div>
                  {block.caption ? (
                    <figcaption className="text-xs text-muted-foreground">{block.caption}</figcaption>
                  ) : null}
                </figure>
              ) : (
                <div className="rounded-[var(--is-radius,10px)] border border-dashed border-border bg-card p-6 text-center text-xs text-muted-foreground">
                  No image selected
                </div>
              ),
            );
          }

          case 'gallery': {
            const colsCls =
              devicePreview === 'mobile'
                ? 'grid-cols-1'
                : block.columns === 4
                  ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
                  : block.columns === 3
                    ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                    : 'grid-cols-1 sm:grid-cols-2';
            return wrapBlock(
              block,
              <div className={cn('grid gap-4', colsCls, surfaceClasses(block.style))}>
                {block.items.map((item) => {
                  const url = resolveMedia(item.assetId);
                  if (!url) return null;
                  return (
                    <figure key={item.id} className="space-y-1.5">
                      <div className="aspect-[4/3] overflow-hidden rounded-[var(--is-radius,10px)] border border-border bg-popover">
                        <img
                          src={url}
                          alt={item.decorative ? '' : item.alt}
                          className="h-full w-full object-cover"
                          style={{
                            objectPosition: `${Math.max(0, Math.min(100, item.focalX))}% ${Math.max(0, Math.min(100, item.focalY))}%`,
                          }}
                        />
                      </div>
                      {item.caption ? (
                        <figcaption className="text-xs text-muted-foreground">{item.caption}</figcaption>
                      ) : null}
                    </figure>
                  );
                })}
              </div>,
            );
          }

          case 'faq': {
            return wrapBlock(block, <FaqAccordion heading={block.heading} items={block.items} />);
          }

          case 'tag_group': {
            return wrapBlock(
              block,
              <div className={cn('flex flex-wrap gap-2', surfaceClasses(block.style))}>
                {block.items.map((item) => (
                  <span
                    key={item.id}
                    className={cn(
                      'inline-flex items-center rounded-md border border-border px-2.5 py-0.5 text-xs font-medium text-muted-foreground',
                      item.tone === 'outline' ? 'bg-transparent' : 'bg-popover',
                    )}
                  >
                    {item.label}
                  </span>
                ))}
              </div>,
            );
          }

          case 'icon_block': {
            return wrapBlock(
              block,
              <div className={surfaceClasses(block.style, 'rounded-[var(--is-radius,10px)] border border-border bg-card p-5')}>
                <div className="flex items-start gap-3">
                  <div className="pt-0.5">{renderIcon(block.icon)}</div>
                  <div>
                    <h3 className="text-base font-semibold text-foreground">{block.title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{block.description}</p>
                  </div>
                </div>
              </div>,
            );
          }

          case 'button_group': {
            return wrapBlock(
              block,
              <div
                className={cn(
                  'flex flex-wrap gap-3',
                  block.align === 'center' && 'justify-center',
                  surfaceClasses(block.style),
                )}
              >
                {block.buttons.map((btn) => {
                  const safe = sanitizePublicHref(btn.href) ?? '#';
                  const cls =
                    btn.variant === 'primary'
                      ? 'inline-flex items-center rounded-[var(--is-radius,10px)] bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90'
                      : btn.variant === 'outline'
                        ? 'inline-flex items-center rounded-[var(--is-radius,10px)] border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-popover'
                        : 'inline-flex items-center rounded-[var(--is-radius,10px)] px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-popover hover:text-foreground';
                  return (
                    <a
                      key={btn.id}
                      href={safe}
                      onClick={(e) => handleLinkClick(safe, e)}
                      className={cls}
                    >
                      {btn.label}
                    </a>
                  );
                })}
              </div>,
            );
          }

          case 'banner': {
            const ctaHref = block.ctaHref && block.ctaLabel ? sanitizePublicHref(block.ctaHref) : null;
            return wrapBlock(
              block,
              <div
                className={cn(
                  'flex flex-wrap items-center justify-between gap-3 rounded-[var(--is-radius,10px)] border border-border px-4 py-3 text-sm',
                  block.tone === 'highlight' ? 'bg-popover text-foreground' : 'bg-card text-muted-foreground',
                )}
              >
                <span>{block.text}</span>
                {ctaHref && block.ctaLabel ? (
                  <a
                    href={ctaHref}
                    onClick={(e) => handleLinkClick(ctaHref, e)}
                    className="inline-flex items-center rounded-md border border-border px-3 py-1 text-xs font-medium text-foreground hover:bg-background"
                  >
                    {block.ctaLabel}
                  </a>
                ) : null}
              </div>,
            );
          }

          case 'service_admin_card': {
            const p = site.ownerProfile;
            if (!p.enabled && !onSelectBlock) return null;
            const initials = (p.displayName || p.username).slice(0, 2).toUpperCase();
            const accentHex = p.accentColorHex ? normalizeHexColor(p.accentColorHex, '#27272a') : '#27272a';
            const bannerStyle: CSSProperties = { backgroundColor: accentHex };
            const safeProfile = p.profileUrl ? sanitizePublicHref(p.profileUrl) : null;

            return wrapBlock(
              block,
              <section className={cn('overflow-hidden rounded-[var(--is-radius,10px)] border border-border bg-card', !p.enabled && 'opacity-50')}>
                {!block.compact ? (
                  <div className="relative h-16 w-full border-b border-border bg-popover" style={bannerStyle}>
                    {p.bannerUrl ? (
                      <img src={p.bannerUrl} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                    ) : null}
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center gap-4 px-5 py-4">
                  <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-popover text-sm font-semibold text-foreground">
                    {p.avatarUrl ? (
                      <img src={p.avatarUrl} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                    ) : (
                      initials
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">{p.displayName}</span>
                      <span className="rounded-md border border-border bg-popover px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                        {block.headingOverride ?? p.roleLabel}
                      </span>
                    </div>
                    <p className="font-mono text-xs text-muted-foreground">@{p.username}</p>
                    {(block.descriptionOverride ?? p.bio) ? (
                      <p className="pt-1 text-sm text-muted-foreground">{block.descriptionOverride ?? p.bio}</p>
                    ) : null}
                  </div>
                  {safeProfile ? (
                    <a
                      href={safeProfile}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center rounded-[var(--is-radius,10px)] border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-popover"
                    >
                      Profile
                    </a>
                  ) : null}
                </div>
              </section>,
            );
          }

          case 'apply_portal': {
            if (renderApplyPortal) {
              return wrapBlock(block, renderApplyPortal(block));
            }
            return wrapBlock(
              block,
              <section className={surfaceClasses(block.style, 'rounded-[var(--is-radius,10px)] border border-border bg-card p-6 space-y-3')}>
                <h2 className="text-xl font-semibold text-foreground">{block.signedOutHeading}</h2>
                <p className="text-sm leading-relaxed text-muted-foreground">{block.signedOutBody}</p>
                <p className="text-xs text-muted-foreground">{block.disclosureCopy}</p>
                <div className="pt-1">
                  <span className="inline-flex items-center rounded-[var(--is-radius,10px)] bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
                    {block.signInButtonLabel}
                  </span>
                </div>
              </section>,
            );
          }

          case 'shared_section': {
            const seen = new Set(seenSharedIds ?? []);
            if (seen.has(block.sharedSectionId)) return null;
            const sec = site.sharedSections.find((s) => s.id === block.sharedSectionId);
            if (!sec) {
              return onSelectBlock
                ? wrapBlock(
                    block,
                    <div className="rounded-md border border-dashed border-amber-500/40 p-4 text-xs text-amber-300">
                      Missing shared section ({block.sharedSectionId})
                    </div>,
                  )
                : null;
            }
            seen.add(block.sharedSectionId);
            return wrapBlock(
              block,
              <div className="space-y-4">
                <SiteBlockView
                  blocks={sec.blocks}
                  site={site}
                  media={media}
                  devicePreview={devicePreview}
                  onNavigate={onNavigate}
                  renderApplyPortal={renderApplyPortal}
                  depth={depth + 1}
                  seenSharedIds={seen}
                />
              </div>,
            );
          }
        }
      })}
    </>
  );
}
