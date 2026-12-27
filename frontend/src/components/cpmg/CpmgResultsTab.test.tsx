// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useFieldColors } from '../../hooks/useFieldColors';
import { useResultsView } from '../../hooks/useResultsView';
import type { ChemexResults } from '../../lib/chemexResults';
import { evaluateCpmgDiagnostics } from '../../lib/cpmgDiagnostics';

const server = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../services/api', () => ({ default: server }));
vi.mock('../../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }));
interface PlotProps { data: Array<{ name?: string; marker?: { color?: string }; x?: number[]; y?: number[] }>; layout: { xaxis?: { title?: string; range?: number[] } } }
const plots = vi.hoisted(() => ({ drawn: [] as PlotProps[] }));
vi.mock('../Plot', () => ({
  default: (props: PlotProps) => {
    plots.drawn.push(props);
    return null;
  },
  PLOT_COLORS: { primary: '#2563eb', secondary: '#9333ea' },
}));

import { CpmgResultsTab } from './CpmgResultsTab';

const curve = (label: string, b0: number) => ({
  b1_label: label, b0, exp_name: label, experiment_type: 'cpmg',
  nu_cpmg: [50, 500, 1000], r2eff: [30, 20, 15], r2eff_err: [0.3, 0.3, 0.3],
  fit_curve: { x: [50, 500, 1000], y: [29.8, 20.1, 15] },
});
/** One residue as ChemEx results are stored: plain numbers, with the errors under `_err`. */
const residue = (dw: number) => ({
  chi2_red: 1.1,
  parameters: {
    dw_ab: dw, dw_ab_err: 0.02,
    'r2_a, b0->500.0mhz': 9.5, 'r2_a, b0->500.0mhz_err': 0.1,
    'r2_a, b0->800.0mhz': 12.25, 'r2_a, b0->800.0mhz_err': 0.2,
  },
  experiments: [curve('500mhz', 500), curve('800mhz', 800)],
});
const RESULTS = {
  fit_mode: 'global',
  global: { kex_ab: 381.7, pb: 0.07, chi2: 2694, chi2_red: 1.16, ndata: 2484, nvarys: 162 },
  residues: { G10N: residue(1.5), A12N: residue(-2.75) },
  residue_mapping: { G10N: 'G10N-H', A12N: 'A12N-H' },
} as unknown as ChemexResults;

const Page = ({ results = RESULTS, status = 'COMPLETED' }: { results?: ChemexResults; status?: string }) => {
  const [residueName, setResidueName] = useState('');
  return (
    <CpmgResultsTab
      analysis={{ analysis_uuid: 'a1' }}
      projectUuid="p1"
      status={status}
      results={results}
      selectedStep=""
      onSelectStep={vi.fn()}
      selectedResidue={residueName}
      onSelectResidue={setResidueName}
      view={useResultsView()}
      {...useFieldColors(results.residues)}
      onApplyGrid={vi.fn()}
      residueMapping={{}}
      diagnostics={evaluateCpmgDiagnostics({}, {}, 1)}
    />
  );
};
const show = (props: Parameters<typeof Page>[0] = {}) => {
  plots.drawn = [];
  render(<Page {...props} />);
};
afterEach(cleanup);

it('lists the size of Δω and R₂ of every field, and no shifts that CPMG cannot give', () => {
  show();
  const table = screen.getByRole('table');
  const headers = within(table).getAllByRole('columnheader').map(h => h.textContent);
  expect(headers).toEqual(['Res', '|Δω| (ppm)', 'Red. χ²', 'R₂,₀ 500 MHz', 'R₂,₀ 800 MHz']);
  const a12 = within(table).getByRole('row', { name: /A12N-H/ }).textContent!;
  expect(a12).toContain('2.75');
  expect(a12).not.toMatch(/[-−]2\.75/);
  expect(a12).toContain('9.5');
  expect(a12).toContain('12.2');
});

it('draws every field in its own colour, and keeps it from the profile to the table', () => {
  show();
  const profile = plots.drawn.find(p => p.data.some(t => t.name === '500 MHz'))!;
  const colors = ['500 MHz', '800 MHz'].map(name => profile.data.find(t => t.name === name)?.marker?.color);
  expect(new Set(colors).size).toBe(2);
  expect(profile.layout.xaxis?.range?.[0]).toBe(0);
  expect(screen.getAllByLabelText(/^\d+ MHz$/).map(i => (i as HTMLInputElement).value)).toEqual(colors);
  expect(plots.drawn.some(p => p.layout.xaxis?.title === 'Excited Population p_b (%)')).toBe(true);
});

it('opens a residue from the table and from the small plots', () => {
  show();
  fireEvent.click(within(screen.getByRole('table')).getByText('A12N-H'));
  expect(screen.getByRole('heading', { name: 'A12N-H' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /thumbnails/i }));
  fireEvent.click(screen.getByRole('button', { name: /G10N-H/ }));
  expect(screen.getByRole('heading', { name: 'G10N-H' })).toBeTruthy();
});

it('says what the data cannot tell, and when there is nothing to show', () => {
  show({ status: 'COMPLETED_WITH_ERRORS' });
  expect(screen.getByText('Single Static Magnetic Field')).toBeTruthy();
  expect(screen.getByText(/completed with warnings/i)).toBeTruthy();
  cleanup();
  show({ results: { fit_mode: 'global', global: {}, residues: {} } });
  expect(screen.getByText('No fit results found.')).toBeTruthy();
});

it('fetches the CPMG report', async () => {
  server.get.mockResolvedValue({ data: new Blob() });
  const { createObjectURL, revokeObjectURL } = window.URL;
  Object.assign(window.URL, { createObjectURL: () => 'blob:x', revokeObjectURL: vi.fn() });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  show();
  fireEvent.click(screen.getByRole('button', { name: /Report \(PDF\)/ }));
  await vi.waitFor(() => expect(click).toHaveBeenCalled());
  expect(server.get).toHaveBeenCalledWith('/api/projects/p1/analysis/a1/cpmg/report?style=publication', { responseType: 'blob' });
  click.mockRestore();
  Object.assign(window.URL, { createObjectURL, revokeObjectURL });
});
