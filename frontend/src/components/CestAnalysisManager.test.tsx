/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import CestAnalysisManager from './CestAnalysisManager';
import { BASELINE_SETTLE_MS } from '../hooks/useUnsavedChanges';
import api from '../services/api';

vi.mock('../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn(), useLocation: () => ({ key: 'default', pathname: '/' }) }));
vi.mock('../context/RunsContext', () => ({ useOptionalUserRuns: () => ({ refreshRuns: vi.fn() }) }));
vi.mock('../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light', setTheme: vi.fn() }) }));
vi.mock('./Plot', () => {
  const Plot = () => <div data-testid="plot" />;
  return { default: Plot, Plot, PLOT_COLORS: { primary: '#2563eb', secondary: '#9333ea' } };
});

const experiment = {
  b1_label: '25Hz',
  exp_points: { x: [118, 120], y: [0.5, 0.9], y_err: [0.01, 0.01] },
  calc_points: { x: [118, 120], y: [0.52, 0.9] },
};
const residue = (dw: number, chi2_red: number) => ({
  cs_a: { value: 120 }, dw_ab: { value: dw }, chi2_red, r2_a: { value: 11 }, experiments: [experiment],
});
const RESULTS = {
  fit_mode: 'global',
  global: { kex_ab: 210, kex_ab_err: 8, pb: 0.04, chi2_red: 1.2 },
  residues: { '7N': residue(1.5, 0.9), '12N': residue(-3.25, 2.4) },
  residue_mapping: { '7N': 'A7N-H', '12N': 'G12N-H' },
  is_multi_step: true,
  step_order: ['PB', 'ALL'],
  primary_step: 'PB',
  steps: {
    PB: { name: 'PB', status: 'complete', globals: { kex_ab: { value: 333, stderr: 5 } }, residues: { '7N': residue(1.5, 0.9), '12N': residue(-3.25, 2.4) } },
    ALL: { name: 'ALL', status: 'missing' },
  },
};

const ANALYSIS = {
  id: 1, analysis_uuid: 'a-1', name: 'cest run', analysis_type: '15N-CEST', status: 'COMPLETED',
  spectra: [], use_height: false, has_backup: false,
};

const show = () =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  render(<CestAnalysisManager projectUuid="p-1" analysis={ANALYSIS as any} availableSpectra={[]} allAnalyses={[]} onUpdate={vi.fn()} />);

beforeEach(() => {
  vi.mocked(api.get).mockImplementation(async (url: string) =>
    (url.endsWith('/results') ? { data: { results: RESULTS } } : { data: {} }));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/'); // the chosen step is kept in the address
});

const openResults = async () => {
  show();
  // The tab opens at the last step of the method.
  expect(await screen.findByText("Step 'ALL' was not reached")).toBeTruthy();
  fireEvent.change(screen.getByDisplayValue(/ALL/), { target: { value: 'PB' } });
  return screen.findByRole('table');
};
const rows = (table: HTMLElement) => within(table).getAllByRole('row').slice(1).map(r => r.textContent ?? '');

describe('CEST results tab', () => {
  it('says when a step was not reached, and shows the kinetics of the one chosen', async () => {
    await openResults();
    expect(screen.getByText(/333/)).toBeTruthy();
  });

  it('lists the residues by their labels, and sorts and searches them', async () => {
    const table = await openResults();
    expect(rows(table).map(t => t.match(/[AG]\d+/)?.[0])).toEqual(['A7', 'G12']);

    fireEvent.click(within(table).getByText(/Δω/, { selector: 'th *, th' }));
    expect(rows(table)[0]).toContain('G12');

    fireEvent.change(screen.getByPlaceholderText(/search|filter/i), { target: { value: 'a7' } });
    expect(rows(table)).toHaveLength(1);
  });

  it('opens a residue from the small plots', async () => {
    const table = await openResults();
    fireEvent.click(screen.getByRole('button', { name: /grid|thumbnails/i }));
    const label = screen.getAllByText('G12N-H').find(el => !table.contains(el))!;
    fireEvent.click(label);
    expect(screen.getByRole('heading', { name: 'G12N-H' })).toBeTruthy();
  });
});

