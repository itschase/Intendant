import { intendantBrandMark } from './intendant-brand';
import { normalizeOwnerLinks, ownerDecorationUrl, safeOwnerHttps } from './site-access';
import {
  normalizeHexColor,
  resolveServiceAdminCardCopy,
  sanitizePublicHref,
  type PageDocument,
  type SiteBlock,
  type SiteBlockStyle,
  type SiteDocument,
  type SiteIconName,
  type SiteResponsiveProps,
  type SiteRichTextSpan,
  type SiteThemeTokens,
} from './site-pages';

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeCssId(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_-]/g, '_');
}

function paddingRem(scale: SiteResponsiveProps['paddingY'] | SiteResponsiveProps['paddingX']): string {
  switch (scale) {
    case 'none': return '0';
    case 'sm': return '0.75rem';
    case 'md': return '1.5rem';
    case 'lg': return '2.5rem';
    case 'xl': return '4rem';
    default: return '';
  }
}

function gapRem(gap: SiteResponsiveProps['gap']): string {
  switch (gap) {
    case 'sm': return '0.75rem';
    case 'lg': return '2rem';
    default: return '1.25rem';
  }
}

function iconSvg(name: SiteIconName | null | undefined): string {
  const attrs = 'width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  switch (name) {
    case 'shield':
      return `<svg ${attrs}><path d="M12 3l8 4v5c0 5-3.5 9-8 10-4.5-1-8-5-8-10V7l8-4z"/></svg>`;
    case 'bell':
      return `<svg ${attrs}><path d="M10 5a2 2 0 1 1 4 0a7 7 0 0 1 4 6v3a4 4 0 0 0 2 3h-16a4 4 0 0 0 2-3v-3a7 7 0 0 1 4-6"/><path d="M9 17v1a3 3 0 0 0 6 0v-1"/></svg>`;
    case 'layers':
      return `<svg ${attrs}><path d="M12 4l8 4-8 4-8-4 8-4"/><path d="M4 12l8 4 8-4"/><path d="M4 16l8 4 8-4"/></svg>`;
    case 'users':
      return `<svg ${attrs}><circle cx="9" cy="7" r="4"/><path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/><path d="M21 21v-2a4 4 0 0 0-3-3.85"/></svg>`;
    case 'sparkles':
      return `<svg ${attrs}><path d="M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3z"/><path d="M19 14l.9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9L19 14z"/></svg>`;
    case 'check':
      return `<svg ${attrs}><path d="M5 12l5 5l10 -10"/></svg>`;
    case 'terminal':
      return `<svg ${attrs}><path d="M5 7l5 5-5 5"/><path d="M12 19h7"/></svg>`;
    case 'lock':
      return `<svg ${attrs}><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 1 1 8 0v4"/></svg>`;
    case 'globe':
      return `<svg ${attrs}><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8"/><path d="M3.6 15h16.8"/><path d="M11.5 3a17 17 0 0 0 0 18"/><path d="M12.5 3a17 17 0 0 1 0 18"/></svg>`;
    case 'palette':
      return `<svg ${attrs}><path d="M12 3a9 9 0 1 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.3-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.2a4.8 4.8 0 0 0 4.8-4.8C22 6.5 17.5 3 12 3z"/></svg>`;
    default:
      return '';
  }
}

