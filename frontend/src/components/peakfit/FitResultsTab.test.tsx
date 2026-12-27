/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const { plots } = vi.hoisted(() => ({ plots: [] as any[] }));
vi.mock('../Plot', () => ({
  default: (props: any) => {
    plots.push(props);
    return <button data-testid={props.data[0].type} onClick={() => props.onClick?.({ points: [{ customdata: 2 }] })} />;
  },
}));
const get = vi.fn();
vi.mock('../../services/api', () => ({ default: { get: (path: string) => get(path) } }));
vi.mock('../../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }));

import FitResultsTab from './FitResultsTab';
import { useFitResultsView } from '../../hooks/useFitResultsView';
import { flattenResults } from '../../lib/peakFitResults';

const peak = (assignment: string, clustid: number, heights: number[]) => ({
  assignment,
  clustid,
  memcnt: 1,
  planes: heights.map((height, plane) => ({ plane, height, redchi: plane + 0.5 })),
});
const rows = flattenResults([peak('10ALA', 1, [100, 200, 300]), peak('17LEU', 2, [400, 500, 600])]);
const summary = {
  total_peaks_fitted: 2,
  total_clusters: 2,
  total_planes: 3,
  avg_chisqr: 1,
  avg_redchi: 1.5,
  lineshape_used: 'PV',
  fit_method_used: 'leastsq',
  statistics_per_plane: true,
};
const PLANES = {
  n_planes: 3,
  axis: { name: 'Offset', unit: 'ppm', values: [null, 106, 107] },
  residuals: {
    1: [{ at_top: [1, 2, -5], largest: { plane: 2, residual: -95 }, q: 0.125, q_noise: 0.02 }],
    2: [{ at_top: [1, 1, 1], largest: { plane: 0, residual: 1 }, q: 0.03, q_noise: 0.03 }],
  },
  noise_sigma: 1,
  message: null,
};

function reply(path: string) {
  if (path.endsWith('/results/planes')) return Promise.resolve({ data: PLANES });
  const [, cluster, plane] = path.match(/clusters\/(\d+)\/planes\/(\d+)$/)!;
  return Promise.resolve({
    data: {
      cluster_id: Number(cluster), plane: Number(plane), x_ppm: [8], y_ppm: [120], xlabel: 'x', ylabel: 'y',
      experimental: [[1]], model: [[1]], residuals: [[0]], intensity_range: [0, 1], noise_sigma: 1,
      largest_residual: 0.25, peaks: [],
    },
  });
}

const Results = (extra: object) => (
  <FitResultsTab base="/fit" spectrumName="s" rows={rows} summary={summary} log="" view={useFitResultsView()} isExportingPdf={false}
    onExportPdf={() => undefined} {...extra} />
);
const show = (extra = {}) => render(<Results {...extra} />);
const heading = () => within(screen.getByRole('region', { name: 'Fitted cluster' })).getByRole('heading').textContent;
const peakRow = (name: string) => screen.getByRole('cell', { name }).closest('tr')!;

beforeEach(() => {
  get.mockReset().mockImplementation(reply);
});
afterEach(cleanup);

describe('FitResultsTab', () => {
  it('lists each peak once, with the values of the chosen plane', async () => {
    show();
    expect(document.querySelectorAll('tr[data-row]')).toHaveLength(2);
    expect(peakRow('10ALA').textContent).toContain('1.00e+2');
    fireEvent.change(screen.getByRole('slider'), { target: { value: '1' } });
    expect(peakRow('10ALA').textContent).toContain('2.00e+2');
    await waitFor(() => expect(heading()).toBe('10ALA · plane 1 (106 ppm)'));
    expect(screen.getByText(/reduced χ² 1\.50/)).toBeTruthy();
  });

  it('draws the plane the row, the profile or the largest residual points to', async () => {
    show();
    fireEvent.click(peakRow('17LEU'));
    await waitFor(() => expect(get).toHaveBeenCalledWith('/fit/results/clusters/2/planes/0'));
    fireEvent.click(await screen.findByTestId('scatter'));
    await waitFor(() => expect(get).toHaveBeenCalledWith('/fit/results/clusters/2/planes/2'));
    fireEvent.change(screen.getByRole('slider'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: '-9.50e+1 (plane 2)' }));
    expect(heading()).toBe('10ALA · plane 2 (107 ppm)');
  });

  it('offers both exports above the results', () => {
    const onExportPdf = vi.fn();
    show({ onExportPdf });
    expect(screen.getByRole('button', { name: 'Export Peaks (CSV)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Report (PDF)' }));
    expect(onExportPdf).toHaveBeenCalledOnce();
  });

  it('shows the quality factor of each peak, and what noise alone would give', async () => {
    show();
    const cell = await screen.findByRole('cell', { name: '12.5 %' });
    expect(cell.closest('tr')!.textContent).toContain('10ALA');
    expect(cell.title).toContain('2.0 %');
    expect(screen.getByText('12.5 %, noise alone 2.0 %')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Q' }));
    expect(document.querySelector('tr[data-row]')!.textContent).toContain('10ALA');
  });

  it('moves with the arrow keys', () => {
    show();
    const row = peakRow('10ALA');
    fireEvent.keyDown(row, { key: 'ArrowRight' });
    expect(heading()).toContain('plane 1');
    fireEvent.keyDown(row, { key: 'ArrowDown' });
    expect(heading()).toContain('17LEU');
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Filter peaks' }), { key: 'ArrowRight' });
    expect(heading()).toContain('plane 1');
  });

  it('finds peaks by name, and says when there is none', () => {
    show();
    const search = screen.getByRole('textbox', { name: 'Filter peaks' });
    fireEvent.change(search, { target: { value: 'leu' } });
    expect(screen.getByText('1 / 2')).toBeTruthy();
    fireEvent.change(search, { target: { value: 'gly' } });
    expect(screen.getByText('No peak matches the search.')).toBeTruthy();
  });

  it('keeps the chosen view when another cluster is opened', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Contours' }));
    fireEvent.click(peakRow('17LEU'));
    await waitFor(() => expect(get).toHaveBeenCalledWith('/fit/results/clusters/2/planes/0'));
    expect(screen.getAllByTestId('contour')).toHaveLength(3);
  });

  it('keeps the 3D view as the user turned it, for the same cluster', async () => {
    show();
    await screen.findByTestId('surface');
    const last = () => plots.filter(plot => plot.layout.scene).at(-1);
    const eye = () => last().layout.scene.camera.eye.x;
    const original = eye();
    act(() => last().onRelayout({ 'scene.camera': { eye: { x: 2, y: 0, z: 1 } } }));
    last().layout.scene.camera.eye.x = 99; // Plotly writes into the layout it is given
    fireEvent.click(screen.getByRole('button', { name: 'Next plane' }));
    await waitFor(() => expect(get).toHaveBeenCalledWith('/fit/results/clusters/1/planes/2'));
    expect(eye()).toBe(2);
    fireEvent.click(peakRow('17LEU'));
    await waitFor(() => expect(eye()).toBe(original));
    fireEvent.click(peakRow('10ALA'));
    await waitFor(() => expect(eye()).toBe(2));
    act(() => last().onRelayout({ 'scene.camera.eye': null }));
    expect(eye()).toBe(original);
  });

  it('loads a plane once', async () => {
    show();
    await waitFor(() => expect(get).toHaveBeenCalledWith('/fit/results/clusters/1/planes/1'));
    fireEvent.click(screen.getByRole('button', { name: 'Next plane' }));
    await waitFor(() => expect(get).toHaveBeenCalledWith('/fit/results/clusters/1/planes/2'));
    fireEvent.click(screen.getByRole('button', { name: 'Previous plane' }));
    await screen.findByTestId('surface');
    const paths = get.mock.calls.map(([path]) => path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('hides the statistics of older fits and says why', async () => {
    show({ summary: { ...summary, statistics_per_plane: false } });
    expect(screen.getByText(/saved with the χ² of its last plane/)).toBeTruthy();
    expect(screen.queryByText(/educed χ²/)).toBeNull();
  });

  it('warns about lost peaks and leads to the plane', async () => {
    const problem = 'The fitted position is outside the fitting window of the peak.';
    show({ rows: rows.map(row => (row.assignment === '17LEU' && row.plane === 1 ? { ...row, problem } : row)) });
    const note = screen.getByRole('alert');
    expect(note.textContent).toContain('The fit lost one peak.');
    expect(note.textContent).toContain('(1 of 3 planes)');
    expect(screen.queryByRole('img', { name: /Peak lost/ })).toBeNull();
    fireEvent.click(within(note).getByRole('button', { name: '17LEU' }));
    expect(heading()).toContain('17LEU · plane 1');
    expect(screen.getByRole('img', { name: /Peak lost/ }).closest('tr')!.textContent).toContain('17LEU');
    expect(screen.getByText(/Do not use its height/).textContent).toContain(problem);
  });

  it('says nothing when no peak was lost', () => {
    show();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('stays usable without the spectrum', async () => {
    get.mockImplementation((path: string) =>
      path.endsWith('/results/planes')
        ? Promise.resolve({ data: { ...PLANES, residuals: {}, message: 'Spectrum file not found on disk.' } })
        : Promise.reject({ response: { data: { detail: 'Spectrum file not found on disk.' } } }),
    );
    show();
    await waitFor(() => expect(screen.getAllByText(/Spectrum file not found on disk/)).toHaveLength(2));
    expect(document.querySelectorAll('tr[data-row]')).toHaveLength(2);
  });
});
