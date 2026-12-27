// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ThemeProvider, useTheme } from './ThemeContext';
import script from '../../public/theme.js?raw';

const system = { dark: false, listeners: new Set<() => void>() };
const setSystem = (dark: boolean) => act(() => { system.dark = dark; system.listeners.forEach(l => l()); });
const root = document.documentElement;

function Toggle() {
  const { theme, toggleTheme } = useTheme();
  return <button onClick={toggleTheme}>{theme}</button>;
}
const open = () => render(<ThemeProvider><Toggle /></ThemeProvider>);
const toggle = () => fireEvent.click(screen.getByRole('button'));
const shown = () => [screen.getByRole('button').textContent, root.className, root.style.colorScheme];

beforeEach(() => {
  localStorage.clear();
  root.className = '';
  system.dark = false;
  system.listeners.clear();
  vi.stubGlobal('matchMedia', () => ({
    get matches() { return system.dark; },
    addEventListener: (_: string, l: () => void) => system.listeners.add(l),
    removeEventListener: (_: string, l: () => void) => system.listeners.delete(l),
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('follows the system while nothing else is chosen', () => {
  open();
  expect(shown()).toEqual(['light', 'light', 'light']);
  setSystem(true);
  expect(shown()).toEqual(['dark', 'dark', 'dark']);
  expect(localStorage.length).toBe(0);
});

it('keeps a choice that differs from the system, and follows again once it is taken back', () => {
  open();
  toggle();
  expect(shown()[0]).toBe('dark');
  setSystem(true);
  setSystem(false);
  expect(shown()[0]).toBe('dark');
  cleanup();
  open();
  expect(shown()[0]).toBe('dark');
  toggle();
  expect(localStorage.length).toBe(0);
  setSystem(true);
  expect(shown()[0]).toBe('dark');
});

// eslint-disable-next-line @typescript-eslint/no-implied-eval
const early = () => new Function(script)();

it.each([
  // system, stored by an older version, chosen → shown first, kept
  ['light', null, null, 'light', null],
  ['dark', null, null, 'dark', null],
  ['light', null, 'dark', 'dark', 'dark'],
  ['light', 'light', null, 'light', null],
  ['light', 'dark', null, 'dark', 'dark'],
])('theme.js: system %s, old %s, chosen %s → %s', (sys, old, choice, theme, kept) => {
  system.dark = sys === 'dark';
  if (old) localStorage.setItem('theme', old);
  if (choice) localStorage.setItem('theme-choice', choice);
  early();
  expect([root.className, root.style.colorScheme]).toEqual([theme, theme]);
  expect(localStorage.getItem('theme')).toBeNull();
  expect(localStorage.getItem('theme-choice')).toBe(kept);
  open();
  expect(shown()[0]).toBe(theme); // the app agrees
});
