import { describe, expect, it } from 'vitest';
import {
  type ChemexResults, fieldRates, nearestResiduals, offsetRange, orderedResidues, rateFields, residualRange,
  residueAt, residueR2, residueShifts, residueValue, resultsSummary, selectStep, stepConditions, stepKinetics,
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

const twoTemperatures = results({
  global: {
    'kex_ab, t->25.0c': 309.718, 'kex_ab, t->25.0c_err': 50.783, 'KEX_AB, T->25.0C': 309.718,
    'kex_ab, t->35.0c': 452.344, 'kex_ab, t->35.0c_err': 53.79,
    'pb, t->25.0c': 0.0037, 'pb, t->25.0c_err': 0.0002, 'pb, t->35.0c': 0.0039, 'pb, t->35.0c_err': 0.0002,
    'kab, t->25.0c': 1.15, 'kab, t->35.0c': 1.77, 'kba, t->25.0c': 308.6, 'kba, t->35.0c': 450.6,
    'tau_b, t->25.0c': 3.24, 'tau_b, t->25.0c_err': 0.53, 'tau_b, t->35.0c': 2.22, 'tau_b, t->35.0c_err': 0.26,
    chi2: 575.6,
  },
  residues: {
    '14N': {
      parameters: {
        'dw_ab, t->25.0c': 6.595, 'dw_ab, t->25.0c_err': 0.096, 'dw_ab, t->35.0c': 6.626, 'dw_ab, t->35.0c_err': 0.079,
        'cs_a, t->25.0c': 113.589, 'cs_a, t->35.0c': 113.589, 'cs_b, t->25.0c': 120.184, 'cs_b, t->35.0c': 120.215,
        'r2_a, t->25.0c, b0->600.3mhz': 10.8, 'r2_a, t->25.0c, b0->600.3mhz_err': 0.25,
        'r2_a, t->35.0c, b0->600.3mhz': 10.3, 'r2_a, t->35.0c, b0->800.0mhz': 12.1,
      },
    },
  },
});

describe('stepKinetics', () => {
  it('prefers the step over the whole fit, whatever the case of the name', () => {
    expect(stepKinetics(stepped, 'PB')[0].kex.formatted).toContain('310');
    expect(stepKinetics(results(), '')[0].kex.formatted).toContain('200');
  });

  it('shows the population as a percentage', () => {
    expect(stepKinetics(results(), '')[0].pb.formatted).toContain('5');
    expect(stepKinetics(results(), '')[0].pb.formatted).toContain('%');
  });

  it('takes the kinetics of the residue when residues were fitted on their own', () => {
    const individual = results({ fit_mode: 'individual', global: {}, residues: { '7N': { parameters: { kex_ab: 412, kex_ab_err: 9 } } } });
    expect(stepKinetics(individual, '', '7N')[0].kex.formatted).toContain('412');
    expect(stepKinetics(individual, '')[0].kex.formatted).toBe('—');
    expect(stepKinetics(results({ residues: { '7N': { parameters: { kex_ab: 412 } } } }), '', '7N')[0].kex.formatted).toContain('200');
  });

  it('gives one entry without conditions for a fit with one set, also if it has a temperature', () => {
    const warm = results({ global: { 'kex_ab, t->25.0c': 380, 'KEX_AB, T->25.0C': 380, kex_ab: 380 } });
    expect(stepKinetics(warm, '').map(k => [k.conditions, k.kex.formatted])).toEqual([['', expect.stringContaining('380')]]);
  });

  it('gives every temperature its own values and errors', () => {
    const kinetics = stepKinetics(twoTemperatures, '');
    expect(kinetics.map(k => k.conditions)).toEqual(['25.0 °C', '35.0 °C']);
    expect(kinetics.map(k => k.kex.formatted)).toEqual([expect.stringMatching(/310.*51|309\.7.*50\.8/), expect.stringMatching(/452.*54|452\.3.*53\.8/)]);
    expect(kinetics.map(k => k.tauB.formatted)).toEqual([expect.stringContaining('3.2'), expect.stringContaining('2.2')]);
    expect(kinetics.every(k => k.kab.formatted !== '—' && k.kba.formatted !== '—' && k.pb.formatted !== '—')).toBe(true);
  });
});

describe('residues of a step with several sets of conditions', () => {
  const [cold, warm] = stepConditions(selectStep(twoTemperatures, ''));
  const residue = twoTemperatures.residues['14N'];

  it('have the values of each set by their plain names', () => {
    expect(residueValue(residueAt(residue, cold), 'dw_ab')).toEqual({ value: 6.595, stderr: 0.096 });
    expect(residueValue(residueAt(residue, warm), 'dw_ab')).toEqual({ value: 6.626, stderr: 0.079 });
    expect(residueShifts(residueAt(residue, warm), null, null)).toMatchObject({ csA: 113.589, csB: 120.215, dw: 6.626 });
  });

  it('keep the rates per field apart', () => {
    expect(fieldRates(residueAt(residue, cold))).toEqual([{ field: 600, value: 10.8, stderr: 0.25 }]);
    expect(fieldRates(residueAt(residue, warm)).map(r => [r.field, r.value])).toEqual([[600, 10.3], [800, 12.1]]);
    expect(residueValue(residue, 'dw_ab')).toEqual({});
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
