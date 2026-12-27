// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answers, refused } from '../testing/fakeServer';

const server = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock('../services/api', () => ({ default: server }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({}) }));
vi.mock('../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }));
vi.mock('../components/FileBrowserModal', () => ({ default: () => null }));
vi.mock('../components/Plot', () => ({ default: () => null, PLOT_COLORS: {} }));
vi.mock('../components/peakfit/FitResultsTab', () => ({ default: ({ rows }: { rows: unknown[] }) => `${rows.length} fitted rows` }));

import SpectraAnalysis from './SpectraAnalysis';

const URL = '/api/projects/p1/spectra/s1';
const peak = (ASS: string, CLUSTID: number) => ({ ASS, CLUSTID, X_PPM: 8.1, Y_PPM: 118, X_RADIUS_PPM: 0.04, Y_RADIUS_PPM: 0.4 });
const job = (status: string) => ({
  id: 5, status, processors: 4, total_clusters: 2, completed_clusters: 1, created_at: '2026-01-02T10:00:00Z',
});

const CONTOURS = { xs_pos: [8, 8.1], ys_pos: [118, 118.1], xs_neg: [], ys_neg: [], estimated_noise: 10 };

let spectrum: Record<string, unknown>;
let routes: Record<string, unknown>;
let posts: Record<string, unknown>;

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const open = async (tab?: string) => {
  render(
    <MemoryRouter initialEntries={['/projects/p1/spectra/s1']}>
      <Routes>
        <Route path="/projects/:projectUuid/spectra/:spectrumUuid" element={<SpectraAnalysis />} />
      </Routes>
    </MemoryRouter>,
  );
  await pass(0);
  if (tab) await click(tab);
};
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const click = (name: string | RegExp) => act(async () => void fireEvent.click(button(name)));
const input = (name: string) => document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const type = (name: string, value: string) => fireEvent.change(input(name), { target: { value } });
const sent = (path: string) => server.post.mock.calls.filter(([url]) => url === URL + path).map(([, body]) => body);

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  spectrum = { spectrum_uuid: 's1', name: 'T1 600', file_path: '/data/T1.ft2', b0: 600.13, peaklist_path: '/data/peaks.csv' };
  routes = {
    '/api/projects/p1': () => ({ spectra: [{ ...spectrum }] }),
    '/data': { ...CONTOURS, base_level: 80 },
    '/fitting/results': { results: [{}, {}], summary: null },
    '/fitting/jobs/5/logs': { logs: 'Fitting cluster 1' },
  };
  posts = {
    '/preview-clusters': { peaks: [peak('G10N-H', 1), peak('A12N-H', 2)] },
    '/fitting/run': job('PENDING'),
  };
  server.get.mockReset().mockImplementation((url: string) => answers(routes)(url));
  server.post.mockReset().mockImplementation((url: string, body: unknown) => answers(posts)(url, body));
  server.put.mockReset().mockImplementation(async (_url: string, body: object) => ({ data: { ...spectrum, ...body } }));
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('spectrum page: information', () => {
  it('saves numbers as numbers', async () => {
    await open();
    type('b0', '800.25');
    type('temperature', '298');
    await click('Save Information');
    expect(server.put).toHaveBeenCalledWith(
      URL,
      expect.objectContaining({ file_path: '/data/T1.ft2', b0: 800.25, temperature: 298, carrier: null }),
    );
    expect(screen.getByText('Spectrum information updated!')).toBeTruthy();
  });

  it('does not save a value that is not a number', async () => {
    await open();
    type('b0', '600 MHz');
    expect(screen.getByText('Must be a valid number')).toBeTruthy();
    await click('Save Information');
    expect(server.put).not.toHaveBeenCalled();
    type('b0', '600');
    await click('Save Information');
    expect(server.put).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['T1', {}, 'VD List Path is required for T1 experiment type.'],
    ['T2', {}, 'VC List Path is required for T2 experiment type.'],
    ['T2', { vclist_path: '/vc' }, 'Delay parameter is required for T2 experiment type.'],
    ['hetNOE', {}, 'hetNOE sequence mode is required.'],
    ['CPMG', { vclist_path: '/vc' }, 'T-Relax parameter is required for CPMG.'],
    ['CEST', {}, 'F3 List Path is required for CEST.'],
    ['CEST', { f3list_path: '/f3' }, 'B1 parameter is required for CEST.'],
  ])('asks for what a %s spectrum needs (%o)', async (experiment_type, known, message) => {
    Object.assign(spectrum, known);
    await open();
    type('experiment_type', experiment_type);
    await click('Save Information');
    expect(screen.getByText(message)).toBeTruthy();
    expect(server.put).not.toHaveBeenCalled();
  });

  it('says so when the spectrum cannot be loaded', async () => {
    routes['/api/projects/p1'] = refused('Not enough permissions', 403);
    await open();
    expect(screen.getByText('Not enough permissions')).toBeTruthy();
  });
});

describe('spectrum page: layout', () => {
  const note = (step: string) => document.getElementById(button(step).getAttribute('aria-describedby')!)!.textContent;

  it('says how far each step is', async () => {
    Object.assign(spectrum, { experiment_type: 'CEST', f3list_path: '/f3', b1: 28.2 });
    await open();
    expect(screen.getByText('NOT FITTED')).toBeTruthy();
    expect(note('General Information')).toBe('CEST · 28.2 Hz');
    expect(note('Spectra Viewer')).toBe('Load the peaks, next step');
    type('b1', '30');
    expect(note('General Information')).toBe('Not saved, next step');
  });

  it('opens a fitted spectrum with its results', async () => {
    spectrum.is_fitted = true;
    await open();
    expect(screen.getByText('FITTED')).toBeTruthy();
    expect(button('Peak Fitting Results').getAttribute('aria-current')).toBe('step');
    expect(note('Peak Fitting Results')).toBe('2 peaks');
    expect(button('Save Information').disabled).toBe(true);
  });

  it('opens the step of the link, also when there are results', async () => {
    spectrum.is_fitted = true;
    window.history.replaceState(null, '', '/?tab=general');
    await open();
    expect(button('General Information').getAttribute('aria-current')).toBe('step');
    await click('Logs');
    expect(window.location.search).toBe('?tab=logs');
  });

  it('keeps loaded peaks while another step is open', async () => {
    await open('Spectra Viewer');
    await click('Load Peaks');
    fireEvent.change(screen.getByLabelText('X of G10N-H'), { target: { value: '8.5' } });
    await click('Logs');
    await click('Spectra Viewer');
    expect((screen.getByLabelText('X of G10N-H') as HTMLInputElement).value).toBe('8.5000');
  });

  it('offers a way out when the results file cannot be read', async () => {
    spectrum.is_fitted = true;
    routes['/fitting/results'] = refused('Results JSON file not found on disk.', 404);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await open();
    const alert = within(screen.getByRole('alert'));
    await act(async () => void fireEvent.click(alert.getByRole('button', { name: 'Unlink Fitting Data' })));
    expect(server.put).toHaveBeenCalledWith(URL, expect.objectContaining({ is_fitted: false, results_json_path: null, b0: 600.13 }));
    expect(screen.queryByText('Results JSON file not found on disk.')).toBeNull();
  });
});

describe('spectrum page: contours', () => {
  it('draws the spectrum again at half the threshold when nothing is above it', async () => {
    const levels: number[] = [];
    routes['/data'] = (url: string) => {
      const level = Number(new globalThis.URL(url, 'http://x').searchParams.get('base_level')) || 80;
      levels.push(level);
      return { ...CONTOURS, xs_pos: level > 40 ? [null] : CONTOURS.xs_pos, base_level: level };
    };
    await open('Spectra Viewer');
    expect(screen.getByText('No contours found at the current threshold.')).toBeTruthy();
    await click('Lower Threshold');
    expect(levels).toEqual([80, 40]);
    expect(button('Update Plot')).toBeTruthy();
    fireEvent.change(screen.getByDisplayValue('40'), { target: { value: '30' } });
    await click('Update Plot');
    expect(levels).toEqual([80, 40, 30]);
  });
});

describe('spectrum page: peak fitting', () => {
  it('fits all peaks and opens the results when the job is done', async () => {
    await open('Spectra Viewer');
    expect(button('Fit All Clusters').disabled).toBe(true);
    await click('Load Peaks');
    await click('Fit All Clusters');
    expect(sent('/fitting/run')).toEqual([
      expect.objectContaining({ lineshape: 'PV', peaks: [expect.objectContaining({ ASS: 'G10N-H' }), expect.objectContaining({ ASS: 'A12N-H' })] }),
    ]);
    routes['/fitting/jobs/5'] = job('RUNNING');
    await pass(3000);
    expect(screen.getByText('Fitting in progress...')).toBeTruthy();
    expect(screen.getByText('Fitting cluster 1')).toBeTruthy();
    routes['/fitting/jobs/5'] = job('COMPLETED');
    await pass(3000);
    expect(screen.getByText('2 fitted rows')).toBeTruthy();
  });

  it('leaves excluded residues out of the fit', async () => {
    spectrum.excluded_residues = ['12'];
    await open('Spectra Viewer');
    await click('Load Peaks');
    await click('Fit All Clusters');
    expect(sent('/fitting/run')).toEqual([expect.objectContaining({ peaks: [expect.objectContaining({ ASS: 'G10N-H' })] })]);
  });

  it('says why peaks could not be loaded', async () => {
    posts['/preview-clusters'] = refused('The peak list has no ASS column.', 400);
    await open('Spectra Viewer');
    await click('Load Peaks');
    expect(screen.getByText('The peak list has no ASS column.')).toBeTruthy();
  });

  it('can be started again after a job failed', async () => {
    await open('Spectra Viewer');
    await click('Load Peaks');
    await click('Fit All Clusters');
    routes['/fitting/jobs/5'] = job('FAILED');
    await pass(3000);
    await click('Spectra Viewer');
    expect(screen.getByText(/Background job failed/)).toBeTruthy();
    expect(button('Fit All Clusters').disabled).toBe(false);
  });

  it('overwrites results only after a question', async () => {
    spectrum.is_fitted = true;
    await open('Spectra Viewer');
    await click('Load Peaks');
    await click('Rerun Fitting');
    expect(sent('/fitting/run')).toEqual([]);
    await click('Start Rerun');
    expect(sent('/fitting/run')).toHaveLength(1);
  });
});
