// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FanSubscriptionsView, RolePanelsView } from '../src/components/RolePanelsView';

const guild = '123456789012345678';
const storage = 'intendant:fixture:role-panels:' + guild;

afterEach(() => { cleanup(); localStorage.removeItem(storage); });

it('lets an owner draft and post independent creator topic opt-ins, separate from ordinary panels', async () => {
  HTMLElement.prototype.scrollIntoView ??= vi.fn();
  const view = render(<FanSubscriptionsView guildId={guild} csrfToken={null} fixture />);
  expect(screen.getByRole('heading', { name: 'Fan Subscriptions' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Social Alerts' })).toHaveAttribute('href', '/app/servers/' + guild + '/social');
  expect(await screen.findByLabelText('Title')).toHaveValue('Choose your creator alerts');
  expect(screen.queryByRole('combobox', { name: 'Selection' })).not.toBeInTheDocument();
  fireEvent.keyDown(await screen.findByRole('combobox', { name: 'Channel' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: '#choose-roles' }));
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Alert role 1' }), { key: 'Enter' });
  const role = await screen.findByRole('option', { name: 'Announcements' });
  fireEvent.click(role);
  fireEvent.change(screen.getByLabelText('Label 1'), { target: { value: 'YouTube uploads' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await screen.findByText('Draft saved.');
  expect(JSON.parse(localStorage.getItem(storage) ?? '[]')[0]).toMatchObject({
    purpose: 'fan-subscriptions', mode: 'many', enabled: false,
    options: [{ label: 'YouTube uploads', roleId: '920000000000000001' }],
  });
  fireEvent.click(screen.getByRole('button', { name: 'Review publication' }));
  const review = within(await screen.findByRole('alertdialog', { name: 'Review role panel' }));
  expect(review.getByRole('list', { name: 'Draft option labels' })).toHaveTextContent('YouTube uploads');
  fireEvent.click(review.getByRole('button', { name: 'Apply in fixture' }));
  await screen.findByText('Fixture preview updated. Nothing was posted to Discord.');
  expect(JSON.parse(localStorage.getItem(storage) ?? '[]')[0]).toMatchObject({ purpose: 'fan-subscriptions', enabled: true });
  view.unmount();
  render(<RolePanelsView guildId={guild} csrfToken={null} fixture />);
  expect(await screen.findByText('No saved panels.')).toBeVisible();
});
