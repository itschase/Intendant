// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BrandKitsView } from '../src/components/BrandKitsView';
import { fetchBrandPlacement } from '../src/lib/brand-kits-client';

afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });

it('creates a versioned fixture kit and preserves its assigned version across reload', async () => {
  const network = vi.fn();
  vi.stubGlobal('fetch', network);
  const { unmount } = render(<BrandKitsView guildId="fixture" isFixture />);
  fireEvent.click(await screen.findByRole('button', { name: 'New kit' }));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Studio style' } });
  fireEvent.change(screen.getByLabelText('CTA label'), { target: { value: 'View profile' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save version' }));
  await screen.findByText('Studio style · v1', { selector: '[data-slot="card-title"]' });

  fireEvent.click(screen.getByRole('button', { name: 'Add placement' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save placement' }));
  await screen.findByText('Embed Studio · default');
  expect(await fetchBrandPlacement('fixture','studio','default',true)).toMatchObject({ version: 1 });
  fireEvent.click(screen.getByRole('button', { name: 'New version' }));
  fireEvent.change(screen.getByLabelText('CTA label'), { target: { value: 'Watch live' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save version' }));
  await screen.findByText('Studio style · v2', { selector: '[data-slot="card-title"]' });
  expect(await fetchBrandPlacement('fixture','studio','default',true)).toMatchObject({ version: 1, kit: { cta: 'View profile' } });

  unmount();
  render(<BrandKitsView guildId="fixture" isFixture />);
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Embed Studio default for upgrade' }));
  fireEvent.click(screen.getByRole('button', { name: 'Upgrade selected to v2' }));
  await waitFor(async () => expect(await fetchBrandPlacement('fixture','studio','default',true))
    .toMatchObject({ version: 2, kit: { cta: 'Watch live' } }));
  expect(network).not.toHaveBeenCalled();
});
