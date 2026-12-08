// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ServerHome } from '../src/components/ServerHome';
import { FIXTURE_GUILDS } from '../src/fixture/fixture-data';

afterEach(() => { cleanup(); localStorage.clear(); });

it('moves a favorite installed server first without opening it or changing access', () => {
  const onOpen = vi.fn();
  const first = { ...FIXTURE_GUILDS[0], name: 'First server', installationStatus: 'installed' as const };
  const last = { ...FIXTURE_GUILDS[1], name: 'Last server', installationStatus: 'installed' as const };
  const base = { guilds: [last, first], isFixture: false, refreshing: false, accountId: '100000000000000101',
    onOpen, onInstall: vi.fn(), onRefresh: vi.fn(), onLookup: vi.fn() };
  const links = () => screen.getAllByRole('link', { name: /^(First|Last) server/ });
  const view = render(<ServerHome {...base} />);
  expect(links()[0]).toHaveTextContent('First server');
  fireEvent.click(screen.getByRole('button', { name: 'Last server favorite' }));
  expect(links()[0]).toHaveTextContent('Last server');
  expect(screen.getByRole('button', { name: 'Last server favorite' })).toHaveAttribute('aria-pressed', 'true');
  expect(onOpen).not.toHaveBeenCalled();
  view.rerender(<ServerHome {...base} accountId="100000000000000102" />);
  expect(links()[0]).toHaveTextContent('First server');
  view.rerender(<ServerHome {...base} isFixture />);
  expect(links()[0]).toHaveTextContent('First server');
  view.rerender(<ServerHome {...base} />);
  expect(links()[0]).toHaveTextContent('Last server');
  fireEvent.click(links()[0]);
  expect(onOpen).toHaveBeenCalledWith(last.id, 'overview');

  view.rerender(<ServerHome {...base} guilds={[first]} />);
  expect(screen.queryByText('Last server')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Last server favorite' })).not.toBeInTheDocument();
});
