// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../services/api', () => ({ default: { get: vi.fn(() => new Promise(() => {})) } }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { email: 'a@lab.test' }, logout: vi.fn() }) }));
vi.mock('../context/RunsContext', () => ({
  useUserRuns: () => ({ activeCount: 0, queuedCount: 0, isPanelOpen: false, setIsPanelOpen: vi.fn(), togglePanel: vi.fn() }),
}));
vi.mock('../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }) }));

import Layout from './Layout';

let widen = () => {};
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: (_: string, l: () => void) => { widen = l; }, removeEventListener: vi.fn() }));
  render(<MemoryRouter initialEntries={['/admin']}><Layout><p>Page</p></Layout></MemoryRouter>);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const opener = () => screen.getByRole('button', { name: 'Open navigation menu' });
const menu = () => screen.queryByRole('dialog', { name: 'Navigation menu' });
const openMenu = () => { opener().focus(); fireEvent.click(opener()); };

it('closes the menu with Escape and gives the focus back', () => {
  openMenu();
  expect(menu()?.contains(document.activeElement)).toBe(true);
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(menu()).toBeNull();
  expect(document.activeElement).toBe(opener());
});

it('closes the menu when a page is chosen, and when the window becomes wide', () => {
  openMenu();
  fireEvent.click(within(menu()!).getByRole('link', { name: 'Dashboard' }));
  expect(menu()).toBeNull();
  openMenu();
  act(() => widen());
  expect(menu()).toBeNull();
});
