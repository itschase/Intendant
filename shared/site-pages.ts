import type { SiteOwnerPublicProfile } from './site-access';

const legacyHomeAdminRole = 'Service administrator';
const legacyHomeAdminBio = 'Access applications are reviewed manually before dashboard entry is granted.';

/** Legacy starter Home blocks stored placeholder copy as overrides. Preserve authored overrides. */
export function resolveServiceAdminCardCopy(
  block: Extract<SiteBlock, { type: 'service_admin_card' }>,
  profile: SiteOwnerPublicProfile,
): { roleLabel: string; bio: string | null } {
  const legacyHomeCard = block.id === 'home-admin-card';
  return {
    roleLabel: (legacyHomeCard && block.headingOverride === legacyHomeAdminRole ? undefined : block.headingOverride) ?? profile.roleLabel,
    bio: (legacyHomeCard && block.descriptionOverride === legacyHomeAdminBio ? undefined : block.descriptionOverride) ?? profile.bio,
  };
}

export type SiteThemeSpacing = 'compact' | 'comfortable' | 'relaxed';
export type SiteThemeMaxWidth = 'narrow' | 'standard' | 'wide';
export type SiteDeviceBreakpoint = 'desktop' | 'tablet' | 'mobile';
export type SitePageStatus = 'draft' | 'published' | 'unpublished' | 'archived';

export interface SiteThemeTokens {
  backgroundHex: string;
  surfaceHex: string;
  popoverHex: string;
  textHex: string;
  mutedTextHex: string;
  borderHex: string;
  accentHex: string;
  accentTextHex: string;
  radiusPx: 0 | 4 | 8 | 10 | 12 | 16;
  maxWidth: SiteThemeMaxWidth;
  spacingScale: SiteThemeSpacing;
  fontScale: 'sm' | 'md' | 'lg';
}

export interface SiteNavItem {
  id: string;
  label: string;
  href: string;
  openInNewTab?: boolean;
  visibility: 'always' | 'signed_out' | 'approved' | 'unapproved';
}

export interface SiteFooterColumn {
  id: string;
  heading: string;
  links: Array<{ id: string; label: string; href: string }>;
}

export interface SiteLayoutSettings {
  brandName: string;
  logoVariant: 'mark' | 'wordmark' | 'none';
  faviconAssetId: string | null;
  headerNav: SiteNavItem[];
  headerPrimaryCta: { label: string; href: string } | null;
  showHeaderSignInAction: boolean;
  footerColumns: SiteFooterColumn[];
  footerLegalLinks: Array<{ id: string; label: string; href: string }>;
  footerCopyright: string;
  footerNote: string;
  showServiceAdminCard: boolean;
}

export interface SiteResponsiveProps {
  paddingY?: 'none' | 'sm' | 'md' | 'lg' | 'xl';
  paddingX?: 'none' | 'sm' | 'md' | 'lg';
  align?: 'left' | 'center';
  columns?: 1 | 2 | 3 | 4;
  gap?: 'sm' | 'md' | 'lg';
  maxWidth?: SiteThemeMaxWidth;
  hidden?: boolean;
}

export interface SiteBlockStyle {
  desktop?: SiteResponsiveProps;
  tablet?: SiteResponsiveProps;
  mobile?: SiteResponsiveProps;
  surfaceVariant?: 'transparent' | 'card' | 'muted' | 'bordered';
  radius?: 'inherit' | 'none' | 'sm' | 'md' | 'lg';
  accentColorHex?: string;
}

export interface SiteRichTextSpan {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  href?: string;
}

export interface SiteRichTextNode {
  id: string;
  kind: 'paragraph' | 'heading' | 'quote' | 'bullet_list' | 'ordered_list';
  level?: 2 | 3 | 4;
  spans: SiteRichTextSpan[];
  items?: SiteRichTextSpan[][];
}

export type SiteIconName =
  | 'shield'
  | 'bell'
  | 'layers'
  | 'users'
  | 'sparkles'
  | 'check'
  | 'terminal'
  | 'lock'
  | 'globe'
  | 'palette';

export interface SiteButtonSpec {
  id: string;
  label: string;
  href: string;
  variant: 'primary' | 'outline' | 'ghost';
  actionKind?: 'link' | 'signin' | 'open_dashboard' | 'apply';
}

