// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BannerColor } from '../src/components/BannerDesignControls';

afterEach(cleanup);
it('accepts exact hex colors while keeping incomplete values out of artwork settings', () => {
  const onChange = vi.fn();
  render(<BannerColor name="Background" value="#20232b" onChange={onChange} />);
  const input = screen.getByLabelText('Background hex');
  fireEvent.change(input, { target: { value: '#12' } });
  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: '#123AbC' } });
  expect(onChange).toHaveBeenLastCalledWith('#123abc');
  expect(input).toHaveAttribute('aria-invalid', 'false');
  fireEvent.change(input, { target: { value: '#z' } });
  fireEvent.blur(input);
  expect(input).toHaveValue('#20232B');
});
