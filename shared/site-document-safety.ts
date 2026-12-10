import type { PageDocument, SiteDocument } from './site-pages';

// Only the public document vocabulary may enter a static archive. TypeScript
// alone cannot stop imported JSON from carrying arbitrary private properties.
const publicKeys = new Set(`schemaVersion title description navLabel canonicalPath noindex ogImageAssetId layoutOverride useBlankLayout hideHeader hideFooter themeOverride blocks
theme layout ownerProfile sharedSections backgroundHex surfaceHex popoverHex textHex mutedTextHex borderHex accentHex accentTextHex radiusPx maxWidth spacingScale fontScale
brandName logoVariant logoAssetId faviconAssetId headerNav headerPrimaryCta showHeaderSignInAction footerColumns footerLegalLinks footerCopyright footerNote showServiceAdminCard
id name label href openInNewTab visibility links enabled displayName username avatarUrl bannerUrl avatarDecorationAsset socialLinks platform accentColorHex bio profileUrl roleLabel source updatedAt
type layerName style desktop tablet mobile paddingY paddingX align columns gap hidden surfaceVariant radius accentColorHex
eyebrow subtitle primaryCta secondaryCta actionKind mediaAssetId mediaAlt mediaDecorative level text nodes kind spans items bold italic code ordered detail linkHref
tone body cta tag iconName imageAssetId imageAlt imageDecorative children direction columnsDesktop columnsTablet columnsMobile spacing heightPx
assetId alt decorative caption aspect focalX focalY objectFit heading question answer icon buttons variant ctaLabel ctaHref headingOverride descriptionOverride compact
signedOutHeading signedOutBody signInButtonLabel purposeLabel purposePlaceholder guildFieldLabel guildFieldRequired includeGuildField notesLabel notesPlaceholder includeNotesField
submitButtonLabel disclosureCopy pendingHeading pendingBody approvedHeading approvedBody deniedHeading deniedBody revokedHeading revokedBody sharedSectionId`.split(/\s+/));

function inspect(value: unknown, depth = 0, counter = { nodes: 0 }): void {
  if (++counter.nodes > 20000 || depth > 18) throw new Error('Public document is too complex.');
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) { for (const item of value) inspect(item, depth + 1, counter); return; }
  for (const [key, child] of Object.entries(value)) {
    if (!publicKeys.has(key)) throw new Error(`Unsupported public document field: ${key}. Remove private or unsupported fields before publishing.`);
    inspect(child, depth + 1, counter);
  }
}

export function publicPageDocument(doc: PageDocument): PageDocument {
  const clean = JSON.parse(JSON.stringify(doc, (key, value) => key === 'draftNotes' ? undefined : value)) as PageDocument;
  inspect(clean);
  return clean;
}

export function assertPublicSiteDocument(site: SiteDocument): void { inspect(site); }
