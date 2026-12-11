// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { defaultOwnerPublicProfile } from '../shared/site-access';
import { renderStaticPageHtml } from '../shared/site-page-renderer';
import { createStarterPageDocument, defaultSiteDocument, type SiteBlock } from '../shared/site-pages';
import { SiteBlockView } from '../src/components/SiteBlockView';

const profile = {
  ...defaultOwnerPublicProfile(), enabled: true, displayName: 'Example owner',
  roleLabel: 'Administrator', bio: 'Operates this Intendant deployment.',
};
const legacyCopy = {
  headingOverride: 'Service administrator',
  descriptionOverride: 'Access applications are reviewed manually before dashboard entry is granted.',
};
type ProfileBlock = Extract<SiteBlock, { type: 'service_admin_card' }>;
const legacyBlock: ProfileBlock = { id: 'home-admin-card', type: 'service_admin_card', ...legacyCopy };
function staticCard(block: ProfileBlock, enabled = true) {
  const doc = createStarterPageDocument('home', '/');
  doc.blocks = [block];
  return renderStaticPageHtml({
    site: defaultSiteDocument({ ...profile, enabled }), page: { slug: '/', doc },
    cssHref: '/assets/site.css', resolveMediaUrl: () => null,
  });
}
afterEach(cleanup);

it('shows the saved role and bio on the existing public Home card', () => {
  render(<SiteBlockView blocks={[legacyBlock]} site={defaultSiteDocument(profile)} media={[]} />);
  fireEvent.click(screen.getByRole('button', { name: 'View Example owner profile' }));
  expect(screen.getByText(profile.roleLabel)).toBeVisible();
  expect(screen.getByText(profile.bio)).toBeVisible();
  expect(screen.queryByText(legacyCopy.descriptionOverride)).not.toBeInTheDocument();
});

it('uses the same copy for exported Home and leaves new starter cards free of overrides', () => {
  const starter = createStarterPageDocument('home', '/').blocks.find(block => block.type === 'service_admin_card');
  expect(starter).toMatchObject({ id: 'home-admin-card' });
  expect(starter).not.toHaveProperty('headingOverride');
  expect(starter).not.toHaveProperty('descriptionOverride');
  const html = staticCard(legacyBlock);
  expect(html).toContain('>Administrator</span>');
  expect(html).toContain(profile.bio);
  expect(html).not.toContain(legacyCopy.descriptionOverride);
});

it('keeps deliberate copy overrides and does not render disabled public cards', () => {
  const renamedBlock = { ...legacyBlock, headingOverride: 'Site operator' };
  const html = staticCard(renamedBlock);
  expect(html).toContain('Site operator');
  expect(html).toContain(profile.bio);
  const explicitlyAuthored = staticCard({ ...legacyBlock, id: 'custom-card' });
  expect(explicitlyAuthored).toContain(legacyCopy.descriptionOverride);
  expect(staticCard(legacyBlock, false)).not.toContain('Example owner');
  render(<SiteBlockView blocks={[legacyBlock]} site={defaultSiteDocument({ ...profile, enabled: false })} media={[]} />);
  expect(screen.queryByRole('button', { name: /view example owner/i })).not.toBeInTheDocument();
});

