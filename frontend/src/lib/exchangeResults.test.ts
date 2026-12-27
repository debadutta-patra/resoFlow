import { describe, expect, it } from 'vitest';
import { cpmgFitted, cpmgMeasured, cpmgResiduals, experimentLabel, isCpmgExperiment } from './exchangeResults';

describe('isCpmgExperiment', () => {
  it('trusts the type, then the name', () => {
    expect(isCpmgExperiment({ experiment_type: 'cest', b1_label: 'cpmg' })).toBe(false);
    expect(isCpmgExperiment({ b1_label: 'CPMG 600' })).toBe(true);
    expect(isCpmgExperiment({ exp_name: 'cest_25hz', exp_points: { x: [120], y: [1] } })).toBe(false);
  });

  it('else looks at the values: R2 rates are larger than normalised intensities', () => {
    expect(isCpmgExperiment({ exp_points: { x: [25], y: [12] } })).toBe(true);
    expect(isCpmgExperiment({ exp_points: { x: [25], y: [0.4] } })).toBe(false);
  });
});

describe('CPMG curves', () => {
  it('reads both shapes the engine output is parsed into', () => {
    expect(cpmgMeasured({ nu_cpmg: [50], r2eff: [12], r2eff_err: [0.2] })).toEqual({ x: [50], y: [12], y_err: [0.2] });
    expect(cpmgFitted({ fit_curve: { nu_cpmg: [50], r2eff: [11] } })).toEqual({ x: [50], y: [11] });
    expect(cpmgFitted({ calc_points: { x: [1], y: [2] } })).toEqual({ x: [1], y: [2] });
  });

  it('names an experiment by its label, field, name or number', () => {
    expect(experimentLabel({ b1_label: 'a', b0: 600 }, 0)).toBe('a');
    expect(experimentLabel({ b0: 600 }, 0)).toBe('600MHz');
    expect(experimentLabel({}, 1)).toBe('Exp 2');
  });

  it('orders the residuals by frequency', () => {
    const exp = { exp_points: { x: [200, 50], y: [10, 14], y_err: [1, 1] }, calc_points: { x: [50, 200], y: [13, 12] } };
    expect(cpmgResiduals(exp)).toEqual([{ x: 50, residual: 1 }, { x: 200, residual: -2 }]);
  });
});