export function buildStaticSiteStylesheet(theme: SiteThemeTokens): string {
  const bg = normalizeHexColor(theme.backgroundHex, '#09090b');
  const surface = normalizeHexColor(theme.surfaceHex, '#121215');
  const popover = normalizeHexColor(theme.popoverHex, '#18181b');
  const text = normalizeHexColor(theme.textHex, '#fafafa');
  const muted = normalizeHexColor(theme.mutedTextHex, '#a1a1aa');
  const border = normalizeHexColor(theme.borderHex, '#27272a');
  const accent = normalizeHexColor(theme.accentHex, '#fafafa');
  const accentText = normalizeHexColor(theme.accentTextHex, '#09090b');
  const maxWidthPx = theme.maxWidth === 'narrow' ? '820px' : theme.maxWidth === 'wide' ? '1280px' : '1080px';
  const spaceUnit = theme.spacingScale === 'compact' ? '0.85' : theme.spacingScale === 'relaxed' ? '1.2' : '1';
  const baseFontSize = theme.fontScale === 'sm' ? '14px' : theme.fontScale === 'lg' ? '17px' : '15px';

  return `
:root {
  --is-bg: ${bg};
  --is-surface: ${surface};
  --is-popover: ${popover};
  --is-text: ${text};
  --is-muted: ${muted};
  --is-border: ${border};
  --is-accent: ${accent};
  --is-accent-fg: ${accentText};
  --is-radius: ${theme.radiusPx}px;
  --is-max-w: ${maxWidthPx};
  --is-space: ${spaceUnit};
  color-scheme: dark;
}
*, *::before, *::after { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: var(--is-bg);
  color: var(--is-text);
  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: ${baseFontSize};
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}
a { color: inherit; text-decoration: none; }
a:focus-visible, button:focus-visible, summary:focus-visible {
  outline: 2px solid var(--is-accent);
  outline-offset: 2px;
}
img { max-width: 100%; height: auto; display: block; }
.is-skip-link {
  position: absolute; left: -9999px; top: 0;
  background: var(--is-accent); color: var(--is-accent-fg);
  padding: 0.5rem 0.75rem; border-radius: 6px; font-weight: 600; z-index: 50;
}
.is-skip-link:focus { left: 1rem; top: 1rem; }
.is-header {
  position: sticky; top: 0; z-index: 30;
  border-bottom: 1px solid var(--is-border);
  background: color-mix(in srgb, var(--is-bg) 90%, transparent);
  backdrop-filter: blur(8px);
}
.is-header-inner, .is-main, .is-footer-inner {
  width: 100%; max-width: var(--is-max-w); margin: 0 auto; padding-left: 1.25rem; padding-right: 1.25rem;
}
.is-header-inner {
  min-height: 3.5rem; display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap;
}
.is-brand { display: inline-flex; align-items: center; gap: 0.6rem; font-weight: 600; font-size: 0.95rem; letter-spacing: -0.01em; }
.is-brand-mark {
  width: 1.75rem; height: 1.75rem; border-radius: 6px;
  border: 1px solid var(--is-border); background: var(--is-popover);
  display: inline-flex; align-items: center; justify-content: center;
  font-size: 0.85rem; font-weight: 700;
}
.is-nav { display: flex; align-items: center; gap: 0.35rem; flex-wrap: wrap; }
.is-nav-link {
  padding: 0.4rem 0.75rem; border-radius: var(--is-radius); font-size: 0.875rem;
  color: var(--is-muted); transition: color 0.15s, background-color 0.15s;
}
.is-nav-link:hover, .is-nav-link[aria-current="page"] {
  color: var(--is-text); background: var(--is-popover);
}
.is-main { padding-top: calc(2.25rem * var(--is-space)); padding-bottom: calc(3.5rem * var(--is-space)); display: flex; flex-direction: column; gap: calc(1.75rem * var(--is-space)); }
.is-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 0.5rem;
  padding: 0.55rem 1rem; border-radius: var(--is-radius); font-size: 0.875rem; font-weight: 500;
  border: 1px solid transparent; transition: opacity 0.15s, background-color 0.15s;
}
.is-btn:hover { opacity: 0.92; }
.is-btn-primary { background: var(--is-accent); color: var(--is-accent-fg); }
.is-btn-outline { background: transparent; color: var(--is-text); border-color: var(--is-border); }
.is-btn-outline:hover { background: var(--is-popover); }
.is-btn-ghost { background: transparent; color: var(--is-muted); }
.is-btn-ghost:hover { color: var(--is-text); background: var(--is-popover); }
.is-hero { display: flex; flex-direction: column; gap: 1rem; padding: calc(1.75rem * var(--is-space)) 0; }
.is-hero.align-center { align-items: center; text-align: center; }
.is-eyebrow { font-size: 0.75rem; font-weight: 500; letter-spacing: 0.04em; color: var(--is-muted); }
.is-h1 { margin: 0; font-size: clamp(1.9rem, 3.8vw, 2.75rem); line-height: 1.12; letter-spacing: -0.025em; font-weight: 600; max-width: 24ch; }
.is-h2 { margin: 0; font-size: clamp(1.35rem, 2.4vw, 1.75rem); line-height: 1.2; letter-spacing: -0.02em; font-weight: 600; }
.is-h3 { margin: 0; font-size: 1.125rem; line-height: 1.3; font-weight: 600; }
.is-h4 { margin: 0; font-size: 1rem; line-height: 1.35; font-weight: 600; }
.is-subtitle { margin: 0; color: var(--is-muted); font-size: 1.05rem; max-width: 60ch; }
.is-cta-row { display: flex; flex-wrap: wrap; gap: 0.75rem; margin-top: 0.4rem; }
.is-hero.align-center .is-cta-row { justify-content: center; }
.is-surface-card {
  background: var(--is-surface); border: 1px solid var(--is-border);
  border-radius: var(--is-radius); padding: 1.25rem;
}
.is-surface-muted { background: var(--is-popover); border-radius: var(--is-radius); padding: 1.25rem; }
.is-surface-bordered { border: 1px solid var(--is-border); border-radius: var(--is-radius); padding: 1.25rem; }
.is-grid { display: grid; gap: 1rem; }
.is-grid-cols-1 { grid-template-columns: minmax(0, 1fr); }
.is-grid-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.is-grid-cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.is-grid-cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.is-stack { display: flex; flex-direction: column; gap: 1rem; }
.is-row { display: flex; flex-wrap: wrap; gap: 1rem; align-items: stretch; }
.is-card-head { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; margin-bottom: 0.5rem; }
.is-tag {
  display: inline-flex; align-items: center; padding: 0.15rem 0.5rem;
  font-size: 0.72rem; border-radius: 6px; background: var(--is-popover);
  border: 1px solid var(--is-border); color: var(--is-muted);
}
.is-richtext p { margin: 0 0 0.75rem; color: var(--is-muted); }
.is-richtext p:last-child { margin-bottom: 0; }
.is-richtext a { color: var(--is-text); text-decoration: underline; text-underline-offset: 3px; }
.is-richtext code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.85em; background: var(--is-popover); padding: 0.1rem 0.3rem; border-radius: 4px; }
.is-richtext blockquote { margin: 0 0 0.75rem; padding-left: 1rem; border-left: 2px solid var(--is-border); color: var(--is-muted); }
.is-list { margin: 0; padding-left: 1.25rem; display: flex; flex-direction: column; gap: 0.5rem; color: var(--is-muted); }
.is-list strong { color: var(--is-text); font-weight: 500; }
.is-divider { border: 0; border-top: 1px solid var(--is-border); margin: 0.5rem 0; width: 100%; }
.is-faq-list { display: flex; flex-direction: column; gap: 0.65rem; margin-top: 0.75rem; }
.is-faq-item { border: 1px solid var(--is-border); border-radius: var(--is-radius); background: var(--is-surface); }
.is-faq-item summary { cursor: pointer; padding: 0.85rem 1rem; font-weight: 500; list-style: none; display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; }
.is-faq-item summary::-webkit-details-marker { display: none; }
.is-faq-answer { padding: 0 1rem 0.9rem; color: var(--is-muted); font-size: 0.925rem; border-top: 1px solid var(--is-border); padding-top: 0.75rem; }
.is-media-frame { overflow: hidden; border-radius: var(--is-radius); border: 1px solid var(--is-border); background: var(--is-popover); }
.is-media-frame img { width: 100%; height: 100%; }
.is-figure { margin: 0; display: flex; flex-direction: column; gap: 0.45rem; }
.is-figcaption { font-size: 0.8rem; color: var(--is-muted); }
.is-banner { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.85rem 1.15rem; border-radius: var(--is-radius); border: 1px solid var(--is-border); background: var(--is-surface); }
.is-admin-card { overflow: hidden; border: 1px solid var(--is-border); border-radius: var(--is-radius); background: var(--is-surface); }
.is-admin-banner { height: 4.5rem; width: 100%; background: var(--is-popover); border-bottom: 1px solid var(--is-border); }
.is-admin-body { padding: 1rem 1.25rem; display: flex; flex-wrap: wrap; align-items: center; gap: 1rem; }
.is-admin-avatar {
  width: 3rem; height: 3rem; border-radius: 9999px; border: 1px solid var(--is-border);
  background: var(--is-popover); display: flex; align-items: center; justify-content: center;
  font-weight: 600; overflow: hidden; flex-shrink: 0;
}
.is-footer { border-top: 1px solid var(--is-border); margin-top: auto; padding: 2rem 0 2.5rem; color: var(--is-muted); font-size: 0.85rem; }
.is-footer-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 1.5rem; margin-bottom: 1.5rem; }
.is-footer h4 { margin: 0 0 0.6rem; color: var(--is-text); font-size: 0.85rem; font-weight: 600; }
.is-footer ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.4rem; }
.is-footer a:hover { color: var(--is-text); }
@media (max-width: 960px) {
  .is-grid-cols-3, .is-grid-cols-4 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .is-hide-tablet { display: none !important; }
}
@media (max-width: 640px) {
  .is-grid-cols-2, .is-grid-cols-3, .is-grid-cols-4 { grid-template-columns: minmax(0, 1fr); }
  .is-hide-mobile { display: none !important; }
}
@media (min-width: 961px) {
  .is-hide-desktop { display: none !important; }
}
`.trim();
}

