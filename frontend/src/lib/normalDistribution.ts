/**
 * The distributions that covariance errors stand for. The covariance method draws no samples:
 * a value and its standard error describe a normal distribution. The results have the shape of
 * the server's histograms, with a density relative to the peak in place of counts.
 */

/** Below this fraction of the value, an error cannot be told apart from none on an axis. */
const SMALLEST_RELATIVE_ERROR = 1e-10;

export const NO_ERROR_MESSAGE =
  'The saved covariance error of this parameter is zero or too small to draw. Run the analysis again to calculate it anew.';

/** Whether a method has only a value and an error for each parameter, and no samples. */
export function hasNoSamples(methodName: string): boolean {
  return methodName.toLowerCase() === 'covariance';
}

export interface NormalParameter {
  value: number;
  error: number;
}

/** Value and error from an entry of the summary, or null if they give no distribution. */
export function normalParameter(
  item: { median?: number; mean?: number; standard_deviation?: number; std_dev?: number; std?: number } | undefined
): NormalParameter | null {
  const value = item?.median ?? item?.mean;
  const error = item?.standard_deviation ?? item?.std_dev ?? item?.std;
  if (value == null || error == null || !Number.isFinite(value) || !Number.isFinite(error)) return null;
  return error > Math.abs(value) * SMALLEST_RELATIVE_ERROR ? { value, error } : null;
}

/** Evenly spaced positions in units of the error, from -limit to limit. */
function positions(limit: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => -limit + (2 * limit * i) / (count - 1));
}

export function normalDistribution({ value, error }: NormalParameter) {
  const z = positions(4, 161);
  return {
    sample_count: 0,
    bin_centers: z.map(u => value + u * error),
    counts: z.map(u => Math.exp(-0.5 * u * u)),
    median: value,
    std_dev: error,
    percentile_95_lower: value - 1.95996 * error,
    percentile_95_upper: value + 1.95996 * error,
  };
}

/** The joint normal distribution of two parameters with correlation r; one row for each y. */
export function normalJointDistribution(x: NormalParameter, y: NormalParameter, r: number) {
  const z = positions(3.5, 71);
  const rho = Math.max(-0.999, Math.min(0.999, r));
  const factor = -0.5 / (1 - rho * rho);
  return {
    sample_count: 0,
    correlation_r: r,
    x_centers: z.map(u => x.value + u * x.error),
    y_centers: z.map(v => y.value + v * y.error),
    counts_2d: z.map(v => z.map(u => Math.exp(factor * (u * u - 2 * rho * u * v + v * v)))),
  };
}
