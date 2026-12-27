// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { answers, refused } from '../testing/fakeServer';

const server = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock('../services/api', () => ({ default: server }));
vi.mock('./Plot', () => ({ default: () => null, PLOT_COLORS: {} }));

import { SdmAnalysisManager } from './SdmAnalysisManager';

const RUN = '/api/projects/p1/analysis/a1/sdm/run';
const source = (analysis_uuid: string, analysis_type: string, b0: number | null = 600.13, status = 'COMPLETED') => ({
  analysis_uuid, name: analysis_uuid, analysis_type, b0, status,
});
const SOURCES = [
  source('r1', 'R1'), source('r2', 'R2'), source('noe', 'hetNOE'), source('cpmg', 'CPMG'),
  source('r1-800', 'R1', 800.13), source('r1-open', 'R1', 600.13, 'PENDING'),
];
const SAVED = { source_r1_analysis_uuid: 'r1', source_r2_analysis_uuid: 'r2', source_noe_analysis_uuid: 'noe' };

const residue = (res_num: number, over = {}) => ({
  assignment: `A${res_num}N-H`, res_num, res_name: 'ALA', j0: 2.4, j0_err: 0.04, j_wn: 0.32, j_wn_err: 0.004, j_h: 0.006, j_h_err: 0.0005,
  covariance: [[1e-3, 0], [0, 1e-5]], r1: 1.4, r1_err: 0.02, r2: 9, r2_err: 0.1, noe: 0.78, noe_err: 0.02, sigma: 0.01, sigma_err: 0.001,
  tau_c: 7.6e-9, flags: [], excluded: false, exclusion_reason: null, ...over,
});
const RESULTS = {
  b0_h_mhz: 600.26, variant: 'farrow1995', error_method: 'analytic', rex_source: 'none', experimental: false, experimental_notice: null,
  j0_caveat: 'Exchange lands on J(0).', constants_snapshot: { r_nh_angstrom: 1.02, delta_sigma_ppm: -160 }, physics_snapshot: { omega_n_rad_s: -3.8e8 },
  summary: {
    tau_c_estimate_ns: 7.68, correlation_fit: null, j0_trimmed_mean: 2.4, jwn_trimmed_mean: 0.32, jh_trimmed_mean: 0.006, n_residues: 2, n_flagged: 1,
    n_excluded: 0, n_excluded_by_noe: 1, n_excluded_by_user: 0, noe_threshold: 0.65, flag_counts: { elevated_j0: 1 },
    flag_descriptions: { elevated_j0: 'Above the trimmed mean.' },
    systematic_band: { description: 'band', j0_fractional: 0.014, j_wn_fractional: 0.014, j_h_fractional: 0.03 },
  },
  residues: [
    residue(3, { noe: 0.1, excluded: true, exclusion_reason: 'hetNOE 0.10 below 0.65' }), residue(8), residue(12, { flags: ['elevated_j0'] }),
  ],
  excluded_residues: [{ residue: 'A9', res_num: 9, reason: 'missing hetNOE' }],
};

