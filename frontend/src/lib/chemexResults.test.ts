import { describe, expect, it } from 'vitest';
import {
  type ChemexResults, nearestResiduals, orderedResidues, residueShifts, selectStep, stepKinetics,
} from './chemexResults';

const results = (over: Partial<ChemexResults> = {}): ChemexResults => ({
  fit_mode: 'global',
  global: { kex_ab: 200, kex_ab_err: 10, pb: 0.05, chi2: 90, chi2_red: 1.5, ndata: 60, nvarys: 4 },
  residues: { '7N': { chi2_red: 1 } },
  ...over,
});

const stepped = results({
  step_order: ['PB', 'ALL'],
  steps: {
    PB: { name: 'PB', status: 'complete', globals: { KEX_AB: { value: 310, stderr: 4 } }, residues: { '3N': {} } },
    ALL: { name: 'ALL', status: 'missing', has_statistics: true },
  },
});

describe('selectStep', () => {
  it('reads the chosen step', () => {
    const step = selectStep(stepped, 'PB');
    expect(Object.keys(step.residues)).toEqual(['3N']);
    expect(step).toMatchObject({ isMissing: false, isPartial: false, hasStatistics: false });
  });

  it('takes the last step when none is chosen, with the values of the whole fit where it has none', () => {
    const step = selectStep(stepped, '');
    expect(step.stepData?.name).toBe('ALL');
    expect(step).toMatchObject({ isMissing: true, hasStatistics: true });
    expect(Object.keys(step.residues)).toEqual(['7N']);
    expect(step.statistics).toMatchObject({ chisqr: 90, redchi: 1.5, ndata: 60, nvarys: 4 });
  });

  it('works for a run without steps', () => {
    expect(selectStep(results(), '')).toMatchObject({ stepData: null, isMissing: false, globals: { kex_ab: 200 } });
  });
});

describe('stepKinetics', () => {
  it('prefers the step over the whole fit, whatever the case of the name', () => {
    expect(stepKinetics(stepped, 'PB').kex.formatted).toContain('310');
    expect(stepKinetics(results(), '').kex.formatted).toContain('200');
  });

  it('shows the population as a percentage', () => {
    expect(stepKinetics(results(), '').pb.formatted).toContain('5');
    expect(stepKinetics(results(), '').pb.formatted).toContain('%');
  });
});

describe('orderedResidues', () => {
  const residues = {
    '10N': { chi2_red: 3, dw_ab: { value: -4 }, r2_a: { value: 9 } },
    '2N': { chi2_red: 1, dw_ab: { value: 2 }, r2_a: { value: 12 } },
    '30N': { chi2_red: 2, parameters: { DW_AB: { value: 3 } }, r2_a: { value: 10 } },
  };
  const labels: Record<string, string> = { '10N': 'G10', '2N': 'A2', '30N': 'L30' };
  const order = (over = {}) =>
    orderedResidues(residues, { query: '', column: 'res', direction: 'asc', ...over }, k => labels[k]);

  it('orders by residue number, not by text', () => {
    expect(order()).toEqual(['2N', '10N', '30N']);
    expect(order({ direction: 'desc' })).toEqual(['30N', '10N', '2N']);
  });

  it('orders by the size of the shift difference, not its sign', () => {
    expect(order({ column: 'dw', direction: 'desc' })).toEqual(['10N', '30N', '2N']);
  });

  it('orders by fit quality and by R2', () => {
    expect(order({ column: 'redchi', direction: 'desc' })).toEqual(['10N', '30N', '2N']);
    expect(order({ column: 'r2' })).toEqual(['10N', '30N', '2N']);
  });

  it('searches the label and the key', () => {
    expect(order({ query: ' l3' })).toEqual(['30N']);
    expect(order({ query: '10n' })).toEqual(['10N']);
  });
});

describe('residueShifts', () => {
  it('works out the minor states from the shift differences', () => {
    const residue = { cs_a: { value: 120 }, dw_ab: { value: 1.5 }, parameters: { dw_ac: { value: -2 } } };
    expect(residueShifts(residue, null, null)).toEqual({ csA: 120, csB: 121.5, csC: 118, dw: 1.5 });
  });

  it('falls back to the pick, then to the starting value, for the major state', () => {
    expect(residueShifts({}, { cs_a: 119 }, 118).csA).toBe(119);
    expect(residueShifts({}, { cs_a: null }, 118).csA).toBe(118);
    expect(residueShifts(undefined, null, undefined).csA).toBeNull();
  });
});

describe('nearestResiduals', () => {
  const fitted = { x: [0, 10, 20], y: [1, 2, 3] };

  it('compares each point with the nearest one of the curve, in units of its error', () => {
    expect(nearestResiduals({ x: [1, 19], y: [2, 2], y_err: [0.5, 0] }, fitted)).toEqual([
      { x: 1, residual: 2 },
      { x: 19, residual: -1 },
    ]);
  });

  it('has nothing to show without a curve', () => {
    expect(nearestResiduals({ x: [1], y: [1] }, {})).toEqual([]);
  });
});
