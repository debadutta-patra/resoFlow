// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({
  current: { isAuthenticated: false, isLoading: false, user: null as null | { is_superuser: boolean } },
}));
vi.mock('./context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => session.current,
}));
vi.mock('./context/RunsContext', () => ({ RunsProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock('./components/Layout', () => ({ default: ({ children }: { children: ReactNode }) => children }));
vi.mock('./components/SignInAgain', () => ({ SignInAgain: () => null }));
vi.mock('./pages/Login', () => ({ default: () => 'Sign-in page' }));
vi.mock('./pages/Register', () => ({ default: () => 'Register page' }));
vi.mock('./pages/Dashboard', () => ({ default: () => 'Dashboard page' }));
vi.mock('./pages/AdminDashboard', () => ({ default: () => 'Admin page' }));
vi.mock('./pages/ProjectDetails', () => ({ default: () => 'Project page' }));
vi.mock('./pages/SpectraAnalysis', () => ({ default: () => 'Spectrum page' }));
vi.mock('./pages/AnalysisDetails', () => ({ default: () => 'Analysis page' }));
vi.mock('./pages/AnalysisReport', () => ({ default: () => 'Report page' }));
vi.mock('./pages/StructureViewer', () => ({ default: () => 'Structure page' }));
vi.mock('./pages/ProcessingRuns', () => ({ default: () => 'Processing page' }));
vi.mock('./pages/ProcessingRun', () => ({ default: () => 'Processing run page' }));

import App from './App';

const visitor = { isAuthenticated: false, isLoading: false, user: null };
const member = { isAuthenticated: true, isLoading: false, user: { is_superuser: false } };
const admin = { isAuthenticated: true, isLoading: false, user: { is_superuser: true } };

function open(path: string, as: typeof session.current) {
  session.current = as;
  window.history.pushState(null, '', path);
  render(<App />);
}

afterEach(cleanup);

const PRIVATE_PAGES = [
  ['/dashboard', 'Dashboard page'],
  ['/projects/p1', 'Project page'],
  ['/projects/p1/spectra/s1', 'Spectrum page'],
  ['/projects/p1/analysis/a1', 'Analysis page'],
  ['/projects/p1/analysis/a1/report', 'Report page'],
  ['/projects/p1/structure', 'Structure page'],
  ['/projects/p1/processing', 'Processing page'],
  ['/projects/p1/processing/r1', 'Processing run page'],
];

describe('who can open which page', () => {
  it.each([...PRIVATE_PAGES, ['/admin', 'Admin page']])('%s asks a visitor to sign in', (path) => {
    open(path, visitor);
    expect(screen.getByText('Sign-in page')).toBeTruthy();
  });

  it.each(PRIVATE_PAGES)('%s opens for a member', async (path, page) => {
    open(path, member);
    expect(await screen.findByText(page)).toBeTruthy();
  });

  it('the admin page opens for an administrator only', async () => {
    open('/admin', member);
    expect(screen.getByText('Dashboard page')).toBeTruthy();
    cleanup();
    open('/admin', admin);
    expect(await screen.findByText('Admin page')).toBeTruthy();
  });

  it.each(['/', '/login', '/register'])('%s leads a signed-in member to the dashboard', (path) => {
    open(path, member);
    expect(screen.getByText('Dashboard page')).toBeTruthy();
  });

  it('decides nothing while the session is still being checked', () => {
    open('/admin', { ...visitor, isLoading: true });
    expect(screen.getByText('Loading...')).toBeTruthy();
    expect(window.location.pathname).toBe('/admin');
  });
});
