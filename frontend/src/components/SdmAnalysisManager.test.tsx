// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

let features: Record<string, boolean>;
const onUpdate = vi.fn();
const open = async (parameters?: object) => {
  render(
    <SdmAnalysisManager
      projectUuid="p1"
      analysis={{ analysis_uuid: 'a1', name: 'Mapping', status: 'PENDING', parameters: parameters && JSON.stringify(parameters) }}
      analyses={SOURCES}
      onUpdate={onUpdate}
    />,
  );
  await act(async () => {});
};
const field = (label: string) => screen.getByLabelText(label) as HTMLSelectElement;
const choose = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const offered = (label: string) => [...field(label).options].map((o) => o.value).filter(Boolean);
const run = () => screen.getByRole('button', { name: 'Run mapping' }) as HTMLButtonElement;

beforeEach(() => {
  features = {};
  onUpdate.mockReset();
  server.get.mockReset().mockImplementation(answers({ '/api/capabilities': () => ({ features, flags: {} }) }));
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
});