export type SiteBlock =
  | {
      id: string;
      type: 'hero';
      layerName?: string;
      style?: SiteBlockStyle;
      eyebrow?: string;
      title: string;
      subtitle: string;
      align: 'left' | 'center';
      primaryCta?: { label: string; href: string; actionKind?: SiteButtonSpec['actionKind'] } | null;
      secondaryCta?: { label: string; href: string; actionKind?: SiteButtonSpec['actionKind'] } | null;
      mediaAssetId?: string | null;
      mediaAlt?: string;
      mediaDecorative?: boolean;
    }
  | {
      id: string;
      type: 'heading';
      layerName?: string;
      style?: SiteBlockStyle;
      level: 1 | 2 | 3 | 4;
      text: string;
    }
  | {
      id: string;
      type: 'rich_text';
      layerName?: string;
      style?: SiteBlockStyle;
      nodes: SiteRichTextNode[];
    }
  | {
      id: string;
      type: 'list';
      layerName?: string;
      style?: SiteBlockStyle;
      ordered: boolean;
      items: Array<{ id: string; title: string; detail?: string; linkHref?: string }>;
    }
  | {
      id: string;
      type: 'callout';
      layerName?: string;
      style?: SiteBlockStyle;
      tone: 'neutral' | 'info' | 'warning';
      title: string;
      body: string;
      cta?: { label: string; href: string } | null;
    }
  | {
      id: string;
      type: 'card';
      layerName?: string;
      style?: SiteBlockStyle;
      eyebrow?: string;
      title: string;
      description: string;
      tag?: string;
      iconName?: SiteIconName | null;
      imageAssetId?: string | null;
      imageAlt?: string;
      imageDecorative?: boolean;
      cta?: { label: string; href: string } | null;
      children?: SiteBlock[];
    }
  | {
      id: string;
      type: 'container';
      layerName?: string;
      style?: SiteBlockStyle;
      direction: 'stack' | 'row' | 'grid';
      columnsDesktop: 1 | 2 | 3 | 4;
      columnsTablet?: 1 | 2 | 3;
      columnsMobile?: 1 | 2;
      children: SiteBlock[];
    }
  | {
      id: string;
      type: 'divider';
      layerName?: string;
      style?: SiteBlockStyle;
      spacing: 'sm' | 'md' | 'lg';
    }
  | {
      id: string;
      type: 'spacer';
      layerName?: string;
      style?: SiteBlockStyle;
      heightPx: 8 | 16 | 24 | 32 | 48 | 64;
    }
  | {
      id: string;
      type: 'image';
      layerName?: string;
      style?: SiteBlockStyle;
      assetId: string | null;
      alt: string;
      decorative: boolean;
      caption?: string;
      aspect: 'auto' | '16:9' | '4:3' | '1:1';
      focalX: number;
      focalY: number;
      objectFit: 'cover' | 'contain';
    }
  | {
      id: string;
      type: 'gallery';
      layerName?: string;
      style?: SiteBlockStyle;
      columns: 2 | 3 | 4;
      items: Array<{
        id: string;
        assetId: string | null;
        alt: string;
        decorative: boolean;
        caption?: string;
        focalX: number;
        focalY: number;
      }>;
    }
  | {
      id: string;
      type: 'faq';
      layerName?: string;
      style?: SiteBlockStyle;
      heading?: string;
      items: Array<{ id: string; question: string; answer: string }>;
    }
  | {
      id: string;
      type: 'tag_group';
      layerName?: string;
      style?: SiteBlockStyle;
      items: Array<{ id: string; label: string; tone?: 'neutral' | 'outline' }>;
    }
  | {
      id: string;
      type: 'icon_block';
      layerName?: string;
      style?: SiteBlockStyle;
      icon: SiteIconName;
      title: string;
      description: string;
    }
  | {
      id: string;
      type: 'button_group';
      layerName?: string;
      style?: SiteBlockStyle;
      align: 'left' | 'center';
      buttons: SiteButtonSpec[];
    }
  | {
      id: string;
      type: 'banner';
      layerName?: string;
      style?: SiteBlockStyle;
      tone: 'neutral' | 'highlight';
      text: string;
      ctaLabel?: string;
      ctaHref?: string;
    }
  | {
      id: string;
      type: 'service_admin_card';
      layerName?: string;
      style?: SiteBlockStyle;
      headingOverride?: string;
      descriptionOverride?: string;
      compact?: boolean;
    }
  | {
      id: string;
      type: 'apply_portal';
      layerName?: string;
      style?: SiteBlockStyle;
      signedOutHeading: string;
      signedOutBody: string;
      signInButtonLabel: string;
      purposeLabel: string;
      purposePlaceholder: string;
      guildFieldLabel: string;
      guildFieldRequired: boolean;
      includeGuildField: boolean;
      notesLabel: string;
      notesPlaceholder: string;
      includeNotesField: boolean;
      submitButtonLabel: string;
      disclosureCopy: string;
      pendingHeading: string;
      pendingBody: string;
      approvedHeading: string;
      approvedBody: string;
      deniedHeading: string;
      deniedBody: string;
      revokedHeading: string;
      revokedBody: string;
    }
  | {
      id: string;
      type: 'shared_section';
      layerName?: string;
      style?: SiteBlockStyle;
      sharedSectionId: string;
    };

