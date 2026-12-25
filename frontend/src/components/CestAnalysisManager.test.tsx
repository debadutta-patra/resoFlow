/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import CestAnalysisManager from './CestAnalysisManager';
import api from '../services/api';

vi.mock('../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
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
