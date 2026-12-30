import { describe, expect, it } from 'vitest';
import { hasNoSamples, normalDistribution, normalJointDistribution, normalParameter } from './normalDistribution';

describe('normalDistribution', () => {
  it('peaks at the value and falls to exp(-1/2) one error away', () => {
    const d = normalDistribution({ value: 8, error: 0.2 });
    const at = (x: number) => d.counts[d.bin_centers.findIndex(c => Math.abs(c - x) < 1e-9)];
    expect(at(8)).toBeCloseTo(1);
    expect(at(8.2)).toBeCloseTo(Math.exp(-0.5));
    expect(d.percentile_95_upper).toBeCloseTo(8.392, 3);
  });

  it('tilts the joint distribution with the sign of the correlation, one row for each y', () => {
    const joint = (r: number) => normalJointDistribution({ value: 0, error: 1 }, { value: 100, error: 10 }, r);
    const last = joint(0.8).counts_2d.length - 1;
    expect(joint(0.8).counts_2d[last][last]).toBeGreaterThan(joint(0.8).counts_2d[last][0]);
    expect(joint(-0.8).counts_2d[last][last]).toBeLessThan(joint(-0.8).counts_2d[last][0]);
    expect(joint(1).counts_2d.flat().every(Number.isFinite)).toBe(true);
    // Uncorrelated: the density along x does not depend on the error of y
    const flat = joint(0);
    expect(flat.counts_2d[35][45]).toBeCloseTo(Math.exp(-0.5 * flat.x_centers[45] ** 2));
  });

  it('refuses errors that are missing or vanish next to the value', () => {
    expect(normalParameter({ median: 3.9e8, standard_deviation: 3e-9 })).toBeNull();
    expect(normalParameter({ median: 1, standard_deviation: 0 })).toBeNull();
    expect(normalParameter({ median: 1 })).toBeNull();
    expect(normalParameter(undefined)).toBeNull();
    expect(normalParameter({ median: 0, std_dev: 0.1 })).toEqual({ value: 0, error: 0.1 });
  });

  it('knows which method has no samples', () => {
    expect([hasNoSamples('covariance'), hasNoSamples('mcmc')]).toEqual([true, false]);
  });
});