export interface SiteSharedSection {
  id: string;
  name: string;
  description?: string;
  blocks: SiteBlock[];
  updatedAt: string;
}

export interface SiteDocument {
  schemaVersion: 1;
  theme: SiteThemeTokens;
  layout: SiteLayoutSettings;
  ownerProfile: SiteOwnerPublicProfile;
  sharedSections: SiteSharedSection[];
}

export interface PageDocument {
  schemaVersion: 1;
  title: string;
  description: string;
  navLabel: string;
  canonicalPath: string;
  noindex: boolean;
  ogImageAssetId: string | null;
  draftNotes?: string;
  layoutOverride?: {
    useBlankLayout?: boolean;
    hideHeader?: boolean;
    hideFooter?: boolean;
  };
  themeOverride?: Partial<SiteThemeTokens> | null;
  blocks: SiteBlock[];
}

export interface SitePageRecord {
  id: string;
  slug: string;
  title: string;
  status: SitePageStatus;
  isSystem: boolean;
  systemKey: 'home' | 'features' | 'apply' | 'not_found' | null;
  draftDoc: PageDocument;
  draftRevision: number;
  publishedRevisionId: string | null;
  publishedRevisionNumber: number | null;
  hasPendingChanges: boolean;
  lastEditorUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SitePageRevisionRecord {
  id: string;
  pageId: string;
  revisionNumber: number;
  doc: PageDocument;
  summary: string | null;
  createdByUserId: string;
  createdAt: string;
}

export interface SiteRedirectRecord {
  fromPath: string;
  toPath: string;
  statusCode: 301 | 302;
  createdByUserId: string;
  createdAt: string;
}

export interface SiteMediaAsset {
  id: string;
  name: string;
  filename: string;
  contentType: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';
  byteSize: number;
  width: number | null;
  height: number | null;
  sha256: string;
  altDefault: string;
  decorative: boolean;
  previewUrl: string;
  createdAt: string;
}

export interface SiteReleaseTargetReceipt {
  target: 'cloudflare_pages' | 'local_bundle' | 'fallback_origin';
  status: 'live' | 'prepared' | 'failed' | 'not_configured';
  url: string | null;
  deploymentId: string | null;
  verifiedAt: string | null;
  errorMessage: string | null;
}

export interface SiteReleaseManifest {
  schemaVersion: 1;
  revisionTag: string;
  contentHash: string;
  createdAt: string;
  routes: Array<{
    slug: string;
    filePath: string;
    title: string;
    pageId: string;
    revisionNumber: number;
    noindex: boolean;
    sha256: string;
  }>;
  redirects: Array<{ fromPath: string; toPath: string; statusCode: 301 | 302 }>;
  assets: Array<{
    id: string;
    publicPath: string;
    contentType: string;
    byteSize: number;
    sha256: string;
  }>;
}

export interface SiteReleaseRecord {
  id: string;
  revisionTag: string;
  status: 'prepared' | 'publishing' | 'live' | 'partial' | 'failed' | 'rolled_back';
  parentReleaseId: string | null;
  manifest: SiteReleaseManifest;
  targetReceipts: SiteReleaseTargetReceipt[];
  errorMessage: string | null;
  createdByUserId: string;
  createdAt: string;
  publishedAt: string | null;
}

export interface SitePublicProjection {
  site: SiteDocument;
  pages: Array<{
    id: string;
    slug: string;
    systemKey: SitePageRecord['systemKey'];
    doc: PageDocument;
    updatedAt: string;
  }>;
  redirects: SiteRedirectRecord[];
  media: Array<Pick<SiteMediaAsset, 'id' | 'filename' | 'contentType' | 'width' | 'height' | 'altDefault' | 'decorative' | 'previewUrl' | 'sha256'>>;
  liveReleaseTag: string | null;
  primaryOrigin: string | null;
  fallbackOrigin: string | null;
}

export interface SiteValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  blockId?: string;
}

export const RESERVED_SITE_ROUTE_PREFIXES = [
  '/app',
  '/admin',
  '/api',
  '/interactions',
  '/assets',
  '/perks',
  '/creator-team',
  '/community',
  '/_next',
  '/cdn-cgi',
] as const;

export const RESERVED_SITE_EXACT_ROUTES = new Set<string>([
  '/sitemap.xml',
  '/robots.txt',
  '/release-manifest.json',
  '/site-bundle.json',
  '/_redirects',
  '/favicon.ico',
  '/favicon.svg',
  '/health',
]);

