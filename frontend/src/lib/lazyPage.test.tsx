// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { lazyPage } from './lazyPage';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('shows the page once its code has arrived', async () => {
  const Page = lazyPage(async () => ({ default: () => <p>Plots</p> }));
  render(<Page />);
  expect(screen.getByRole('status', { name: 'Loading page' })).toBeTruthy();
  expect(await screen.findByText('Plots')).toBeTruthy();
});

it('offers to reload when the code cannot be fetched, as after an update', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const Page = lazyPage(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));
  render(<Page />);
  expect(await screen.findByRole('button', { name: 'Reload' })).toBeTruthy();
});