function renderRichSpans(spans: SiteRichTextSpan[]): string {
  return spans
    .map((span) => {
      let inner = escapeHtml(span.text);
      if (span.code) inner = `<code>${inner}</code>`;
      if (span.bold) inner = `<strong>${inner}</strong>`;
      if (span.italic) inner = `<em>${inner}</em>`;
      if (span.href) {
        const safe = sanitizePublicHref(span.href);
        if (safe) {
          const isExternal = safe.startsWith('http');
          const rel = isExternal ? ' rel="noopener noreferrer"' : '';
          inner = `<a href="${escapeHtml(safe)}"${rel}>${inner}</a>`;
        }
      }
      return inner;
    })
    .join('');
}

function styleSurfaceClass(style?: SiteBlockStyle): string {
  switch (style?.surfaceVariant) {
    case 'card': return 'is-surface-card';
    case 'muted': return 'is-surface-muted';
    case 'bordered': return 'is-surface-bordered';
    default: return '';
  }
}

function visibilityClasses(style?: SiteBlockStyle): string {
  const cls: string[] = [];
  if (style?.desktop?.hidden) cls.push('is-hide-desktop');
  if (style?.tablet?.hidden) cls.push('is-hide-tablet');
  if (style?.mobile?.hidden) cls.push('is-hide-mobile');
  return cls.join(' ');
}

