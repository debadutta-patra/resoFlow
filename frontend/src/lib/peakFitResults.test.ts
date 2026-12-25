import { describe, expect, it } from 'vitest';
import {
  flattenResults,
  lostPeaks,
  peaksFromRows,
  planeValue,
  residualsOf,
  resultsCsv,
  sortPeaks,
  type FittedPlanes,
} from './peakFitResults';

const nested = [
  { assignment: '10ALA', clustid: 2, memcnt: 2, center_x_ppm: 8.4, planes: [{ plane: 0, height: 10 }, { plane: 1, height: 1 }] },
  { assignment: '9LEU', clustid: 1, center_x_ppm: 9.1, planes: [{ plane: 0, height: 5 }, { plane: 1, height: 5, center_x_ppm: 9.2 }] },
  { assignment: '23ILE', clustid: 1, planes: [{ plane: 0, height: 7 }] },
];
const planes: FittedPlanes = {
  n_planes: 2,
  axis: { name: 'Offset', unit: 'ppm', values: [null, 106.5] },
  residuals: {
    1: [
      { at_top: [1, -2.5], largest: { plane: 1, residual: -6 }, q: 0.05, q_noise: 0.04 },
      { at_top: [0.5, null], largest: { plane: 0, residual: 3 }, q: 0.3, q_noise: 0.1 },
    ],
    2: [{ at_top: [7, null], largest: { plane: 0, residual: 7 }, q: null, q_noise: null }],
  },
  noise_sigma: 1,
  message: null,
};

describe('peaksFromRows', () => {
  it('gives one entry per peak with every plane', () => {
    const peaks = peaksFromRows(flattenResults(nested));
    expect(peaks.map(peak => [peak.assignment, peak.planes.size])).toEqual([['10ALA', 2], ['9LEU', 2], ['23ILE', 1]]);
    expect(peaks[0].clusterSize).toBe(2);
  });

  it('uses the shape of the plane when it was saved per plane', () => {
    const leu = peaksFromRows(flattenResults(nested))[1];
    expect([leu.planes.get(0)?.center_x_ppm, leu.planes.get(1)?.center_x_ppm]).toEqual([9.1, 9.2]);
  });

  it('reads the older flat format', () => {
    const flat = [
      { assignment: 'A', clustid: 1, plane: 0 },
      { assignment: 'A', clustid: 1, plane: 1 },
    ];
    expect(peaksFromRows(flattenResults(flat))).toHaveLength(1);
  });

  it('keeps two peaks with the same name apart', () => {
    const rows = [
      { assignment: '?', clustid: 1, plane: 0, height: 1 },
      { assignment: '?', clustid: 1, plane: 0, height: 2 },
    ];
    expect(peaksFromRows(rows).map(peak => peak.planes.get(0)?.height)).toEqual([1, 2]);
  });
});

describe('sortPeaks', () => {
  const peaks = peaksFromRows(flattenResults(nested));
  const names = (...args: [any, boolean, number]) => sortPeaks(peaks, args[0], args[1], args[2], planes).map(p => p.assignment);

  it('orders assignments by residue number', () => {
    expect(names('assignment', true, 0)).toEqual(['9LEU', '10ALA', '23ILE']);
  });

  it('follows the plane and keeps missing values last in both directions', () => {
    expect(names('height', false, 0)).toEqual(['10ALA', '23ILE', '9LEU']);
    expect(names('height', false, 1)).toEqual(['9LEU', '10ALA', '23ILE']);
    expect(names('height', true, 1)).toEqual(['10ALA', '9LEU', '23ILE']);
  });

  it('sorts residuals by size, not by sign', () => {
    expect(names('largest', false, 1)).toEqual(['10ALA', '9LEU', '23ILE']);
    expect(names('residual', false, 1)[0]).toBe('9LEU');
  });

  it('sorts by the quality factor', () => {
    expect(names('q', false, 1)).toEqual(['23ILE', '9LEU', '10ALA']);
  });
});

it('finds the residuals of each peak of a cluster', () => {
  const [, leu, ile] = peaksFromRows(flattenResults(nested));
  expect(residualsOf(planes, leu)?.at_top).toEqual([1, -2.5]);
  expect(residualsOf(planes, ile)?.at_top).toEqual([0.5, null]);
  expect(residualsOf(null, leu)).toBeUndefined();
  expect(residualsOf({ ...planes, residuals: {} }, leu)).toBeUndefined();
});

it('lists lost peaks with the first plane they were lost in', () => {
  const problem = 'The fitted position is outside the fitting window of the peak.';
  const peaks = peaksFromRows(
    flattenResults([
      { assignment: '10ALA', clustid: 1, planes: [{ plane: 0 }, { plane: 2, problem }, { plane: 1, problem }] },
      { assignment: '17LEU', clustid: 1, planes: [{ plane: 0 }, { plane: 1 }] },
    ]),
  );
  expect(lostPeaks(peaks)).toEqual([{ peak: peaks[0], plane: 1, planeCount: 2 }]);
});

it('names what a plane was recorded with', () => {
  expect(planeValue(0, planes.axis)).toBe('reference');
  expect(planeValue(1, planes.axis)).toBe('106.5 ppm');
  expect(planeValue(1, { name: 'Plane', unit: '', values: null })).toBe('');
});

describe('resultsCsv', () => {
  const rows = flattenResults([{ assignment: 'A,1', clustid: 1, planes: [{ plane: 1, height: 5, chisqr: 3, redchi: 1.5 }] }]);

  it('holds the plane value, statistics and residual', () => {
    const [header, line] = resultsCsv(rows, planes, true).split('\n');
    expect(header.endsWith('chisqr,redchi,residual,q_all_planes,q_noise_only,problem,Offset (ppm)')).toBe(true);
    expect(line.startsWith('"A,1",')).toBe(true);
    expect(line.endsWith('3,1.5,-2.5,0.05,0.04,,106.5')).toBe(true);
  });

  it('leaves out statistics that are those of another plane', () => {
    expect(resultsCsv(rows, planes, false).split('\n')[1].endsWith(',,,-2.5,0.05,0.04,,106.5')).toBe(true);
  });
});
