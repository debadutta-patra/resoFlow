import { describe, expect, it } from 'vitest';
import { contourFigure, FIGURE_COLORS, residualLimit, surfaceFigure, wireframe, type ClusterSurface } from './clusterFigure';
import { profileFigure } from './planeProfile';
import { peaksFromRows, type FittedPlanes } from './peakFitResults';

const surface: ClusterSurface = {
  cluster_id: 3,
  plane: 1,
  x_ppm: [8.5, 8.4],
  y_ppm: [120, 121],
  xlabel: 'HN (ppm)',
  ylabel: '15N (ppm)',
  experimental: [[100, 50], [null, 20]],
  model: [[90, 52], [null, 21]],
  residuals: [[10, -2], [null, -1]],
  intensity_range: [-40, 400],
  noise_sigma: 1,
  largest_residual: 0.1,
  peaks: [{ assignment: '10ALA', x_ppm: 8.5, y_ppm: 120, height: 110 }],
};
const colors = FIGURE_COLORS.light;

describe('wireframe', () => {
  it('draws every row and column and breaks at missing points', () => {
    const line = wireframe(surface.x_ppm, surface.y_ppm, surface.experimental);
    expect(line.z).toEqual([100, 50, null, null, 20, null, 100, null, null, 50, 20, null]);
    expect(line.x).toEqual([8.5, 8.4, null, null, 8.4, null, 8.5, null, null, 8.4, 8.4, null]);
  });
});

describe('residualLimit', () => {
  it('is the largest residual, in either direction', () => {
    expect(residualLimit(surface)).toBe(10);
    expect(residualLimit({ ...surface, residuals: [[1, -20]] })).toBe(20);
    expect(residualLimit({ ...surface, noise_sigma: null })).toBe(10);
  });

  it('does not stretch pure noise over the whole scale', () => {
    expect(residualLimit({ ...surface, noise_sigma: 10 })).toBe(50);
  });
});

describe('surfaceFigure', () => {
  const zRange = (lock: boolean) => surfaceFigure(surface, colors, lock).layout.scene.zaxis.range;

  it('locks the height scale to all planes on request', () => {
    expect(zRange(false)[1]).toBeLessThan(150);
    expect(zRange(true)[1]).toBeGreaterThan(400);
    expect(zRange(true)[0]).toBeLessThan(-40);
  });

  it('draws the residuals at their true size, around the zero of the data', () => {
    const missed: ClusterSurface = { ...surface, residuals: [[60, -70], [null, -1]] };
    const { data, layout } = surfaceFigure(missed, colors, false);
    expect(data[0]).toMatchObject({ name: 'Residual', type: 'surface', z: missed.residuals });
    expect(layout.scene.zaxis.range[0]).toBeLessThan(-70);
  });

  it('draws every data point, and the fit as an unbroken line', () => {
    const [, data, fit] = surfaceFigure(surface, colors, false).data as any[];
    expect(data).toMatchObject({ name: 'Data', mode: 'markers', x: [8.5, 8.4, 8.4], y: [120, 120, 121], z: [100, 50, 20] });
    expect(fit).toMatchObject({ name: 'Fit', mode: 'lines' });
    expect(fit.line).not.toHaveProperty('dash');
  });

  it('keeps one scale over the planes when the residuals are small', () => {
    const range = (residual: number) =>
      surfaceFigure({ ...surface, residuals: [[residual, -residual], [null, 0]] }, colors, true).layout.scene.zaxis.range;
    expect(range(3)).toEqual(range(9));
  });

  it('keeps the camera within a cluster', () => {
    const other = surfaceFigure({ ...surface, plane: 9 }, colors, false).layout.uirevision;
    expect(other).toBe(surfaceFigure(surface, colors, false).layout.uirevision);
  });

  it('labels only the chosen peak of a large cluster', () => {
    const peaks = Array.from({ length: 12 }, (_, i) => ({ ...surface.peaks[0], assignment: `${i}ALA` }));
    const labels = (chosen?: string) => (surfaceFigure({ ...surface, peaks }, colors, false, chosen).data[3] as any).text;
    expect(labels('4ALA')).toEqual(['4ALA']);
    expect(labels()).toHaveLength(12);
  });

  it('keeps the data visible when a lost peak has an absurd height', () => {
    for (const height of [2.7e14, -2.7e14]) {
      const figure = surfaceFigure({ ...surface, peaks: [{ ...surface.peaks[0], height }] }, colors, false);
      const [bottom, top] = figure.layout.scene.zaxis.range;
      const label = (figure.data[3] as any).z[0];
      expect(top - bottom).toBeLessThan(200); // the data span 80
      expect(label).toBeGreaterThan(bottom);
      expect(label).toBeLessThan(top);
    }
  });

  it('leaves out peaks the fit lost outside the window, which would stretch the axes', () => {
    const peaks = [...surface.peaks, { assignment: '4ASN', x_ppm: -13000, y_ppm: 120, height: 5e6 }];
    expect((surfaceFigure({ ...surface, peaks }, colors, false, '4ASN').data[3] as any).text).toEqual(['10ALA']);
    expect((contourFigure({ ...surface, peaks }, 'model', colors, false).data[1] as any).x).toEqual([8.5]);
  });
});

it('gives residual contours their own scale', () => {
  const trace = (panel: 'model' | 'residuals') => contourFigure(surface, panel, colors, false).data[0] as any;
  expect([trace('residuals').zmin, trace('residuals').zmax]).toEqual([-10, 10]);
  expect([trace('model').zmin, trace('model').zmax]).toEqual([20, 100]);
});

describe('profileFigure', () => {
  const [peak] = peaksFromRows([
    { assignment: 'A', clustid: 1, plane: 0, height: 10 },
    { assignment: 'A', clustid: 1, plane: 1, height: 4 },
    { assignment: 'A', clustid: 1, plane: 2, height: 5 },
  ]);
  const planes: FittedPlanes = {
    n_planes: 3,
    axis: { name: 'Offset', unit: 'ppm', values: [null, 120, 110] },
    residuals: { 1: [{ at_top: [3, -1, 2], largest: null, q: null, q_noise: null }] },
    noise_sigma: 1,
    message: null,
  };

  it('sorts by plane value and draws the reference as a level', () => {
    const { data, layout } = profileFigure(peak, 1, planes, colors);
    expect(data[0]).toMatchObject({ x: [110, 120], y: [5, 4], customdata: [2, 1] });
    expect(data[1].y).toEqual([2, -1]);
    expect(layout.shapes[0]).toMatchObject({ y0: 10, y1: 10 });
  });

  it('uses plane numbers without a list', () => {
    const { data } = profileFigure(peak, 1, null, colors);
    expect(data).toHaveLength(1);
    expect(data[0].x).toEqual([0, 1, 2]);
  });
});