function buildInlineResponsiveStyle(id: string, style?: SiteBlockStyle): { inline: string; mediaCss: string } {
  if (!style) return { inline: '', mediaCss: '' };
  const declarations: string[] = [];
  if (style.desktop?.paddingY) declarations.push(`padding-top:${paddingRem(style.desktop.paddingY)};padding-bottom:${paddingRem(style.desktop.paddingY)}`);
  if (style.desktop?.paddingX) declarations.push(`padding-left:${paddingRem(style.desktop.paddingX)};padding-right:${paddingRem(style.desktop.paddingX)}`);
  if (style.desktop?.align === 'center') declarations.push('text-align:center');
  if (style.radius && style.radius !== 'inherit') {
    const r = style.radius === 'none' ? '0px' : style.radius === 'sm' ? '4px' : style.radius === 'md' ? '8px' : '14px';
    declarations.push(`border-radius:${r}`);
  }
  const safeId = safeCssId(id);
  const mediaParts: string[] = [];
  if (style.tablet?.paddingY) {
    mediaParts.push(`@media (max-width:960px){[data-block-id="${safeId}"]{padding-top:${paddingRem(style.tablet.paddingY)};padding-bottom:${paddingRem(style.tablet.paddingY)};}}`);
  }
  if (style.mobile?.paddingY) {
    mediaParts.push(`@media (max-width:640px){[data-block-id="${safeId}"]{padding-top:${paddingRem(style.mobile.paddingY)};padding-bottom:${paddingRem(style.mobile.paddingY)};}}`);
  }
  return { inline: declarations.join(';'), mediaCss: mediaParts.join('') };
}

export interface RenderPageHtmlOptions {
  site: SiteDocument;
  page: { slug: string; doc: PageDocument };
  resolveMediaUrl: (assetId: string) => string | null;
  cssHref: string;
  liveAppOrigin?: string | null;
  canonOrigin?: string | null;
}

