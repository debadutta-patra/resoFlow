// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refused } from '../testing/fakeServer';

const server = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
const session = vi.hoisted(() => ({ isAuthenticated: true }));
vi.mock('../services/api', () => ({ default: server }));
vi.mock('./AuthContext', () => ({ useAuth: () => session }));

import { RunsProvider, useUserRuns, type RunItem } from './RunsContext';

const run = (uuid: string, status: RunItem['status']) => ({ uuid, status, name: uuid }) as RunItem;
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const open = async () => {
  const { result } = renderHook(useUserRuns, { wrapper: RunsProvider });
  await pass(0);
  return result;
};
const setVisible = (state: 'visible' | 'hidden') => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
};

beforeEach(() => {
  vi.useFakeTimers();
  session.isAuthenticated = true;
  server.get.mockReset().mockResolvedValue({ data: { runs: [] } });
  server.post.mockReset().mockResolvedValue({ data: {} });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('list of runs', () => {
  it('asks often while something runs and seldom when nothing does', async () => {
    server.get.mockResolvedValue({ data: { runs: [run('a', 'RUNNING'), run('b', 'PENDING')] } });
    const runs = await open();
    expect(runs.current.activeCount).toBe(1);
    expect(runs.current.queuedCount).toBe(1);
    server.get.mockClear().mockResolvedValue({ data: { runs: [] } });
    await pass(3000);
    expect(server.get).toHaveBeenCalled();
    expect(runs.current.activeCount).toBe(0);
    await pass(0);
    server.get.mockClear();
    await pass(19000);
    expect(server.get).not.toHaveBeenCalled();
    await pass(1000);
    expect(server.get).toHaveBeenCalledTimes(1);
  });

  it('stops asking while the tab is hidden', async () => {
    await open();
    setVisible('hidden');
    server.get.mockClear();
    await pass(60000);
    expect(server.get).not.toHaveBeenCalled();
    setVisible('visible');
    expect(server.get).toHaveBeenCalledTimes(1);
  });

  it('waits when it is opened in a hidden tab', async () => {
    setVisible('hidden');
    await open();
    server.get.mockClear();
    await pass(60000);
    expect(server.get).not.toHaveBeenCalled();
  });

  it('never asks for a visitor', async () => {
    session.isAuthenticated = false;
    await open();
    await pass(60000);
    expect(server.get).not.toHaveBeenCalled();
  });

  it('keeps finished runs in the list', async () => {
    const runs = await open();
    act(() => runs.current.setRunsFromDashboard([run('a', 'RUNNING'), run('b', 'FAILED')]));
    server.get.mockResolvedValue({ data: { runs: [run('c', 'RUNNING')] } });
    await act(() => runs.current.refreshRuns());
    expect(runs.current.runs.map((r) => r.uuid)).toEqual(['c', 'b']);
  });

  it('marks a run as stopped only when the server stopped it', async () => {
    server.get.mockResolvedValue({ data: { runs: [run('a', 'RUNNING')] } });
    const runs = await open();
    server.post.mockRejectedValueOnce(refused('already finished'));
    await act(async () => expect(await runs.current.cancelRun('a')).toBe(false));
    expect(runs.current.runs[0].status).toBe('RUNNING');
    server.post.mockResolvedValueOnce({ data: { message: 'The fit is still being stopped', status: 'RUNNING' } });
    await act(async () => expect(await runs.current.cancelRun('a')).toBe(true));
    expect(runs.current.runs[0].status).toBe('RUNNING');
    server.get.mockResolvedValue({ data: { runs: [] } });
    server.post.mockResolvedValueOnce({ data: { status: 'CANCELLED' } });
    await act(async () => expect(await runs.current.cancelRun('a')).toBe(true));
    expect(runs.current.runs[0].status).toBe('FAILED');
  });
});
