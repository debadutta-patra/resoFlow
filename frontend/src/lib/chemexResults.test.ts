import { describe, expect, it } from 'vitest';
import {
  type ChemexResults, fieldRates, nearestResiduals, offsetRange, orderedResidues, rateFields, residualRange,
  residueR2, residueShifts, residueValue, resultsSummary, selectStep, stepKinetics,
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

  it('takes the kinetics of the residue when residues were fitted on their own', () => {
    const individual = results({ fit_mode: 'individual', global: {}, residues: { '7N': { parameters: { kex_ab: 412, kex_ab_err: 9 } } } });
    expect(stepKinetics(individual, '', '7N').kex.formatted).toContain('412');
    expect(stepKinetics(individual, '').kex.formatted).toBe('—');
    expect(stepKinetics(results({ residues: { '7N': { parameters: { kex_ab: 412 } } } }), '', '7N').kex.formatted).toContain('200');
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

describe('residue values', () => {
  it('are read with their errors in both forms of the engine files', () => {
    expect(residueValue({ dw_ab: { value: 1.5, stderr: 0.1 } }, 'dw_ab')).toEqual({ value: 1.5, stderr: 0.1 });
    expect(residueValue({ parameters: { dw_ab: 1.5, dw_ab_err: 0.1 } }, 'dw_ab')).toEqual({ value: 1.5, stderr: 0.1 });
    expect(residueValue({ parameters: { DW_AB: { value: 3 } } }, 'dw_ab')).toEqual({ value: 3, stderr: undefined });
    expect(residueValue(undefined, 'dw_ab')).toEqual({});
  });

  it('include R2 under any of its names', () => {
    expect(residueR2({ parameters: { r2a_a: 9 } }).value).toBe(9);
    expect(residueR2({ r2_b: { '600': { value: 11, error: 0.2 } } }, 'b')).toEqual({ value: 11, stderr: 0.2 });
    expect(residueR2({})).toEqual({});
  });
});

describe('rates at each field', () => {
  const lower = { parameters: { 'r2_a, b0->800.0mhz': 2.8, 'r2_a, b0->800.0mhz_err': 0.1, 'r2_a, b0->499.8mhz': 2.3, r2_a: 2.8, 'r2_b, b0->800.0mhz': 9 } };
  const upper = { parameters: { 'R2_A, B0->500.0MHZ': { value: 4, stderr: 0.3 } } };

  it('are found in both forms, lowest field first', () => {
    expect(fieldRates(lower)).toEqual([{ field: 500, value: 2.3, stderr: undefined }, { field: 800, value: 2.8, stderr: 0.1 }]);
    expect(fieldRates(upper)).toEqual([{ field: 500, value: 4, stderr: 0.3 }]);
    expect(rateFields({ a: upper, b: lower, c: {} })).toEqual([500, 800]);
  });

  it('can order the table', () => {
    const order = orderedResidues({ '1N': upper, '2N': lower }, { query: '', column: 'r2:500', direction: 'asc' }, k => k);
    expect(order).toEqual(['2N', '1N']);
  });
});

describe('plot ranges', () => {
  it('share one reversed offset axis', () => {
    expect(offsetRange([{ x: [110, 120] }, { x: [130] }, {}])).toEqual([130.4, 109.6]);
    expect(offsetRange([{}])).toBeUndefined();
  });

  it('keep every residual in view', () => {
    expect(residualRange([])).toEqual([-3.5, 3.5]);
    expect(residualRange([{ residual: -10 }, { residual: 2 }])).toEqual([-11, 11]);
  });
});

describe('resultsSummary', () => {
  it('takes the last step, and is null without fitted residues', () => {
    expect(resultsSummary(results())).toEqual({ redchi: 1.5, residueCount: 1 });
    expect(resultsSummary(stepped)?.residueCount).toBe(1);
    expect(resultsSummary(results({ residues: {} }))).toBeNull();
    expect(resultsSummary(null)).toBeNull();
  });
});