export function renderStaticPageHtml(opts: RenderPageHtmlOptions): string {
  const { site, page, resolveMediaUrl, cssHref, liveAppOrigin, canonOrigin } = opts;
  const doc = page.doc;
  const theme: SiteThemeTokens = { ...site.theme, ...(doc.themeOverride ?? {}) };
  const layout = site.layout;
  const hideHeader = Boolean(doc.layoutOverride?.useBlankLayout || doc.layoutOverride?.hideHeader);
  const hideFooter = Boolean(doc.layoutOverride?.useBlankLayout || doc.layoutOverride?.hideFooter);

  const pageCssChunks: string[] = [];
  const seenShared = new Set<string>();

  const renderBlock = (block: SiteBlock): string => {
    const idAttr = `data-block-id="${escapeHtml(safeCssId(block.id))}"`;
    const surf = styleSurfaceClass(block.style);
    const vis = visibilityClasses(block.style);
    const { inline, mediaCss } = buildInlineResponsiveStyle(block.id, block.style);
    if (mediaCss) pageCssChunks.push(mediaCss);
    const styleAttr = inline ? ` style="${escapeHtml(inline)}"` : '';
    const wrapperClass = [surf, vis].filter(Boolean).join(' ');

    switch (block.type) {
      case 'hero': {
        const alignCls = block.align === 'center' ? 'is-hero align-center' : 'is-hero';
        const imgUrl = block.mediaAssetId ? resolveMediaUrl(block.mediaAssetId) : null;
        const ctas = [
          block.primaryCta ? { ...block.primaryCta, variant: 'primary' as const } : null,
          block.secondaryCta ? { ...block.secondaryCta, variant: 'outline' as const } : null,
        ].filter((c): c is NonNullable<typeof c> => Boolean(c));
        const ctaHtml = ctas.length
          ? `<div class="is-cta-row">${ctas
              .map((c) => {
                const href = sanitizePublicHref(c.href) ?? '#';
                const targetHref = href === '/apply' || href === '/app' || href === '/api/auth/login'
                  ? liveAppOrigin ? `${liveAppOrigin.replace(/\/+$/, '')}${href}` : href
                  : href;
                return `<a class="is-btn is-btn-${c.variant}" href="${escapeHtml(targetHref)}">${escapeHtml(c.label)}</a>`;
              })
              .join('')}</div>`
          : '';
        const mediaHtml = imgUrl
          ? `<div class="is-media-frame" style="margin-top:0.75rem"><img src="${escapeHtml(imgUrl)}" alt="${block.mediaDecorative ? '' : escapeHtml(block.mediaAlt ?? '')}" /></div>`
          : '';
        return `<section ${idAttr} class="${escapeHtml([alignCls, wrapperClass].filter(Boolean).join(' '))}"${styleAttr}>${
          block.eyebrow ? `<div class="is-eyebrow">${escapeHtml(block.eyebrow)}</div>` : ''
        }<h1 class="is-h1">${escapeHtml(block.title)}</h1><p class="is-subtitle">${escapeHtml(block.subtitle)}</p>${ctaHtml}${mediaHtml}</section>`;
      }
      case 'heading': {
        const tag = `h${block.level}`;
        return `<${tag} ${idAttr} class="${escapeHtml([`is-h${block.level}`, wrapperClass].filter(Boolean).join(' '))}"${styleAttr}>${escapeHtml(block.text)}</${tag}>`;
      }
      case 'rich_text': {
        const nodesHtml = block.nodes
          .map((node) => {
            if (node.kind === 'heading') {
              const lvl = node.level ?? 3;
              return `<h${lvl} class="is-h${lvl}">${renderRichSpans(node.spans)}</h${lvl}>`;
            }
            if (node.kind === 'quote') {
              return `<blockquote>${renderRichSpans(node.spans)}</blockquote>`;
            }
            if (node.kind === 'bullet_list' || node.kind === 'ordered_list') {
              const tag = node.kind === 'ordered_list' ? 'ol' : 'ul';
              const items = (node.items ?? [node.spans]).map((item) => `<li>${renderRichSpans(item)}</li>`).join('');
              return `<${tag} class="is-list">${items}</${tag}>`;
            }
            return `<p>${renderRichSpans(node.spans)}</p>`;
          })
          .join('');
        return `<div ${idAttr} class="${escapeHtml(['is-richtext', wrapperClass].filter(Boolean).join(' '))}"${styleAttr}>${nodesHtml}</div>`;
      }
      case 'list': {
        const tag = block.ordered ? 'ol' : 'ul';
        const itemsHtml = block.items
          .map((item) => {
            const href = item.linkHref ? sanitizePublicHref(item.linkHref) : null;
            const label = href ? `<a href="${escapeHtml(href)}"><strong>${escapeHtml(item.title)}</strong></a>` : `<strong>${escapeHtml(item.title)}</strong>`;
            const detail = item.detail ? ` — ${escapeHtml(item.detail)}` : '';
            return `<li>${label}${detail}</li>`;
          })
          .join('');
        return `<${tag} ${idAttr} class="${escapeHtml(['is-list', wrapperClass].filter(Boolean).join(' '))}"${styleAttr}>${itemsHtml}</${tag}>`;
      }
      case 'callout': {
        const cls = [surf || 'is-surface-card', vis].filter(Boolean).join(' ');
        const cta = block.cta ? sanitizePublicHref(block.cta.href) : null;
        const ctaHtml = cta && block.cta ? `<div class="is-cta-row"><a class="is-btn is-btn-outline" href="${escapeHtml(cta)}">${escapeHtml(block.cta.label)}</a></div>` : '';
        return `<aside ${idAttr} class="${escapeHtml(cls)}"${styleAttr}><h3 class="is-h3">${escapeHtml(block.title)}</h3><p style="margin:0.4rem 0 0;color:var(--is-muted)">${escapeHtml(block.body)}</p>${ctaHtml}</aside>`;
      }
      case 'card': {
        const cls = [surf || 'is-surface-card', vis].filter(Boolean).join(' ');
        const iconHtml = block.iconName ? `<span style="color:var(--is-muted)">${iconSvg(block.iconName)}</span>` : '';
        const tagHtml = block.tag ? `<span class="is-tag">${escapeHtml(block.tag)}</span>` : '';
        const imgUrl = block.imageAssetId ? resolveMediaUrl(block.imageAssetId) : null;
        const imgHtml = imgUrl ? `<div class="is-media-frame" style="margin-bottom:0.75rem"><img src="${escapeHtml(imgUrl)}" alt="${block.imageDecorative ? '' : escapeHtml(block.imageAlt ?? '')}" /></div>` : '';
        const ctaHref = block.cta ? sanitizePublicHref(block.cta.href) : null;
        const ctaHtml = ctaHref && block.cta ? `<div class="is-cta-row" style="margin-top:0.85rem"><a class="is-btn is-btn-outline" href="${escapeHtml(ctaHref)}">${escapeHtml(block.cta.label)}</a></div>` : '';
        const childrenHtml = block.children?.length ? `<div class="is-stack" style="margin-top:0.75rem">${block.children.map(renderBlock).join('')}</div>` : '';
        return `<article ${idAttr} class="${escapeHtml(cls)}"${styleAttr}>${imgHtml}${
          (block.eyebrow || iconHtml || tagHtml)
            ? `<div class="is-card-head"><span class="is-eyebrow">${escapeHtml(block.eyebrow ?? '')}</span><div style="display:flex;align-items:center;gap:0.4rem">${tagHtml}${iconHtml}</div></div>`
            : ''
        }<h3 class="is-h3">${escapeHtml(block.title)}</h3><p style="margin:0.45rem 0 0;color:var(--is-muted);font-size:0.92rem">${escapeHtml(block.description)}</p>${childrenHtml}${ctaHtml}</article>`;
      }
      case 'container': {
        const layoutCls =
          block.direction === 'grid'
            ? `is-grid is-grid-cols-${block.columnsDesktop}`
            : block.direction === 'row'
              ? 'is-row'
              : 'is-stack';
        const gap = block.style?.desktop?.gap ? `gap:${gapRem(block.style.desktop.gap)}` : '';
        const combinedStyle = [inline, gap].filter(Boolean).join(';');
        return `<div ${idAttr} class="${escapeHtml([layoutCls, wrapperClass].filter(Boolean).join(' '))}"${combinedStyle ? ` style="${escapeHtml(combinedStyle)}"` : ''}>${block.children.map(renderBlock).join('')}</div>`;
      }
      case 'divider': {
        const margin = block.spacing === 'sm' ? '0.5rem 0' : block.spacing === 'lg' ? '1.75rem 0' : '1rem 0';
        return `<hr ${idAttr} class="${escapeHtml(['is-divider', vis].filter(Boolean).join(' '))}" style="margin:${margin}" />`;
      }
      case 'spacer': {
        return `<div ${idAttr} class="${escapeHtml(vis)}" style="height:${block.heightPx}px" aria-hidden="true"></div>`;
      }
      case 'image': {
        const url = block.assetId ? resolveMediaUrl(block.assetId) : null;
        if (!url) return '';
        const ratio = block.aspect !== 'auto' ? `aspect-ratio:${block.aspect.replace(':', '/')};` : '';
        const pos = `object-position:${Math.max(0, Math.min(100, block.focalX))}% ${Math.max(0, Math.min(100, block.focalY))}%;object-fit:${block.objectFit};`;
        const caption = block.caption ? `<figcaption class="is-figcaption">${escapeHtml(block.caption)}</figcaption>` : '';
        return `<figure ${idAttr} class="${escapeHtml(['is-figure', wrapperClass].filter(Boolean).join(' '))}"${styleAttr}><div class="is-media-frame" style="${ratio}"><img src="${escapeHtml(url)}" alt="${block.decorative ? '' : escapeHtml(block.alt)}" style="${pos}" /></div>${caption}</figure>`;
      }
      case 'gallery': {
        const figs = block.items
          .map((item) => {
            const url = item.assetId ? resolveMediaUrl(item.assetId) : null;
            if (!url) return '';
            const pos = `object-position:${Math.max(0, Math.min(100, item.focalX))}% ${Math.max(0, Math.min(100, item.focalY))}%;object-fit:cover;`;
            const cap = item.caption ? `<figcaption class="is-figcaption">${escapeHtml(item.caption)}</figcaption>` : '';
            return `<figure class="is-figure"><div class="is-media-frame" style="aspect-ratio:4/3"><img src="${escapeHtml(url)}" alt="${item.decorative ? '' : escapeHtml(item.alt)}" style="${pos}" /></div>${cap}</figure>`;
          })
          .join('');
        return `<div ${idAttr} class="${escapeHtml([`is-grid is-grid-cols-${block.columns}`, wrapperClass].filter(Boolean).join(' '))}"${styleAttr}>${figs}</div>`;
      }
      case 'faq': {
        const heading = block.heading ? `<h2 class="is-h2">${escapeHtml(block.heading)}</h2>` : '';
        const items = block.items
          .map(
            (it) => `<details class="is-faq-item"><summary><span>${escapeHtml(it.question)}</span><span aria-hidden="true">+</span></summary><div class="is-faq-answer">${escapeHtml(it.answer)}</div></details>`,
          )
          .join('');
        return `<section ${idAttr} class="${escapeHtml(wrapperClass)}"${styleAttr}>${heading}<div class="is-faq-list">${items}</div></section>`;
      }
      case 'tag_group': {
        const tags = block.items.map((it) => `<span class="is-tag">${escapeHtml(it.label)}</span>`).join('');
        return `<div ${idAttr} class="${escapeHtml(['is-row', wrapperClass].filter(Boolean).join(' '))}" style="gap:0.5rem" ${styleAttr}>${tags}</div>`;
      }
      case 'icon_block': {
        return `<div ${idAttr} class="${escapeHtml([surf || 'is-surface-card', vis].filter(Boolean).join(' '))}"${styleAttr}><div style="display:flex;align-items:flex-start;gap:0.75rem"><span style="color:var(--is-muted);padding-top:0.15rem">${iconSvg(block.icon)}</span><div><h3 class="is-h3">${escapeHtml(block.title)}</h3><p style="margin:0.35rem 0 0;color:var(--is-muted);font-size:0.9rem">${escapeHtml(block.description)}</p></div></div></div>`;
      }
      case 'button_group': {
        const justify = block.align === 'center' ? 'justify-content:center;' : '';
        const btns = block.buttons
          .map((b) => {
            const safe = sanitizePublicHref(b.href) ?? '#';
            const target = safe === '/apply' || safe === '/app' || safe === '/api/auth/login'
              ? liveAppOrigin ? `${liveAppOrigin.replace(/\/+$/, '')}${safe}` : safe
              : safe;
            return `<a class="is-btn is-btn-${b.variant}" href="${escapeHtml(target)}">${escapeHtml(b.label)}</a>`;
          })
          .join('');
        return `<div ${idAttr} class="${escapeHtml(['is-cta-row', wrapperClass].filter(Boolean).join(' '))}" style="${justify}${escapeHtml(inline)}">${btns}</div>`;
      }
      case 'banner': {
        const cta = block.ctaHref && block.ctaLabel ? sanitizePublicHref(block.ctaHref) : null;
        return `<div ${idAttr} class="${escapeHtml(['is-banner', vis].filter(Boolean).join(' '))}"${styleAttr}><span>${escapeHtml(block.text)}</span>${cta && block.ctaLabel ? `<a class="is-btn is-btn-outline" href="${escapeHtml(cta)}">${escapeHtml(block.ctaLabel)}</a>` : ''}</div>`;
      }
      case 'service_admin_card': {
        const p = site.ownerProfile;
        if (!p.enabled) return '';
        const initials = (p.displayName || p.username).slice(0, 2).toUpperCase();
        const accent = p.accentColorHex ? `background-color:${escapeHtml(normalizeHexColor(p.accentColorHex, '#27272a'))};` : '';
        const banner = safeOwnerHttps(p.bannerUrl);
        const avatar = safeOwnerHttps(p.avatarUrl);
        const frame = ownerDecorationUrl(p.avatarDecorationAsset);
        const bannerImg = banner ? `<img src="${escapeHtml(banner)}" alt="" referrerpolicy="no-referrer" style="width:100%;height:100%;object-fit:cover" />` : '';
        const avatarImg = avatar ? `<img src="${escapeHtml(avatar)}" alt="" referrerpolicy="no-referrer" style="width:100%;height:100%;object-fit:cover" />` : escapeHtml(initials);
        const frameImg = frame ? `<img src="${escapeHtml(frame)}" alt="" referrerpolicy="no-referrer" style="pointer-events:none;position:absolute;top:-15%;left:-15%;width:130%;max-width:none;height:130%" />` : '';
        const profileUrl = safeOwnerHttps(p.profileUrl);
        const links = normalizeOwnerLinks(p.socialLinks).map(link => `<a class="is-btn is-btn-outline" href="${escapeHtml(link.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(link.label)}</a>`).join('');
        const standalone = profileUrl ? `<a class="is-btn is-btn-outline" href="${escapeHtml(profileUrl)}" target="_blank" rel="noopener noreferrer">Profile</a>` : '';
        const { roleLabel, bio } = resolveServiceAdminCardCopy(block, p);
        return `<section ${idAttr} class="${escapeHtml(['is-admin-card', vis].filter(Boolean).join(' '))}"${styleAttr}><details><summary class="is-admin-body"><span style="position:relative"><span class="is-admin-avatar">${avatarImg}</span>${frameImg}</span><span><strong>${escapeHtml(p.displayName)}</strong><br><span style="color:var(--is-muted)">@${escapeHtml(p.username)}</span></span></summary><div class="is-admin-banner" style="${accent}">${bannerImg}</div><div class="is-admin-body"><span class="is-tag">${escapeHtml(roleLabel)}</span>${bio ? `<p>${escapeHtml(bio)}</p>` : ''}${links}${standalone}</div></details></section>`;
      }

      case 'apply_portal': {
        const originBase = (liveAppOrigin ?? '').replace(/\/+$/, '');
        const signInTarget = `${originBase}/api/auth/login?returnTo=/apply`;
        const applyTarget = `${originBase}/apply`;
        return `<section ${idAttr} class="${escapeHtml(['is-surface-card', vis].filter(Boolean).join(' '))}"${styleAttr}><h2 class="is-h2">${escapeHtml(block.signedOutHeading)}</h2><p style="margin:0.6rem 0 0;color:var(--is-muted)">${escapeHtml(block.signedOutBody)}</p><p style="margin:0.65rem 0 0;color:var(--is-muted);font-size:0.85rem">${escapeHtml(block.disclosureCopy)}</p><div class="is-cta-row" style="margin-top:1rem"><a class="is-btn is-btn-primary" href="${escapeHtml(signInTarget)}">${escapeHtml(block.signInButtonLabel)}</a>${originBase ? `<a class="is-btn is-btn-outline" href="${escapeHtml(applyTarget)}">Open application portal</a>` : ''}</div></section>`;
      }
      case 'shared_section': {
        if (seenShared.has(block.sharedSectionId)) return '';
        const sec = site.sharedSections.find((s) => s.id === block.sharedSectionId);
        if (!sec) return '';
        seenShared.add(block.sharedSectionId);
        const rendered = `<section ${idAttr} class="${escapeHtml(wrapperClass)}"${styleAttr}>${sec.blocks.map(renderBlock).join('')}</section>`;
        seenShared.delete(block.sharedSectionId);
        return rendered;
      }
    }
  };

  const blocksHtml = doc.blocks.map(renderBlock).join('\n');

  const navLinks = layout.headerNav
    .filter((item) => item.visibility === 'always' || item.visibility === 'signed_out')
    .map((item) => {
      const safe = sanitizePublicHref(item.href) ?? '/';
      const active = safe === page.slug ? ' aria-current="page"' : '';
      return `<a class="is-nav-link" href="${escapeHtml(safe)}"${active}>${escapeHtml(item.label)}</a>`;
    })
    .join('');

  const originBase = (liveAppOrigin ?? '').replace(/\/+$/, '');
  const signInHref = `${originBase}/api/auth/login?returnTo=/app`;
  const signInBtn = layout.showHeaderSignInAction
    ? `<a class="is-btn is-btn-outline" href="${escapeHtml(signInHref)}">Sign in with Discord</a>`
    : '';
  const primaryHeaderCta = layout.headerPrimaryCta
    ? `<a class="is-btn is-btn-primary" href="${escapeHtml(sanitizePublicHref(layout.headerPrimaryCta.href) ?? '/apply')}">${escapeHtml(layout.headerPrimaryCta.label)}</a>`
    : '';

  const headerHtml = hideHeader
    ? ''
    : `<header class="is-header"><div class="is-header-inner"><a class="is-brand" href="/">${
        layout.logoVariant === 'mark' ? `<img class="is-brand-mark" src="${intendantBrandMark}" alt="" width="28" height="28">` : ''
      }<span>${escapeHtml(layout.brandName)}</span></a><nav class="is-nav" aria-label="Primary">${navLinks}${signInBtn}${primaryHeaderCta}</nav></div></header>`;

  const footerCols = layout.footerColumns
    .map(
      (col) => `<div><h4>${escapeHtml(col.heading)}</h4><ul>${col.links
        .map((l) => {
          const safe = sanitizePublicHref(l.href) ?? '/';
          const target = safe.startsWith('/app') || safe.startsWith('/api/') ? `${originBase}${safe}` : safe;
          return `<li><a href="${escapeHtml(target)}">${escapeHtml(l.label)}</a></li>`;
        })
        .join('')}</ul></div>`,
    )
    .join('');

  const footerHtml = hideFooter
    ? ''
    : `<footer class="is-footer"><div class="is-footer-inner"><div class="is-footer-grid">${footerCols}</div><div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:0.75rem;border-top:1px solid var(--is-border);padding-top:1rem"><span>${escapeHtml(layout.footerCopyright)}</span><span>${escapeHtml(layout.footerNote)}</span></div></div></footer>`;

  const faviconUrl = layout.faviconAssetId ? resolveMediaUrl(layout.faviconAssetId) : null;
  const ogImg = doc.ogImageAssetId ? resolveMediaUrl(doc.ogImageAssetId) : null;
  const canonicalUrl = canonOrigin ? `${canonOrigin.replace(/\/+$/, '')}${doc.canonicalPath}` : doc.canonicalPath;
  const pageOverrideVars = doc.themeOverride
    ? `:root{${doc.themeOverride.backgroundHex ? `--is-bg:${normalizeHexColor(doc.themeOverride.backgroundHex, theme.backgroundHex)};` : ''}${doc.themeOverride.accentHex ? `--is-accent:${normalizeHexColor(doc.themeOverride.accentHex, theme.accentHex)};` : ''}}`
    : '';
  const extraStyle = pageOverrideVars + pageCssChunks.join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(doc.title)}</title>
  <meta name="description" content="${escapeHtml(doc.description)}" />
  <meta property="og:title" content="${escapeHtml(doc.title)}" />
  <meta property="og:description" content="${escapeHtml(doc.description)}" />
  <meta property="og:type" content="website" />
  ${ogImg ? `<meta property="og:image" content="${escapeHtml(ogImg)}" />` : ''}
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
  ${doc.noindex ? `<meta name="robots" content="noindex,nofollow" />` : ''}
  ${faviconUrl ? `<link rel="icon" href="${escapeHtml(faviconUrl)}" />` : ''}
  <link rel="stylesheet" href="${escapeHtml(cssHref)}" />
  ${extraStyle ? `<style>${extraStyle}</style>` : ''}
</head>
<body style="min-height:100vh;display:flex;flex-direction:column;">
  <a class="is-skip-link" href="#main-content">Skip to content</a>
  ${headerHtml}
  <main id="main-content" class="is-main" style="flex:1">${blocksHtml}</main>
  ${footerHtml}
</body>
</html>
`;
}
