// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answers, refused } from '../testing/fakeServer';

const server = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('../services/api', () => ({ default: server }));
vi.mock('../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }));
vi.mock('./Plot', () => ({ default: () => null, PLOT_COLORS: {} }));
vi.mock('plotly.js', () => ({ default: { toImage: vi.fn() } }));
vi.mock('jspdf', () => ({ jsPDF: vi.fn() }));

import AnalysisManager from './AnalysisManager';

const URL = '/api/projects/p1/analysis/a1';
const T1 = { id: 7, spectrum_uuid: 's7', name: 'T1 600', experiment_type: 'T1', is_fitted: true, vdlist_path: '/vd' };
const T1b = { id: 8, spectrum_uuid: 's8', name: 'T1 800', experiment_type: 'T1', is_fitted: true };
const analysis = {
  id: 1, analysis_uuid: 'a1', name: 'R1 600', analysis_type: 'R1', status: 'PENDING',
  spectra: [T1], use_height: false, has_backup: false,
};
const peak = (res_num: number, over = {}) => ({
  assignment: `A${res_num}N-H`, res_num, res_name: 'A', rate: 1.5, rate_err: 0.02, amplitude: 10, amplitude_err: 0.1,
  chisqr: 1, redchi: 0.5, times: [0, 1], intensities: [10, 5], fit_intensities: [10, 5], ...over,
});

let routes: Record<string, unknown>;
const onStatusChange = vi.fn();
const onDelete = vi.fn();
const open = (over = {}) =>
  render(
    <AnalysisManager
      projectUuid="p1"
      analysis={{ ...analysis, ...over }}
      availableSpectra={[T1, T1b]}
      onStatusChange={onStatusChange}
      onDelete={onDelete}
    />,
  );
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  onStatusChange.mockReset();
  onDelete.mockReset();
  routes = {
    '/relaxation-times': { times: [0.01, 0.1, 0.4] },
    '/logs': { logs: '' },
    '/results': { results: { peak_results: [peak(12), peak(3)] } },
  };
  server.get.mockReset().mockImplementation((url: string) => answers(routes)(url));
  for (const method of ['post', 'put', 'delete'] as const) server[method].mockReset().mockResolvedValue({ data: {} });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('relaxation analysis', () => {
  it('chooses the spectra of the analysis', async () => {
    open();
    fireEvent.click(screen.getByText('T1 800'));
    await waitFor(() => expect(server.put).toHaveBeenCalledWith(`${URL}/spectra`, [7, 8]));
    fireEvent.click(screen.getAllByText('T1 600')[0]);
    await waitFor(() => expect(server.put).toHaveBeenLastCalledWith(`${URL}/spectra`, [8]));
  });

  it('cannot run without a spectrum', () => {
    open({ spectra: [] });
    expect((screen.getByRole('button', { name: 'Run Analysis' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('runs with the saved settings and without the planes left out', async () => {
    open({
      parameters: JSON.stringify({
        workers: 4, noise_model: 'rmsd', uncertainty_method: 'bootstrap', n_samples: 200, seed: 42,
        excludedResidues: ['A3N-H'], excluded_planes: { 7: [0] },
      }),
    });
    fireEvent.click(await screen.findByRole('button', { name: /^2 · 0\.400s/ }));
    click('Run Analysis');
    await waitFor(() => expect(onStatusChange).toHaveBeenCalledWith('RUNNING'));
    expect(server.post).toHaveBeenCalledWith(`${URL}/run`, {
      spectrum_ids: [7], workers: 4, noise_model: 'rmsd', uncertainty_method: 'bootstrap', n_samples: 200, seed: 42,
      excluded_planes: { 7: [0, 2] }, excluded_residues: ['A3N-H'],
    });
  });

  it('says why a run could not start', async () => {
    server.post.mockRejectedValue(refused('T1 600 has no peak fit.', 400));
    open();
    click('Run Analysis');
    expect((await screen.findAllByText('T1 600 has no peak fit.')).length).toBeGreaterThan(0);
    expect(onStatusChange).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Run Analysis' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('says which delay list cannot be read', async () => {
    routes['/relaxation-times'] = refused('The VD list is missing.', 400);
    open();
    expect(await screen.findByText(/T1 600: The VD list is missing\./)).toBeTruthy();
  });

  it('follows a run to its results', async () => {
    let status = 'RUNNING';
    routes['/api/projects/p1/analysis'] = () => [{ ...analysis, status }];
    open({ status });
    click('Results');
    expect(screen.getByText('Fitting Engine Active')).toBeTruthy();
    await pass(3000);
    expect(onStatusChange).not.toHaveBeenCalled();
    status = 'COMPLETED';
    await pass(3000);
    expect(onStatusChange).toHaveBeenCalledWith('COMPLETED');
    expect((await screen.findAllByText('A12N-H')).length).toBeGreaterThan(0);
  });

  it('shows why a run failed', async () => {
    routes['/logs'] = { logs: 'Traceback', error_message: 'The delay count does not match the planes.' };
    open({ status: 'FAILED' });
    click('Results');
    expect(await screen.findByText('The delay count does not match the planes.')).toBeTruthy();
    click('View Analysis Log');
    expect(await screen.findByText('Traceback')).toBeTruthy();
  });

  it('overwrites results only after a question', async () => {
    open({ status: 'COMPLETED' });
    click('Rerun Analysis');
    expect(screen.getByText('Rerun Analysis?')).toBeTruthy();
    click('Cancel');
    expect(server.post).not.toHaveBeenCalled();
    click('Rerun Analysis');
    click('Start Rerun');
    await waitFor(() => expect(server.post).toHaveBeenCalledWith(`${URL}/run`, expect.anything()));
    await waitFor(() => expect(screen.queryByText('Rerun Analysis?')).toBeNull());
  });

  it('exports the results without the excluded residues', async () => {
    let csv: Blob | undefined;
    window.URL.createObjectURL = vi.fn((blob: Blob) => ((csv = blob), 'blob:csv')) as never;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    open({ status: 'COMPLETED', parameters: JSON.stringify({ excludedResidues: ['A3N-H'] }) });
    click('Results');
    await screen.findAllByText('A12N-H');
    click(/CSV/);
    const lines = (await csv!.text()).split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/^12,A,A12N-H,1\.5000,0\.0200,/);
  });

  it('deletes the analysis only after a question', async () => {
    vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    open();
    fireEvent.click(screen.getByTitle('Delete Analysis'));
    expect(server.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTitle('Delete Analysis'));
    await waitFor(() => expect(onDelete).toHaveBeenCalled());
    expect(server.delete).toHaveBeenCalledWith(URL);
  });
});
