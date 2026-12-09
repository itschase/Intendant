// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Sidebar, SidebarProvider, SidebarTrigger, useSidebar } from '@/components/ui/sidebar';

function DrawerNavigation() {
  const { setOpenMobile } = useSidebar();
  return <button onClick={() => {
    window.history.pushState({}, '', '/app/servers/100000000000000001/overview');
    setOpenMobile(false);
  }}>Overview</button>;
}

function Fixture() {
  return <SidebarProvider>
    <SidebarTrigger />
    <Sidebar><DrawerNavigation /></Sidebar>
    <main id="main-content" tabIndex={-1}>Destination</main>
  </SidebarProvider>;
}

beforeEach(() => {
  vi.stubGlobal('innerWidth', 390);
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.history.replaceState({}, '', '/app/servers/100000000000000001/announcements');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('returns focus to the opener when dismissing the mobile drawer', async () => {
  render(<Fixture />);
  const trigger = screen.getByRole('button', { name: 'Toggle Sidebar' });
  trigger.focus();
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
  await waitFor(() => expect(trigger).toHaveFocus());
});

it('puts focus in the destination when the mobile drawer is used to navigate', async () => {
  render(<Fixture />);
  const trigger = screen.getByRole('button', { name: 'Toggle Sidebar' });
  trigger.focus();
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('button', { name: 'Overview' }));
  await waitFor(() => expect(screen.getByRole('main')).toHaveFocus());
  expect(window.location.pathname).toMatch(/\/overview$/);
});
