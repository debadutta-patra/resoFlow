/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CpmgAnalysisManager } from './CpmgAnalysisManager';
import api from '../services/api';

vi.mock('../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
  useLocation: () => ({ key: 'default', pathname: '/' }),
}));
vi.mock('../context/RunsContext', () => ({ useOptionalUserRuns: () => ({ refreshRuns: vi.fn() }) }));
vi.mock('../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light', setTheme: vi.fn() }) }));
vi.mock('./Plot', () => ({ default: () => <div />, PLOT_COLORS: {} }));

const RESULTS = { global: { kex_ab: 380, pb: 0.07 }, residues: { '7N': { parameters: { dw_ab: 1.2 }, experiments: [] } } };

let runStatus = 'COMPLETED';
const requests = () => vi.mocked(api.get).mock.calls.filter(([url]) => String(url).endsWith('/results')).length;
const settle = () => act(async () => { await new Promise(done => setTimeout(done, 50)); });

const show = (status: string) => {
  runStatus = status;
  const analysis = { id: 1, analysis_uuid: 'a-1', name: 'cpmg run', analysis_type: 'CPMG', status };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  render(<CpmgAnalysisManager projectUuid="p-1" analysis={analysis as any} spectra={[]} allAnalyses={[]} onUpdate={vi.fn()} />);
};

beforeEach(() => {
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url.endsWith('/results')) return { data: { status: runStatus, results: RESULTS } };
    return { data: url.endsWith('/logs') ? { status: runStatus, logs: '' } : {} };
  });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('loading the results of a CPMG analysis', () => {
  it('asks once when a link opens the results, and not again when the step is chosen again', async () => {
    window.history.replaceState(null, '', '/?tab=results');
    show('COMPLETED');
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /Logs/ }));
    fireEvent.click(screen.getByRole('button', { name: /Results/ }));
    await settle();
    expect(requests()).toBe(1);
  });

  it.each(['COMPLETED', 'FAILED'])('asks again, once, when a run ends as %s', async end => {
    show('RUNNING');
    await waitFor(() => expect(requests()).toBe(1));
    runStatus = end;
    fireEvent.click(screen.getByRole('button', { name: /Logs/ }));
    await waitFor(() => expect(requests()).toBe(2));
    await settle();
    expect(requests()).toBe(2);
  });
});