describe('loading the results', () => {
  const requests = () => vi.mocked(api.get).mock.calls.filter(([url]) => String(url).endsWith('/results')).length;

  it('asks for the results once when a finished analysis opens', async () => {
    await openResults();
    fireEvent.click(screen.getByRole('button', { name: /Experiments/ }));
    fireEvent.click(screen.getByRole('button', { name: /Results/ }));
    await screen.findByRole('table');
    expect(requests()).toBe(1);
  });

  it('asks again, once, when a run ends', async () => {
    let status = 'RUNNING';
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url.endsWith('/results')) return { data: { results: RESULTS } };
      return { data: url.endsWith('/logs') ? { status, logs: '' } : {} };
    });
    const running = { ...ANALYSIS, status: 'RUNNING' };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const page = <CestAnalysisManager projectUuid="p-1" analysis={running as any} availableSpectra={[]} allAnalyses={[]} onUpdate={vi.fn()} />;
    render(page);
    await waitFor(() => expect(requests()).toBe(1));
    status = 'COMPLETED_WITH_ERRORS';
    fireEvent.click(screen.getByRole('button', { name: /Logs/ }));
    await waitFor(() => expect(requests()).toBe(2));
    await act(async () => { await new Promise(done => setTimeout(done, 50)); });
    expect(requests()).toBe(2);
  });
});

describe('Inherit R1/R2 from Analysis', () => {
  const spectrum = (id: number, b0: number) => ({ id, spectrum_uuid: `s-${id}`, name: `cest-${id}`, experiment_type: 'CEST', is_fitted: true, b0, b1: 25 });
  const relaxation = (uuid: string, type: string, b0: number) => ({ ...ANALYSIS, analysis_uuid: uuid, name: `${type} at ${b0}`, analysis_type: type, spectra: [{ b0 }] });
  const profile = (residue: string, full_residue: string) => ({ residue, full_residue, experiments: [] });
  const setup = (profiles: object[], config: object = {}) => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (/\/r1-\d+\/results/.test(url)) return { data: { results: { peak_results: [{ assignment: 'A7N-HN', rate: 1.8, rate_err: 0.1 }] } } };
      if (url.endsWith('/cest/config')) return { data: { config: { spectrum_ids: [1], ...config } } };
      if (url.endsWith('/cest/profiles')) return { data: { profiles } };
      return { data: {} };
    });
    vi.mocked(api.put).mockResolvedValue({ data: {} });
    const analyses = [relaxation('r1-600', 'R1', 600), relaxation('r1-800', 'R1', 800), relaxation('r2-600', 'R2', 600)];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    render(<CestAnalysisManager projectUuid="p-1" analysis={{ ...ANALYSIS, status: 'CONFIGURED' } as any} availableSpectra={[spectrum(1, 600)]} allAnalyses={analyses as any} onUpdate={vi.fn()} />);
  };
  const r1 = () => screen.getByLabelText('Inherit R1 from Analysis') as HTMLSelectElement;
  /** Edits count as unsaved only after the loaded configuration has settled. */
  const settled = () => new Promise(resolve => setTimeout(resolve, BASELINE_SETTLE_MS + 100));
  const saved = async () => {
    fireEvent.click(screen.getByRole('button', { name: /^save/i }));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return vi.mocked(api.put).mock.lastCall![1] as any;
  };

  it('puts the rates into the parameters, leaves the method alone, and brings the choice back', async () => {
    setup([profile('7N', 'A7N'), profile('12N', 'G12N')]);
    await waitFor(() => expect(r1().disabled).toBe(false));
    await settled();
    fireEvent.change(r1(), { target: { value: 'r1-800' } });
    expect(await screen.findByText(/measured at 800 MHz, the CEST data at 600 MHz/)).toBeTruthy();
    fireEvent.change(r1(), { target: { value: 'r1-600' } });
    expect(await screen.findByText(/R1_A of 1 residue starts from the measured rate.*No rate for 12N/)).toBeTruthy();
    expect(screen.queryByText(/Rates depend on the field/)).toBeNull();
    const payload = await saved();
    expect(payload.parameter_toml).toContain('[R1_A]\n7N = 1.8');
    expect(payload.method_toml).not.toContain('R1_A'); // fitted or fixed is the method's choice

    cleanup();
    setup([profile('7N', 'A7N'), profile('12N', 'G12N')], { parameter_config: payload.parameter_config, method_config: payload.method_config });
    await waitFor(() => expect(r1().value).toBe('r1-600'));
    await settled();

    fireEvent.change(r1(), { target: { value: '' } });
    vi.mocked(api.put).mockClear();
    const cleared = await saved();
    expect(cleared.parameter_toml).not.toContain('R1_A');
  });

  it('waits for the data files', async () => {
    setup([]);
    expect(await screen.findAllByText(/Generate the data files first/)).toHaveLength(2);
    expect(r1().disabled).toBe(true);
  });
});
