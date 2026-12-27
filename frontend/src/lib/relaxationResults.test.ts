import { describe, expect, it } from 'vitest';
import type { PeakResult } from '../components/relaxation/types';
import {
  decayCurve, decayResiduals, formatEstimate, orderedPeaks, quantile, quantityOf, rateOf, relativeError,
  relaxationSummary, residueLabel, timeOf,
} from './relaxationResults';

const peak = (over: Partial<PeakResult> = {}): PeakResult => ({
  assignment: 'K3N-H', res_num: 3, res_name: 'LYS', rate: 4, rate_err: 0.2, rate_err_cov: 0.1, rate_err_resampled: 0.4,
  interval_95: [3.5, 5], amplitude: 100, amplitude_err: 1, chisqr: 8, redchi: 1, times: [0, 0.1, 0.1],
  intensities: [102, 67, 70], intensities_err: [2, 2, 2], fit_intensities: [100, 67, 67], ...over,
});

describe('relaxation results', () => {
  it('names what is measured', () => {
    expect(quantityOf('R1')).toMatchObject({ name: 'R₁', time: 'T₁', isRatio: false });
    expect(quantityOf('T2')).toMatchObject({ name: 'R₂', time: 'T₂' });
    expect(quantityOf('hetNOE')).toMatchObject({ name: 'hetNOE', isRatio: true });
  });

  it('shortens backbone amides only', () => {
    expect(residueLabel('K3N-H')).toBe('K3');
    expect(residueLabel('N30ND2-HD21')).toBe('N30ND2-HD21');
  });

  it('takes the chosen error, and falls back where the run did not give it', () => {
    expect(rateOf(peak(), 'covariance').bounds).toMatchObject({ low: 3.9, isInterval: false });
    expect(rateOf(peak(), 'resampled').bounds).toMatchObject({ low: 3.6 });
    expect(rateOf(peak(), 'interval_95').bounds).toEqual({ low: 3.5, high: 5, isInterval: true });
    expect(rateOf(peak({ interval_95: undefined }), 'interval_95').bounds!.high).toBeCloseTo(4 + 1.95996 * 0.4);
    expect(rateOf(peak({ rate_err_resampled: undefined }), 'resampled').bounds!.high).toBeCloseTo(4.2);
    expect(rateOf(peak(), 'none').bounds).toBeNull();
  });

  it('turns a rate into a time constant in ms with its error', () => {
    const time = timeOf(rateOf(peak(), 'covariance'));
    expect(time.value).toBe(250);
    expect(time.bounds!.high).toBeCloseTo(256.25);
    expect(timeOf(rateOf(peak(), 'interval_95')).bounds).toMatchObject({ low: 200, high: 1000 / 3.5 });
    expect(timeOf({ value: -0.1, bounds: null }).value).toBeNull();
  });

  it('writes errors and intervals', () => {
    expect(formatEstimate(rateOf(peak(), 'covariance'), 's⁻¹')).toBe('4.00 ± 0.10 s⁻¹');
    expect(formatEstimate(rateOf(peak(), 'interval_95'))).toBe('4.0 [3.5, 5.0]');
    expect(formatEstimate({ value: null, bounds: null })).toBe('—');
    expect(relativeError(rateOf(peak({ rate: -4 }), 'covariance'))).toBeCloseTo(2.5);
  });

  it('interpolates quantiles', () => {
    expect(quantile([3, 1, null, 2], 0.5)).toBe(2);
    expect(quantile([0, 10], 0.1)).toBeCloseTo(1);
    expect(quantile([], 0.5)).toBeNull();
  });

  it('sums up the residues that are not left out', () => {
    const peaks = [peak(), peak({ assignment: 'N4N-H', rate: 0.5 }), peak({ assignment: 'Q5N-H', rate: 100 })];
    const summary = relaxationSummary(peaks, ['Q5N-H'], 'covariance');
    expect(summary).toMatchObject({ included: 2, total: 3, rate: 2.25, delays: 3, distinctDelays: 2, belowLimit: 1 });
  });

  it('searches and sorts, with unnumbered residues last', () => {
    const peaks = [peak({ assignment: 'x', res_num: undefined, res_name: undefined, rate: 9 }), peak({ assignment: 'G12N-H', res_num: 12, res_name: 'GLY', rate: 2 }), peak()];
    const order = (query: string, column: 'res' | 'rate' | 'time', direction: 'asc' | 'desc') =>
      orderedPeaks(peaks, { query, column, direction }, 'covariance').map(p => p.assignment);
    expect(order('', 'res', 'asc')).toEqual(['K3N-H', 'G12N-H', 'x']);
    expect(order('', 'res', 'desc')).toEqual(['G12N-H', 'K3N-H', 'x']);
    expect(order('', 'time', 'asc')).toEqual(['x', 'K3N-H', 'G12N-H']);
    expect(order('12gly', 'rate', 'asc')).toEqual(['G12N-H']);
  });

  it('draws the decay over the delay in ms, although the delays are saved in seconds', () => {
    expect(decayCurve(peak()).x.at(-1)).toBeCloseTo(100);
    const dense = decayCurve(peak({ fit_times_dense: [0, 0.2], fit_intensities_dense: [100, 45], fit_uncertainty_dense: [1, 2] }));
    expect(dense).toEqual({ x: [0, 200], y: [100, 45], low: [99, 43], high: [101, 47] });
    expect(decayResiduals(peak())).toEqual([{ x: 0, residual: 1 }, { x: 100, residual: 0 }, { x: 100, residual: 1.5 }]);
    expect(decayResiduals(peak({ intensities_err: undefined }))).toEqual([]);
  });
});
