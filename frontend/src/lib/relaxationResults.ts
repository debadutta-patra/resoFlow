/** Numbers of a relaxation fit as the results tab shows them: rates, time constants and their errors. */

import type { PeakResult, RatePlotErrorType } from '../components/relaxation/types';
import { formatUncertainty, getPdgPrecision } from './uncertaintyFormatter';

/** Residues below this hetNOE are left out of spectral density mapping by default. */
export const NOE_LIMIT = 0.65;

export interface Quantity {
  /** A ratio of two intensities; it has no decay and no time constant. */
  isRatio: boolean;
  name: string;
  unit: string;
  time: string;
}

/** What an analysis of this type measures. */
export function quantityOf(analysisType: string): Quantity {
  const index = analysisType.match(/^[RT]([12])$/i)?.[1];
  if (!index) return { isRatio: true, name: 'hetNOE', unit: '', time: '' };
  const sub = index === '1' ? '₁' : '₂';
  return { isRatio: false, name: `R${sub}`, unit: 's⁻¹', time: `T${sub}` };
}

/** "K3" for "K3N-H"; other atoms keep their full name. */
export const residueLabel = (assignment: string) => assignment.replace(/^([A-Za-z]{0,3}\d+)N-HN?$/, '$1');

export interface Estimate {
  value: number | null;
  /** Error bar; `isInterval` when it comes from the samples and need not be symmetric. */
  bounds: { low: number; high: number; isInterval: boolean } | null;
}

/** The fitted rate or ratio with the chosen kind of error. */
export function rateOf(peak: PeakResult, errorType: RatePlotErrorType): Estimate {
  const symmetric = (sigma: number): Estimate => ({
    value: peak.rate,
    bounds: { low: peak.rate - sigma, high: peak.rate + sigma, isInterval: false },
  });
  const resampled = peak.rate_err_resampled ?? peak.rate_err;
  const interval = errorType === 'interval_95' ? peak.interval_95 : errorType === 'interval_68' ? peak.interval_68 : undefined;
  if (interval?.length === 2) return { value: peak.rate, bounds: { low: interval[0], high: interval[1], isInterval: true } };
  switch (errorType) {
    case 'none':
      return { value: peak.rate, bounds: null };
    case 'covariance':
      return symmetric(peak.rate_err_cov ?? peak.rate_err);
    case 'interval_95':
      return symmetric(1.95996 * resampled);
    default:
      return symmetric(resampled);
  }
}

/** The time constant 1/R in ms. */
export function timeOf(rate: Estimate): Estimate {
  const { value, bounds } = rate;
  if (value == null || !(value > 0)) return { value: null, bounds: null };
  const time = 1000 / value;
  if (!bounds) return { value: time, bounds: null };
  if (bounds.isInterval) {
    return { value: time, bounds: bounds.low > 0 ? { low: 1000 / bounds.high, high: 1000 / bounds.low, isInterval: true } : null };
  }
  const sigma = (time * (bounds.high - value)) / value;
  return { value: time, bounds: { low: time - sigma, high: time + sigma, isInterval: false } };
}

/** "3.21 ± 0.07 s⁻¹", or "3.21 [3.07, 3.36] s⁻¹" for an interval. */
export function formatEstimate({ value, bounds }: Estimate, unit = ''): string {
  if (value == null) return '—';
  if (!bounds?.isInterval) return formatUncertainty(value, bounds ? bounds.high - value : null, { unit }).formatted;
  const { decimals } = getPdgPrecision((bounds.high - bounds.low) / 2);
  return `${value.toFixed(decimals)} [${bounds.low.toFixed(decimals)}, ${bounds.high.toFixed(decimals)}]${unit && ` ${unit}`}`;
}

/** Half the error bar in percent of the value. */
export function relativeError({ value, bounds }: Estimate): number | null {
  return value && bounds ? (50 * (bounds.high - bounds.low)) / Math.abs(value) : null;
}