let features: Record<string, boolean>;
const onUpdate = vi.fn();
const open = async (parameters?: object, status = 'PENDING') => {
  render(
    <SdmAnalysisManager
      projectUuid="p1"
      analysis={{ analysis_uuid: 'a1', name: 'Mapping', status, parameters: parameters && JSON.stringify(parameters) }}
      analyses={SOURCES}
      onUpdate={onUpdate}
      onClose={() => {}}
    />,
    { wrapper: MemoryRouter },
  );
  await act(async () => {});
};
const field = (label: string) => screen.getByLabelText(label) as HTMLSelectElement;
const choose = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const offered = (label: string) => [...field(label).options].map((o) => o.value).filter(Boolean);
const step = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label}`) }) as HTMLButtonElement;
const run = () => screen.getByRole('button', { name: 'Run Mapping' }) as HTMLButtonElement;

beforeEach(() => {
  features = {};
  onUpdate.mockReset();
  server.get.mockReset().mockImplementation(answers({
    '/api/capabilities': () => ({ features, flags: {} }),
    '/sdm/results': () => ({ analysis_uuid: 'a1', status: 'COMPLETED', experimental: false, results: RESULTS }),
    '/export.csv': () => 'J(0)',
  }));
  server.post.mockReset().mockResolvedValue({ data: { analysis_uuid: 'a1', status: 'COMPLETED', results: null } });
  server.put.mockReset().mockResolvedValue({ data: {} });
});
afterEach(cleanup);

describe('spectral density mapping', () => {
  it('offers finished analyses of the right type only', async () => {
    await open();
    expect(offered('R1 source')).toEqual(['r1', 'r1-800']);
    expect(offered('R2 source')).toEqual(['r2']);
    expect(offered('hetNOE source')).toEqual(['noe']);
  });

  it('runs once all three sources are chosen', async () => {
    await open();
    choose('R1 source', 'r1');
    choose('R2 source', 'r2');
    expect(run().disabled).toBe(true);
    choose('hetNOE source', 'noe');
    await act(async () => void fireEvent.click(run()));
    expect(server.post).toHaveBeenCalledWith(RUN, expect.objectContaining({ ...SAVED, r2_provenance: 'echo_decay', noe_threshold: 0.65 }));
    expect(server.post.mock.calls[0][1]).not.toHaveProperty('rex_source');
    expect(onUpdate).toHaveBeenCalled();
  });

  it('refuses sources measured at different fields', async () => {
    await open(SAVED);
    expect(run().disabled).toBe(false);
    choose('R1 source', 'r1-800');
    expect(screen.getByRole('alert').textContent).toContain('Static field mismatch');
    expect(run().disabled).toBe(true);
  });

  it('says what the setup lacks in the step bar', async () => {
    await open({ ...SAVED, source_noe_analysis_uuid: 'deleted' });
    expect(step('Setup').textContent).toContain('Choose hetNOE');
    expect(step('Results').disabled).toBe(true);
    choose('hetNOE source', 'noe');
    expect(step('Setup').textContent).toContain('R1, R2, hetNOE · 600.13 MHz');
    expect(step('Results').textContent).toContain('Press Run Mapping');
  });

  it('opens a finished mapping on its results', async () => {
    await open(SAVED, 'COMPLETED');
    expect(step('Results').textContent).toContain('τm 7.68 ns · 2 residues');
    const low = screen.getByRole('button', { name: 'Include A3N-H' }) as HTMLButtonElement;
    expect([low.disabled, low.title]).toEqual([true, 'hetNOE 0.10 below 0.65']);
    expect(within(screen.getByRole('table')).getByLabelText('Flagged: elevated_j0')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Flagged only'));
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(screen.getByText('A9').parentElement!.textContent).toBe('A9: missing hetNOE');
    fireEvent.click(step('Setup'));
    expect(field('R1 source').value).toBe('r1');
  });

  it('leaves out a residue and maps again on the server', async () => {
    await open(SAVED, 'COMPLETED');
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Exclude A8N-H' })));
    expect(JSON.parse(server.put.mock.lastCall![1].parameters).excludedResidues).toEqual(['A8N-H']);
    expect(server.get.mock.calls.filter(([url]) => String(url).endsWith('/sdm/results'))).toHaveLength(2);
  });

  it('downloads the densities with the sign-in of the page', async () => {
    window.URL.createObjectURL = vi.fn(() => 'blob:csv') as never;
    window.URL.revokeObjectURL = vi.fn();
    const saved = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await open(SAVED, 'COMPLETED');
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /CSV/ })));
    expect(server.get).toHaveBeenCalledWith('/api/projects/p1/analysis/a1/sdm/export.csv', { responseType: 'blob' });
    expect(saved).toHaveBeenCalled();
    saved.mockRestore();
  });

  it('forgets the R2 source when its kind changes', async () => {
    await open(SAVED);
    choose('R₂ source type', 'cpmg_r2_0');
    expect(field('CPMG fit (R₂,₀)').value).toBe('');
    expect(run().disabled).toBe(true);
  });

  it.each([
    ['R2 source', SAVED, 'r2'],
    ['CPMG fit (R₂,₀)', { ...SAVED, source_r2_analysis_uuid: 'cpmg', r2_provenance: 'cpmg_r2_0' }, 'cpmg'],
  ])('opens a saved mapping with its sources (%s)', async (label, saved, r2) => {
    await open(saved);
    expect(field('R1 source').value).toBe('r1');
    expect(field(label).value).toBe(r2);
    expect(field('hetNOE source').value).toBe('noe');
    expect(run().disabled).toBe(false);
  });

  it('offers the exchange correction only where the server has it', async () => {
    await open(SAVED);
    expect(screen.queryByLabelText(/correction/)).toBeNull();
    cleanup();
    features = { experimental_sdm_rex: true };
    await open(SAVED);
    fireEvent.change(screen.getByLabelText(/correction/), { target: { value: 'cpmg_analysis' } });
    await act(async () => void fireEvent.click(run()));
    expect(server.post).toHaveBeenCalledWith(RUN, expect.objectContaining({ rex_source: 'cpmg_analysis' }));
  });

  it.each(['No residue is common to all sources.', { message: 'No residue is common to all sources.' }])(
    'says why the mapping failed',
    async (detail) => {
      server.post.mockRejectedValue(refused(detail, 422));
      await open(SAVED);
      await act(async () => void fireEvent.click(run()));
      expect(screen.getByText('No residue is common to all sources.')).toBeTruthy();
      expect(run().disabled).toBe(false);
    },
  );

  it.each([['COMPLETED', 'Setup'], ['PENDING', 'Setup']])('opens the setup of a %s mapping from its link', async (status, label) => {
    window.history.replaceState(null, '', status === 'COMPLETED' ? '/?tab=setup' : '/?tab=results');
    await open(SAVED, status);
    expect(step(label).getAttribute('aria-current')).toBe('step');
    expect(window.location.search).toBe('?tab=setup');
  });
});
