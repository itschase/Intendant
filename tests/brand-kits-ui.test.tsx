// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
  fireEvent.change(screen.getByLabelText('Button label'), { target: { value: 'View profile' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save version' }));
  await screen.findByText('Studio style · v1', { selector: '[data-slot="card-title"]' });

  fireEvent.click(screen.getByRole('button', { name: 'Add placement' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save placement' }));
  await screen.findByText('Embed Studio · default');
  expect(await fetchBrandPlacement('fixture','studio','default',true)).toMatchObject({ version: 1 });
  fireEvent.click(screen.getByRole('button', { name: 'New version' }));
  fireEvent.change(screen.getByLabelText('Button label'), { target: { value: 'Watch live' } });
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

it('checks draft contrast against the saved version without loading draft URLs or saving changes', async () => {
  const network = vi.fn();
  vi.stubGlobal('fetch', network);
  render(<BrandKitsView guildId="fixture" isFixture />);
  fireEvent.click(await screen.findByRole('button', { name: 'New kit' }));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Contrast style' } });
  fireEvent.change(screen.getByLabelText('Button label'), { target: { value: 'View profile' } });
  const first = screen.getByRole('region', { name: 'Draft preview' });
  expect(within(first).getByText(/Message text: .*passes/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Save version' }));
  fireEvent.click(await screen.findByRole('button', { name: 'New version' }));

  fireEvent.change(screen.getByLabelText('Button label'), { target: { value: 'Watch live' } });
  fireEvent.change(screen.getByLabelText('Background'), { target: { value: '#ffffff' } });
  fireEvent.change(screen.getByLabelText('Gradient end'), { target: { value: '#000000' } });
  fireEvent.change(screen.getByLabelText('Cover HTTPS URL'), { target: { value: 'https://example.com/preview.png' } });
  const draft = screen.getByRole('region', { name: 'Draft preview' });
  const saved = screen.getByRole('region', { name: 'Saved v1' });
  expect(within(draft).getByText(/Text at gradient ends: .*low contrast/)).toBeVisible();
  expect(within(draft).getByText('Watch live')).toBeVisible();
  expect(within(draft).getByText('Cover image slot')).toBeVisible();
  expect(within(draft).queryByRole('img')).not.toBeInTheDocument();
  expect(within(saved).getByText('View profile')).toBeVisible();

  fireEvent.change(screen.getByLabelText('Background'), { target: { value: '#ff' } });
  expect(within(draft).getByText(/Finish entering/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(within(screen.getByRole('region', { name: 'Saved preview' })).getByText('View profile')).toBeVisible();
  expect(network).not.toHaveBeenCalled();
});

it('previews placement overrides without changing the saved kit', async () => {
  render(<BrandKitsView guildId="fixture" isFixture />);
  fireEvent.click(await screen.findByRole('button', { name: 'New kit' }));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Placement style' } });
  fireEvent.change(screen.getByLabelText('Button label'), { target: { value: 'Watch now' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save version' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Add placement' }));
  fireEvent.click(screen.getByText('Overrides', { selector: 'summary' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Custom button label' }));
  fireEvent.change(screen.getByLabelText('Placement button label'), { target: { value: 'Join us' } });
  expect(within(screen.getByRole('region', { name: 'Placement preview' })).getByText('Join us')).toBeVisible();
  expect(within(screen.getByRole('region', { name: 'Saved preview' })).getByText('Watch now')).toBeVisible();
  expect(await fetchBrandPlacement('fixture', 'studio', 'default', true)).toBeNull();
});
