import { describe, expect, it } from 'vitest';
import { excludedPlaneCount, togglePlaneExclusion } from './relaxationExclusions';

describe('togglePlaneExclusion', () => {
  it('adds a plane sorted', () => {
    expect(togglePlaneExclusion({}, 7, 3)).toEqual({ 7: [3] });
    expect(togglePlaneExclusion({ 7: [3] }, 7, 1)).toEqual({ 7: [1, 3] });
  });

  it('removes a plane and drops the spectrum key when it was the last', () => {
    expect(togglePlaneExclusion({ 7: [1, 3] }, 7, 1)).toEqual({ 7: [3] });
    expect(togglePlaneExclusion({ 7: [3] }, 7, 3)).toEqual({});
  });

  it('does not touch other spectra', () => {
    expect(togglePlaneExclusion({ 7: [1], 8: [2] }, 7, 5)).toEqual({ 7: [1, 5], 8: [2] });
  });
});

describe('excludedPlaneCount', () => {
  it('counts every excluded plane', () => {
    expect(excludedPlaneCount({})).toBe(0);
    expect(excludedPlaneCount({ 7: [1, 2], 8: [4] })).toBe(3);
  });
});
