// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { answers, refused } from '../testing/fakeServer';

const server = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('../services/api', () => ({ default: server }));
vi.mock('../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }));
interface PlotProps { data: any[]; layout: any; onClick?: (event: unknown) => void }
/** The plots of the last drawing, by the title of their x axis. */
const plots = vi.hoisted(() => ({ byTitle: {} as Record<string, PlotProps> }));
vi.mock('./Plot', () => ({
  PLOT_COLORS: {},
  default: (props: PlotProps) => {
    plots.byTitle[props.layout.xaxis.title ?? 'decay'] = props;
    return null;
  },
}));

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
      onClose={() => {}}
    />,
    { wrapper: MemoryRouter },
  );
const step = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label}`) });
const openStep = (label: string) => fireEvent.click(step(label));
const savedParameters = () => JSON.parse(server.put.mock.lastCall![1].parameters);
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
    expect(step('Logs').textContent).toContain('Running');
    expect((step('Results') as HTMLButtonElement).disabled).toBe(true);
    await pass(3000);
    expect(onStatusChange).not.toHaveBeenCalled();
    status = 'COMPLETED';
    await pass(3000);
    expect(onStatusChange).toHaveBeenCalledWith('COMPLETED');
    expect(await screen.findByRole('cell', { name: 'A12' })).toBeTruthy();
  });

  it('does not call a finished run empty while its results load', async () => {
    open({ status: 'COMPLETED' });
    expect(screen.getByRole('status').textContent).toBe('Loading the results…');
    expect(screen.queryByText('No fit results found.')).toBeNull();
    expect(await screen.findByRole('cell', { name: 'A12' })).toBeTruthy();
  });

  it('lists the spectra in use first', () => {
    open({ spectra: [T1b] });
    expect(screen.getAllByRole('checkbox').map(box => box.closest('label')!.textContent)).toEqual([
      expect.stringContaining(T1b.name), expect.stringContaining(T1.name),
    ]);
  });

  it('names the state of every step', async () => {
    open({ status: 'COMPLETED', use_height: true, spectra: [{ ...T1, b0: 600.26 }] });
    await waitFor(() => expect(step('Results').textContent).toContain('2 residues fitted'));
    expect(step('Spectra').textContent).toContain('1 spectrum · 600.26 MHz');
    expect(step('Fit Parameters').textContent).toContain('Peak height · covariance');
    expect(step('Logs').textContent).toContain('Run completed');
  });

  it('keeps the changes of this visit when a run ends', async () => {
    open({ spectra: [] });
    fireEvent.click(screen.getByText('T1 800'));
    await waitFor(() => expect(step('Spectra').textContent).toContain('1 spectrum'));
    click('Run Analysis');
    await waitFor(() => expect(onStatusChange).toHaveBeenCalledWith('RUNNING'));
    openStep('Spectra');
    expect((screen.getByRole('checkbox', { name: /T1 800/ }) as HTMLInputElement).checked).toBe(true);
  });

  it('shows why a run failed', async () => {
    routes['/logs'] = { logs: 'Traceback', error_message: 'The delay count does not match the planes.' };
    open({ status: 'FAILED' });
    expect((await screen.findByRole('alert')).textContent).toContain('The delay count does not match the planes.');
    expect(screen.getByText('Traceback')).toBeTruthy();
    openStep('Results');
    expect(screen.getByText('No fit results found.')).toBeTruthy();
  });

  it('overwrites results only after a question', async () => {
    open({ status: 'COMPLETED' });
    click('Run Analysis');
    expect(screen.getByText('Rerun Analysis?')).toBeTruthy();
    click('Cancel');
    expect(server.post).not.toHaveBeenCalled();
    click('Run Analysis');
    click('Start Rerun');
    await waitFor(() => expect(server.post).toHaveBeenCalledWith(`${URL}/run`, expect.anything()));
    await waitFor(() => expect(screen.queryByText('Rerun Analysis?')).toBeNull());
  });

  it('draws delays in ms and opens the residue that is clicked in the sequence', async () => {
    open({ status: 'COMPLETED' });
    expect(await screen.findByRole('heading', { name: 'A3' })).toBeTruthy();
    expect(plots.byTitle['Relaxation delay (ms)'].data.at(-1).x).toEqual([0, 1000]);
    act(() => plots.byTitle['Residue number'].onClick!({ points: [{ customdata: 'A12N-H' }] }));
    expect(screen.getByRole('heading', { name: 'A12' })).toBeTruthy();
  });

  it('shows a ratio without a decay', async () => {
    plots.byTitle = {};
    open({ status: 'COMPLETED', analysis_type: 'hetNOE' });
    await screen.findByRole('heading', { name: 'A3' });
    expect(Object.keys(plots.byTitle)).toEqual(['Residue number']);
    expect(screen.queryByRole('columnheader', { name: /χ²/ })).toBeNull();
    expect(screen.getByText('Below 0.65')).toBeTruthy();
  });

  it('saves excluded residues, error bars and colours together', async () => {
    open({ status: 'COMPLETED', parameters: JSON.stringify({ noise_model: 'rmsd' }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Exclude A3N-H' }));
    expect(screen.getByRole('button', { name: 'Include A3N-H' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Error bars:'), { target: { value: 'none' } });
    fireEvent.change(screen.getByLabelText('Fit'), { target: { value: '#112233' } });
    expect(savedParameters()).toEqual({ noise_model: 'rmsd', excludedResidues: ['A3N-H'], ratePlotErrorType: 'none', plotColor: '#112233' });
    click('Default colors');
    expect(savedParameters()).not.toHaveProperty('plotColor');
  });

  it('exports the results without the excluded residues', async () => {
    let csv: Blob | undefined;
    window.URL.createObjectURL = vi.fn((blob: Blob) => ((csv = blob), 'blob:csv')) as never;
    window.URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    open({ status: 'COMPLETED', parameters: JSON.stringify({ excludedResidues: ['A3N-H'] }) });
    await screen.findByRole('cell', { name: 'A12' });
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

  it.each([['COMPLETED', 'Results'], ['PENDING', 'Spectra']])('a link to the results of a %s analysis opens %s', (status, label) => {
    window.history.replaceState(null, '', '/?tab=results');
    open({ status });
    expect(step(label).getAttribute('aria-current')).toBe('step');
  });
});
