// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SourceRunSummary } from '../../lib/compatibility';
import { createDefaultMethodConfig } from '../../lib/methodConfig';
import { createDefaultParameterConfig } from '../../lib/parameterConfig';
import api from '../../services/api';
import { InheritParametersModal } from './InheritParametersModal';

vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }));

const at = (conditions: string, kex: number, dw: number) => ({
  conditions,
  globals: { kex_ab: { value: kex, err: 50 }, pb: { value: 0.004, err: 0.0002 } },
  residues: { '14N': { cs_a: { value: 113.589, err: null }, dw_ab: { value: dw, err: 0.1 } } },
});

const open = async (parameters: object) => {
  vi.mocked(api.get).mockResolvedValue({ data: { parameters } });
  const onApply = vi.fn();
  render(
    <InheritParametersModal
      isOpen
      onClose={() => {}}
      projectUuid="p"
      sourceRun={{ analysis_uuid: 'a', name: 'Source', fit_mode: 'global' } as SourceRunSummary}
      currentParamConfig={createDefaultParameterConfig()}
      currentMethodConfig={createDefaultMethodConfig()}
      currentPicks={PICKS}
      profiles={PROFILES}
      residueLabels={LABELS}
      onApply={onApply}
    />,
  );
  await screen.findByText('Inherited cs_a (ppm)');
  return { onApply, apply: () => fireEvent.click(screen.getByRole('button', { name: /apply/i })) };
};
const PROFILES = [{ residue: '14N', full_residue: '14N' }] as never[];
const LABELS = {};
const PICKS = {};

describe('InheritParametersModal', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it('takes the values of the chosen conditions', async () => {
    const { onApply, apply } = await open({
      globals: {}, residues: { '14N': {} }, condition_sets: [at('25.0 °C', 309.7, 6.595), at('35.0 °C', 452.3, 6.626)],
    });
    expect(screen.getByText(/309\.7/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Take the values at'), { target: { value: '1' } });
    expect(screen.queryByText(/309\.7/)).toBeNull();
    apply();
    const config = onApply.mock.calls[0][0];
    expect(config.globals.kex_ab.value).toBe(452.3);
    expect(config.residues['14N'].dw_ab.value).toBe(6.626);
  });

  it('asks for no conditions when the run has one set of them', async () => {
    const { conditions: _, ...parameters } = at('', 379.9, 6.608);
    const { onApply, apply } = await open(parameters);
    expect(screen.queryByLabelText('Take the values at')).toBeNull();
    apply();
    expect(onApply.mock.calls[0][0].globals.kex_ab.value).toBe(379.9);
  });
});