export function normalizePublicSlug(raw: string): string | null {
  let trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  if (!trimmed.startsWith('/')) trimmed = '/' + trimmed;
  if (trimmed.length > 1) trimmed = trimmed.replace(/\/+$/, '');
  if (trimmed.includes('..') || trimmed.includes('\\') || trimmed.includes('//') || trimmed.includes('?') || trimmed.includes('#')) {
    return null;
  }
  if (trimmed === '/') return '/';
  if (!/^\/[a-z0-9][a-z0-9/_-]{0,78}[a-z0-9]$/.test(trimmed) && !/^\/[a-z0-9]{1,80}$/.test(trimmed)) {
    return null;
  }
  if (trimmed.split('/').some((seg) => seg.startsWith('_'))) return null;
  return trimmed;
}

export function isReservedSiteSlug(slug: string): boolean {
  const normalized = normalizePublicSlug(slug);
  if (!normalized) return true;
  if (RESERVED_SITE_EXACT_ROUTES.has(normalized)) return true;
  for (const prefix of RESERVED_SITE_ROUTE_PREFIXES) {
    if (normalized === prefix || normalized.startsWith(prefix + '/')) return true;
  }
  return false;
}

export function sanitizePublicHref(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return null;
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.includes('\\')) return null;
    // Block forged /api/admin or /api/auth/callback links from page content; allow public routes, /apply, /app, /api/auth/login
    if (trimmed.startsWith('/api/') && trimmed !== '/api/auth/login') return null;
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function normalizeHexColor(raw: string | undefined | null, fallback: string): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-f]{3}$/.test(trimmed)) {
    return '#' + trimmed[1] + trimmed[1] + trimmed[2] + trimmed[2] + trimmed[3] + trimmed[3];
  }
  return fallback;
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function contrastRatioHex(fgHex: string, bgHex: string): number {
  const fg = normalizeHexColor(fgHex, '#fafafa');
  const bg = normalizeHexColor(bgHex, '#09090b');
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function defaultSiteTheme(): SiteThemeTokens {
  return {
    backgroundHex: '#09090b',
    surfaceHex: '#121215',
    popoverHex: '#18181b',
    textHex: '#fafafa',
    mutedTextHex: '#a1a1aa',
    borderHex: '#27272a',
    accentHex: '#fafafa',
    accentTextHex: '#09090b',
    radiusPx: 10,
    maxWidth: 'standard',
    spacingScale: 'comfortable',
    fontScale: 'md',
  };
}

export function defaultSiteLayout(): SiteLayoutSettings {
  return {
    brandName: 'Intendant',
    logoVariant: 'mark',
    faviconAssetId: null,
    headerNav: [
      { id: 'nav-home', label: 'Home', href: '/', visibility: 'always' },
      { id: 'nav-features', label: 'Features', href: '/features', visibility: 'always' },
      { id: 'nav-apply', label: 'Apply for access', href: '/apply', visibility: 'always' },
    ],
    headerPrimaryCta: { label: 'Apply for access', href: '/apply' },
    showHeaderSignInAction: true,
    footerColumns: [
      {
        id: 'col-product',
        heading: 'Product',
        links: [
          { id: 'fl-home', label: 'Overview', href: '/' },
          { id: 'fl-features', label: 'Features', href: '/features' },
          { id: 'fl-apply', label: 'Apply for access', href: '/apply' },
        ],
      },
      {
        id: 'col-access',
        heading: 'Workspace',
        links: [
          { id: 'fl-dashboard', label: 'Open dashboard', href: '/app' },
          { id: 'fl-signin', label: 'Sign in with Discord', href: '/api/auth/login' },
        ],
      },
    ],
    footerLegalLinks: [],
    footerCopyright: 'Intendant',
    footerNote: 'Discord server administration, creator alerts, and publishing controls.',
    showServiceAdminCard: true,
  };
}

export function defaultSiteDocument(ownerProfile: SiteOwnerPublicProfile): SiteDocument {
  return {
    schemaVersion: 1,
    theme: defaultSiteTheme(),
    layout: defaultSiteLayout(),
    ownerProfile,
    sharedSections: [],
  };
}

export function createStarterPageDocument(
  template: 'blank' | 'home' | 'features' | 'apply' | 'not_found',
  slug = '/',
): PageDocument {
  if (template === 'home') {
    return {
      schemaVersion: 1,
      title: 'Intendant | Discord server administration and creator alerts',
      description: 'Manage your Discord server with Intendant: announcements, Creator Hub alerts, Embed Studio, roles, and access diagnostics.',
      navLabel: 'Home',
      canonicalPath: '/',
      noindex: false,
      ogImageAssetId: null,
      blocks: [
        {
          id: 'home-hero',
          type: 'hero',
          layerName: 'Hero introduction',
          eyebrow: 'Discord operations & creator workspace',
          title: 'Manage your Discord server with Intendant',
          subtitle: 'Verify bot permissions, run member announcements, deliver creator live alerts, and manage interactive role panels from one restrained control panel.',
          align: 'left',
          primaryCta: { label: 'Apply for access', href: '/apply', actionKind: 'apply' },
          secondaryCta: { label: 'Explore features', href: '/features', actionKind: 'link' },
          mediaAssetId: null,
        },
        {
          id: 'home-highlights-grid',
          type: 'container',
          layerName: 'Product highlights',
          direction: 'grid',
          columnsDesktop: 3,
          columnsTablet: 2,
          columnsMobile: 1,
          children: [
            {
              id: 'home-card-announcements',
              type: 'card',
              layerName: 'Welcome & announcements preview',
              style: { surfaceVariant: 'card' },
              eyebrow: 'Announcements',
              title: 'Join, boost, and ban cards with delivery receipts',
              description: 'Track every Discord gateway event to its posted message, verify channel permissions live, and generate WebP welcome cards.',
              tag: 'Real-time',
              iconName: 'bell',
              cta: { label: 'See announcements', href: '/features#announcements' },
            },
            {
              id: 'home-card-creator-hub',
              type: 'card',
              layerName: 'Creator Hub preview',
              style: { surfaceVariant: 'card' },
              eyebrow: 'Creator Hub & Social Alerts',
              title: 'Automatic YouTube, Twitch, Bluesky, and RSS alerts',
              description: 'Organize creators, map verified social feeds to channels, and edit Components V2 cards after stream titles change.',
              tag: 'Components V2',
              iconName: 'sparkles',
              cta: { label: 'See Creator Hub', href: '/features#creator-hub' },
            },
            {
              id: 'home-card-roles',
              type: 'card',
              layerName: 'Roles and panels preview',
              style: { surfaceVariant: 'card' },
              eyebrow: 'Roles & Panels',
              title: 'Button role panels, color roles, and hierarchy checks',
              description: 'Inspect bot ceiling vs server roles, publish member self-serve color pickers, and prevent silent permission mismatches.',
              tag: 'Permission-checked',
              iconName: 'shield',
              cta: { label: 'See roles & panels', href: '/features#roles' },
            },
          ],
        },
        {
          id: 'home-admin-card',
          type: 'service_admin_card',
          layerName: 'Service administrator card',
        },
      ],
    };
  }

  if (template === 'features') {
    return {
      schemaVersion: 1,
      title: 'Intendant | Features',
      description: 'Explore Intendant capabilities: server diagnostics, Announcements, Creator Hub, Embed Studio, and interactive Role Panels.',
      navLabel: 'Features',
      canonicalPath: '/features',
      noindex: false,
      ogImageAssetId: null,
      blocks: [
        {
          id: 'features-hero',
          type: 'hero',
          layerName: 'Features header',
          eyebrow: 'Capabilities',
          title: 'Built for operators running real Discord communities',
          subtitle: 'Every feature inside Intendant checks live Discord permissions, writes auditable receipts, and works without clutter.',
          align: 'left',
          primaryCta: { label: 'Apply for access', href: '/apply', actionKind: 'apply' },
          secondaryCta: null,
        },
        {
          id: 'features-grid',
          type: 'container',
          layerName: 'Capabilities grid',
          direction: 'grid',
          columnsDesktop: 2,
          columnsTablet: 2,
          columnsMobile: 1,
          children: [
            {
              id: 'feat-announcements',
              type: 'card',
              layerName: 'Announcements',
              style: { surfaceVariant: 'card' },
              eyebrow: 'Member events',
              title: 'Announcements & Gateway status',
              description: 'Welcome, leave, boost, and ban cards powered by Cloudflare Durable Object / companion gateway intake with delivery tracking.',
              iconName: 'bell',
            },
            {
              id: 'feat-creator-hub',
              type: 'card',
              layerName: 'Creator Hub & Social Alerts',
              style: { surfaceVariant: 'card' },
              eyebrow: 'Creator pipelines',
              title: 'Creator Hub & Social Alerts',
              description: 'Automatic Twitch, YouTube, Kick, Bluesky, GitHub, and RSS notifications bound to Components V2 or classic embeds.',
              iconName: 'sparkles',
            },
            {
              id: 'feat-embed-studio',
              type: 'card',
              layerName: 'Embed Studio',
              style: { surfaceVariant: 'card' },
              eyebrow: 'Message authoring',
              title: 'Embed Studio & Scheduled Sends',
              description: 'Author versioned Classic embeds and Components V2 containers with webhook profiles, scheduled sends, and in-place edits.',
              iconName: 'layers',
            },
            {
              id: 'feat-roles',
              type: 'card',
              layerName: 'Roles & Panels',
              style: { surfaceVariant: 'card' },
              eyebrow: 'Permissions & self-service',
              title: 'Roles, Color Roles & Member Perks',
              description: 'Inspect Discord role hierarchy, publish member color pickers, configure reaction/auto roles, and audit channel visibility.',
              iconName: 'shield',
            },
          ],
        },
        {
          id: 'features-faq',
          type: 'faq',
          layerName: 'Operator questions',
          heading: 'How access and server permissions work',
          items: [
            {
              id: 'faq-1',
              question: 'Why does Intendant require site access approval?',
              answer: 'This deployment gates dashboard logins to approved operators. Submitting an application shares only your Discord identity and optional server context with the service administrator.',
            },
            {
              id: 'faq-2',
              question: 'Does site approval bypass Discord server permissions?',
              answer: 'No. Even after site approval, every server management screen checks your live Owner, Administrator, or Manage Server authority with Discord.',
            },
          ],
        },
      ],
    };
  }

  if (template === 'apply') {
    return {
      schemaVersion: 1,
      title: 'Intendant | Apply for access',
      description: 'Sign in with Discord and request operator access to Intendant.',
      navLabel: 'Apply for access',
      canonicalPath: '/apply',
      noindex: false,
      ogImageAssetId: null,
      blocks: [
        {
          id: 'apply-heading',
          type: 'heading',
          layerName: 'Page heading',
          level: 1,
          text: 'Apply for Intendant access',
        },
        {
          id: 'apply-portal-block',
          type: 'apply_portal',
          layerName: 'Application & status portal',
          style: { surfaceVariant: 'card' },
          signedOutHeading: 'Sign in with Discord to apply',
          signedOutBody: 'Signing in verifies your Discord account and lets you choose an optional server context. Your Discord display name, handle, avatar, ID, and answers are sent only to the service administrator and their private review channel.',
          signInButtonLabel: 'Sign in with Discord',
          purposeLabel: 'What do you want to use Intendant for?',
          purposePlaceholder: 'Describe your community, creator alerts, or role setup needs.',
          guildFieldLabel: 'Primary Discord server (optional)',
          guildFieldRequired: false,
          includeGuildField: true,
          notesLabel: 'Additional notes for the reviewer (optional)',
          notesPlaceholder: 'Links or context that help the administrator review your request.',
          includeNotesField: true,
          submitButtonLabel: 'Submit application',
          disclosureCopy: 'Your Discord account ID, username, avatar, answers, and authorized server summary (without member lists or private messages) are recorded for access review.',
          pendingHeading: 'Application pending review',
          pendingBody: 'Your request is saved and queued for the service administrator. Check back here or refresh after receiving a decision.',
          approvedHeading: 'Access approved',
          approvedBody: 'Your account is approved to open the Intendant dashboard and manage Discord servers where you hold permission.',
          deniedHeading: 'Application denied',
          deniedBody: 'Your previous application was not approved. Reapplication is available only if reopened by the service administrator.',
          revokedHeading: 'Dashboard access revoked',
          revokedBody: 'Your operator access to this site has been revoked.',
        },
        {
          id: 'apply-admin-card',
          type: 'service_admin_card',
          layerName: 'Service administrator card',
          compact: true,
        },
      ],
    };
  }

  if (template === 'not_found') {
    return {
      schemaVersion: 1,
      title: 'Intendant | Page not found',
      description: 'The requested page could not be found.',
      navLabel: 'Not found',
      canonicalPath: '/404',
      noindex: true,
      ogImageAssetId: null,
      blocks: [
        {
          id: 'nf-callout',
          type: 'callout',
          layerName: 'Not found message',
          style: { surfaceVariant: 'card' },
          tone: 'neutral',
          title: 'Page not found',
          body: 'The page you requested does not exist or is no longer published.',
          cta: { label: 'Return home', href: '/' },
        },
      ],
    };
  }

  return {
    schemaVersion: 1,
    title: 'New page | Intendant',
    description: 'Custom public page published with Intendant.',
    navLabel: 'New page',
    canonicalPath: normalizePublicSlug(slug) ?? '/page',
    noindex: false,
    ogImageAssetId: null,
    blocks: [
      {
        id: 'blank-heading',
        type: 'heading',
        layerName: 'Heading',
        level: 1,
        text: 'Untitled page',
      },
      {
        id: 'blank-text',
        type: 'rich_text',
        layerName: 'Introduction',
        nodes: [
          {
            id: 'node-1',
            kind: 'paragraph',
            spans: [{ text: 'Add sections, cards, media, and callouts from the editor.' }],
          },
        ],
      },
    ],
  };
}

export function flattenBlocks(blocks: SiteBlock[]): SiteBlock[] {
  const out: SiteBlock[] = [];
  for (const b of blocks) {
    out.push(b);
    if (b.type === 'container' && Array.isArray(b.children)) {
      out.push(...flattenBlocks(b.children));
    } else if (b.type === 'card' && Array.isArray(b.children) && b.children.length > 0) {
      out.push(...flattenBlocks(b.children));
    }
  }
  return out;
}

export function collectReferencedMediaIds(
  site: SiteDocument,
  pages: Array<{ doc: PageDocument }>,
): Set<string> {
  const ids = new Set<string>();
  if (site.layout.faviconAssetId) ids.add(site.layout.faviconAssetId);
  const scanBlocks = (blocks: SiteBlock[]) => {
    for (const block of blocks) {
      if (block.type === 'hero' && block.mediaAssetId) ids.add(block.mediaAssetId);
      if (block.type === 'card' && block.imageAssetId) ids.add(block.imageAssetId);
      if (block.type === 'image' && block.assetId) ids.add(block.assetId);
      if (block.type === 'gallery') {
        for (const item of block.items) {
          if (item.assetId) ids.add(item.assetId);
        }
      }
      if ((block.type === 'container' || block.type === 'card') && block.children) {
        scanBlocks(block.children);
      }
    }
  };
  for (const section of site.sharedSections) {
    scanBlocks(section.blocks);
  }
  for (const page of pages) {
    if (page.doc.ogImageAssetId) ids.add(page.doc.ogImageAssetId);
    scanBlocks(page.doc.blocks);
  }
  return ids;
}

export function detectRedirectCycle(
  redirects: Array<{ fromPath: string; toPath: string }>,
): string | null {
  const map = new Map<string, string>();
  for (const r of redirects) map.set(r.fromPath, r.toPath);
  for (const start of map.keys()) {
    const seen = new Set<string>();
    let cur: string | undefined = start;
    while (cur) {
      if (seen.has(cur)) return start;
      seen.add(cur);
      cur = map.get(cur);
    }
  }
  return null;
}

export function validatePageForPublish(params: {
  page: { slug: string; systemKey: SitePageRecord['systemKey']; doc: PageDocument };
  site: SiteDocument;
  mediaIds: Set<string>;
  knownPublishedSlugs: Set<string>;
}): SiteValidationIssue[] {
  const { page, site, mediaIds, knownPublishedSlugs } = params;
  const issues: SiteValidationIssue[] = [];
  const theme = { ...site.theme, ...(page.doc.themeOverride ?? {}) };

  if (!page.doc.title.trim()) {
    issues.push({ severity: 'error', code: 'MISSING_TITLE', message: 'Page title is required before publishing.' });
  }
  if (!page.doc.canonicalPath.startsWith('/')) {
    issues.push({ severity: 'error', code: 'INVALID_CANONICAL', message: 'Canonical path must start with /.' });
  }
  if (isReservedSiteSlug(page.slug) && page.slug !== '/') {
    issues.push({ severity: 'error', code: 'RESERVED_SLUG', message: `Route "${page.slug}" uses a reserved system prefix.` });
  }
  if (contrastRatioHex(theme.textHex, theme.backgroundHex) < 4.5) {
    issues.push({
      severity: 'error',
      code: 'LOW_TEXT_CONTRAST',
      message: `Text contrast (${contrastRatioHex(theme.textHex, theme.backgroundHex).toFixed(2)}:1) is below the 4.5:1 readability requirement.`,
    });
  }
  if (contrastRatioHex(theme.accentTextHex, theme.accentHex) < 4.5) {
    issues.push({
      severity: 'error',
      code: 'LOW_BUTTON_CONTRAST',
      message: `Button label contrast (${contrastRatioHex(theme.accentTextHex, theme.accentHex).toFixed(2)}:1) is below 4.5:1.`,
    });
  }

  const allBlocks = flattenBlocks(page.doc.blocks);
  if (page.doc.blocks.length === 0) {
    issues.push({ severity: 'error', code: 'EMPTY_PAGE', message: 'Add at least one block before publishing.' });
  }

  // Heading hierarchy check (hero counts as H1)
  let prevHeadingLevel = 0;
  let hasApplyPortalOrSafeLink = false;

  const inspectBlocks = (blocks: SiteBlock[]) => {
    for (const block of blocks) {
      if (block.type === 'hero') {
        if (!block.title.trim()) {
          issues.push({ severity: 'error', code: 'EMPTY_HERO_TITLE', message: 'Hero block requires a headline.', blockId: block.id });
        }
        prevHeadingLevel = Math.max(prevHeadingLevel, 1);
        for (const cta of [block.primaryCta, block.secondaryCta]) {
          if (cta) {
            if (!cta.label.trim()) {
              issues.push({ severity: 'error', code: 'EMPTY_CTA_LABEL', message: 'Button label cannot be empty.', blockId: block.id });
            }
            const safe = sanitizePublicHref(cta.href);
            if (!safe) {
              issues.push({ severity: 'error', code: 'UNSAFE_HREF', message: `Unsafe button destination "${cta.href}".`, blockId: block.id });
            } else if (safe === '/apply' || safe === '/api/auth/login') {
              hasApplyPortalOrSafeLink = true;
            } else if (safe.startsWith('/') && !safe.startsWith('/app') && !safe.startsWith('/api')) {
              const clean = safe.split('#')[0].split('?')[0];
              if (clean !== '/' && clean !== '/features' && clean !== '/apply' && !knownPublishedSlugs.has(clean)) {
                issues.push({ severity: 'warning', code: 'BROKEN_INTERNAL_LINK', message: `Internal link "${safe}" does not match a published route.`, blockId: block.id });
              }
            }
          }
        }
        if (block.mediaAssetId) {
          if (!mediaIds.has(block.mediaAssetId)) {
            issues.push({ severity: 'error', code: 'MISSING_ASSET', message: 'Hero image asset is missing from the library.', blockId: block.id });
          }
          if (!block.mediaDecorative && !block.mediaAlt?.trim()) {
            issues.push({ severity: 'error', code: 'MISSING_ALT', message: 'Hero image needs descriptive alt text or must be marked decorative.', blockId: block.id });
          }
        }
      } else if (block.type === 'heading') {
        if (!block.text.trim()) {
          issues.push({ severity: 'error', code: 'EMPTY_HEADING', message: 'Heading cannot be blank.', blockId: block.id });
        }
        if (prevHeadingLevel > 0 && block.level > prevHeadingLevel + 1) {
          issues.push({
            severity: 'warning',
            code: 'HEADING_SKIP',
            message: `Heading level H${block.level} skips a level after H${prevHeadingLevel}.`,
            blockId: block.id,
          });
        }
        prevHeadingLevel = block.level;
      } else if (block.type === 'image') {
        if (!block.assetId || !mediaIds.has(block.assetId)) {
          issues.push({ severity: 'error', code: 'MISSING_ASSET', message: 'Image block references missing or unselected media.', blockId: block.id });
        }
        if (!block.decorative && !block.alt.trim()) {
          issues.push({ severity: 'error', code: 'MISSING_ALT', message: 'Image requires meaningful alt text or the decorative toggle.', blockId: block.id });
        }
      } else if (block.type === 'gallery') {
        for (const item of block.items) {
          if (!item.assetId || !mediaIds.has(item.assetId)) {
            issues.push({ severity: 'error', code: 'MISSING_ASSET', message: 'Gallery item references missing media.', blockId: block.id });
          }
          if (!item.decorative && !item.alt.trim()) {
            issues.push({ severity: 'error', code: 'MISSING_ALT', message: 'Gallery image requires alt text or decorative toggle.', blockId: block.id });
          }
        }
      } else if (block.type === 'button_group') {
        for (const btn of block.buttons) {
          if (!btn.label.trim()) {
            issues.push({ severity: 'error', code: 'EMPTY_CTA_LABEL', message: 'Button label cannot be empty.', blockId: block.id });
          }
          const safe = sanitizePublicHref(btn.href);
          if (!safe) {
            issues.push({ severity: 'error', code: 'UNSAFE_HREF', message: `Unsafe URL "${btn.href}".`, blockId: block.id });
          } else if (safe === '/apply' || safe === '/api/auth/login') {
            hasApplyPortalOrSafeLink = true;
          }
        }
      } else if (block.type === 'apply_portal') {
        hasApplyPortalOrSafeLink = true;
      } else if (block.type === 'shared_section') {
        const sec = site.sharedSections.find((s) => s.id === block.sharedSectionId);
        if (!sec) {
          issues.push({ severity: 'error', code: 'MISSING_SHARED_SECTION', message: 'Referenced shared section no longer exists.', blockId: block.id });
        } else {
          inspectBlocks(sec.blocks);
        }
      }
      if ((block.type === 'container' || block.type === 'card') && block.children) {
        inspectBlocks(block.children);
      }
    }
  };

  inspectBlocks(page.doc.blocks);

  if (page.systemKey === 'apply' && !hasApplyPortalOrSafeLink) {
    issues.push({
      severity: 'error',
      code: 'APPLY_PORTAL_REQUIRED',
      message: 'The Apply page must keep an Application portal block or direct link to /api/auth/login.',
    });
  }
  if (page.doc.ogImageAssetId && !mediaIds.has(page.doc.ogImageAssetId)) {
    issues.push({ severity: 'error', code: 'MISSING_OG_IMAGE', message: 'Social preview image is missing from the asset library.' });
  }
  if (allBlocks.some((b) => b.type === 'rich_text' && b.nodes.some((n) => n.spans.some((s) => s.href && !sanitizePublicHref(s.href))))) {
    issues.push({ severity: 'error', code: 'UNSAFE_RICH_LINK', message: 'Rich text contains a blocked or malformed link.' });
  }

  return issues;
}