/** Value at a fraction of the sorted list, interpolated between neighbours. */
export function quantile(values: Array<number | null>, fraction: number): number | null {
  const sorted = values.filter((v): v is number => v != null && Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const at = (sorted.length - 1) * fraction;
  const below = Math.floor(at);
  return sorted[below] + (at - below) * ((sorted[below + 1] ?? sorted[below]) - sorted[below]);
}

export const median = (values: Array<number | null>) => quantile(values, 0.5);

/** Summary over the residues that are not left out. */
export function relaxationSummary(peaks: PeakResult[], excluded: string[], errorType: RatePlotErrorType) {
  const included = peaks.filter(p => !excluded.includes(p.assignment));
  const rates = included.map(p => rateOf(p, errorType));
  const values = rates.map(r => r.value);
  const times = peaks.reduce<number[]>((longest, p) => (p.times.length > longest.length ? p.times : longest), []);
  return {
    included: included.length,
    total: peaks.length,
    rate: median(values),
    range: [quantile(values, 0.1), quantile(values, 0.9)] as const,
    time: median(rates.map(r => timeOf(r).value)),
    redchi: median(included.map(p => p.redchi)),
    delays: times.length,
    distinctDelays: new Set(times).size,
    error: median(rates.map(relativeError)),
    belowLimit: values.filter(v => v != null && v < NOE_LIMIT).length,
  };
}

export type PeakSortColumn = 'res' | 'rate' | 'time' | 'redchi' | 'error';

/** The residues that match the search, in table order; ones without a value come last. */
export function orderedPeaks(
  peaks: PeakResult[],
  { query, column, direction }: { query: string; column: PeakSortColumn; direction: 'asc' | 'desc' },
  errorType: RatePlotErrorType,
): PeakResult[] {
  const wanted = query.trim().toLowerCase();
  const valueOf = (p: PeakResult): number | null => {
    switch (column) {
      case 'res':
        return p.res_num ?? null;
      case 'redchi':
        return p.redchi;
      case 'time':
        return timeOf(rateOf(p, errorType)).value;
      case 'error':
        return relativeError(rateOf(p, errorType));
      default:
        return p.rate;
    }
  };
  const sign = direction === 'asc' ? 1 : -1;
  return peaks
    .filter(p => !wanted || p.assignment.toLowerCase().includes(wanted) || `${p.res_num ?? ''}${p.res_name ?? ''}`.toLowerCase().includes(wanted))
    .sort((a, b) => {
      const [x, y] = [valueOf(a), valueOf(b)];
      if (x == null || y == null) return x === y ? 0 : x == null ? 1 : -1;
      return sign * (x - y);
    });
}

const toMs = (seconds: number) => seconds * 1000;

/** The fitted decay over the delay in ms, with its 1σ band where the fit gave one. */
export function decayCurve(peak: PeakResult): { x: number[]; y: number[]; low?: number[]; high?: number[] } {
  const { fit_times_dense: times, fit_intensities_dense: fitted, fit_uncertainty_dense: sigma } = peak;
  if (times?.length && fitted?.length) {
    return {
      x: times.map(toMs),
      y: fitted,
      ...(sigma?.length && { low: fitted.map((v, i) => v - sigma[i]), high: fitted.map((v, i) => v + sigma[i]) }),
    };
  }
  const last = Math.max(0, ...peak.times);
  const x = Array.from({ length: 100 }, (_, i) => (i * last) / 99);
  return { x: x.map(toMs), y: x.map(t => peak.amplitude * Math.exp(-peak.rate * t)) };
}

/** Distance of every measured intensity from the fit in units of its error. */
export function decayResiduals(peak: PeakResult): Array<{ x: number; residual: number }> {
  return peak.times.flatMap((t, i) => {
    const sigma = peak.intensities_err?.[i];
    const fitted = peak.fit_intensities?.[i];
    return sigma && fitted != null ? [{ x: toMs(t), residual: (peak.intensities[i] - fitted) / sigma }] : [];
  });
}
