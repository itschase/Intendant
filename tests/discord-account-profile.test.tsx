// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DiscordAccountProfile } from '../src/components/DiscordAccount';
import type { SessionUser } from '../shared/types';

const user: SessionUser = {
  id: '123456789012345678',
  username: 'Example',
  avatarHash: null,
  globalName: 'Profile Example',
};

afterEach(cleanup);

describe('Discord account profile', () => {
  it('keeps the banner box and accent when Discord CDN imagery fails', () => {
    const { container, getByText } = render(
      <DiscordAccountProfile user={{
        ...user,
        bannerHash: 'abcdef1234567890abcdef1234567890',
        accentColor: 0x53667c,
      }} />,
    );
    const slot = container.querySelector('[data-account-banner]');
    const banner = slot?.querySelector('img');
    expect(slot).toHaveClass('aspect-[5/2]', 'w-full');
    expect(slot).toHaveStyle({ backgroundColor: 'rgb(83, 102, 124)' });
    expect(banner).toHaveAttribute('width', '600');
    expect(banner).toHaveAttribute('height', '240');
    expect(banner).toHaveClass('object-cover');
    fireEvent.error(banner!);
    expect(banner).not.toBeVisible();
    expect(slot).toBeVisible();
    expect(getByText('@Example')).toHaveClass('select-text');
  });

  it('does not reserve banner space for accounts without a banner or accent', () => {
    const { container, getByText } = render(<DiscordAccountProfile user={user} />);
    expect(container.querySelector('[data-account-banner]')).not.toBeInTheDocument();
    expect(getByText('Profile Example')).toBeVisible();
  });
});

