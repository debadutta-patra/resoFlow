// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answers, refused } from '../testing/fakeServer';

const server = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('../services/api', () => ({ default: server }));
vi.mock('../context/AuthContext', () => {
  const auth = { isAuthenticated: true, user: { id: 1, email: 'ada@example.org', full_name: 'Ada Example' } };
  return { useAuth: () => auth, useOptionalAuth: () => auth };
});

import { RunsProvider } from '../context/RunsContext';
import Dashboard from './Dashboard';

const project = (over: Record<string, unknown> = {}) => ({
  id: 1,
  project_uuid: 'p1',
  name: 'Ubiquitin',
  local_directory_path: '/data/ubiquitin',
  is_archived: false,
  created_at: '2026-01-02T10:00:00Z',
  spectra_count: 3,
  analysis_count: 2,
  status_counts: { completed: 1, running: 0, failed: 0, pending: 0 },
  ...over,
});
const run = (over: Record<string, unknown> = {}) => ({
  uuid: 'a1',
  name: 'CEST fit',
  kind: 'analysis',
  status: 'RUNNING',
  project_uuid: 'p1',
  project_name: 'Ubiquitin',
  created_at: new Date().toISOString(),
  ...over,
});

let projects: unknown[];
let runs: unknown[];
const open = () =>
  render(
    <RunsProvider>
      <Dashboard />
    </RunsProvider>,
    { wrapper: MemoryRouter },
  );
const dashboardLoads = () => server.get.mock.calls.filter(([url]) => url === '/api/users/me/dashboard').length;

beforeEach(() => {
  projects = [project()];
  runs = [];
  server.get.mockReset().mockImplementation(
    answers({
      '/me/dashboard': () => ({ stats: {}, runs, recent_analyses: [], projects }),
      '/runs/active': () => ({ runs: runs.filter((r) => (r as { status: string }).status === 'RUNNING') }),
    }),
  );
  server.post.mockReset().mockResolvedValue({ data: {} });
  server.put.mockReset().mockResolvedValue({ data: {} });
  server.delete.mockReset().mockResolvedValue({ data: {} });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('dashboard', () => {
  it('lists the projects and links to them', async () => {
    projects = [project(), project({ project_uuid: 'p2', name: 'Lysozyme' })];
    open();
    expect((await screen.findByRole('link', { name: /Ubiquitin/ })).getAttribute('href')).toBe('/projects/p1');
    fireEvent.change(screen.getByPlaceholderText('Search projects...'), { target: { value: 'lyso' } });
    expect(screen.queryByRole('link', { name: /Ubiquitin/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Lysozyme/ }).getAttribute('href')).toBe('/projects/p2');
  });

  it('keeps archived projects apart', async () => {
    projects = [project(), project({ project_uuid: 'p2', name: 'Lysozyme', is_archived: true })];
    open();
    await screen.findByRole('link', { name: /Ubiquitin/ });
    expect(screen.queryByRole('link', { name: /Lysozyme/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Archived (1)' }));
    expect(screen.getByRole('link', { name: /Lysozyme/ })).toBeTruthy();
    fireEvent.click(screen.getByTitle('Unarchive Project'));
    await waitFor(() => expect(server.put).toHaveBeenCalledWith('/api/projects/p2', { is_archived: false }));
  });

  it('creates a project and loads the list again', async () => {
    projects = [];
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Create New Project' }));
    fireEvent.change(screen.getByLabelText('Project Name'), { target: { value: 'Ubiquitin' } });
    fireEvent.change(screen.getByLabelText('Local Directory Path'), { target: { value: '/data/ubiquitin' } });

    server.post.mockRejectedValueOnce(refused('The folder does not exist.', 400));
    fireEvent.click(screen.getByRole('button', { name: 'Create Project' }));
    expect(await screen.findByText('The folder does not exist.')).toBeTruthy();

    projects = [project()];
    fireEvent.click(screen.getByRole('button', { name: 'Create Project' }));
    expect(await screen.findByRole('link', { name: /Ubiquitin/ })).toBeTruthy();
    expect(screen.queryByLabelText('Project Name')).toBeNull();
    expect(server.post).toHaveBeenLastCalledWith('/api/projects', {
      name: 'Ubiquitin',
      local_directory_path: '/data/ubiquitin',
    });
  });

  it.each([true, false])('deletes a project only after a question (files too: %s)', async (withFiles) => {
    open();
    fireEvent.click(await screen.findByTitle('Delete Project'));
    expect(server.delete).not.toHaveBeenCalled();
    if (!withFiles) fireEvent.click(screen.getByRole('checkbox'));
    projects = [];
    fireEvent.click(screen.getByRole('button', { name: 'Delete Permanently' }));
    expect(await screen.findByText('Welcome to resoFlow')).toBeTruthy();
    expect(server.delete).toHaveBeenCalledWith('/api/projects/p1', { params: { delete_files: withFiles } });
  });

  it('shows running and failed fits, and stops one after a question', async () => {
    runs = [run(), run({ uuid: 'a2', name: 'CPMG fit', status: 'FAILED', error_reason: 'ChemEx found no data.' })];
    open();
    expect((await screen.findByRole('link', { name: 'CEST fit' })).getAttribute('href')).toBe('/projects/p1/analysis/a1');
    expect(screen.getByText('ChemEx found no data.')).toBeTruthy();
    fireEvent.click(screen.getByTitle('Terminate run process'));
    expect(server.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Stop' }));
    await waitFor(() => expect(server.post).toHaveBeenCalledWith('/api/users/me/runs/a1/cancel'));
  });

  it('offers to try again when it cannot be loaded', async () => {
    const working = server.get.getMockImplementation()!;
    server.get.mockRejectedValue(refused('down', 503));
    open();
    const problem = (await screen.findByText('Error Loading Dashboard')).parentElement!;
    server.get.mockImplementation(working);
    const before = dashboardLoads();
    fireEvent.click(within(problem).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('link', { name: /Ubiquitin/ })).toBeTruthy();
    expect(dashboardLoads()).toBe(before + 1);
  });
});
