import { describe, expect, it } from 'vitest';
import { layoutTitles, offsetTitle, traceTitles } from './plotTitles';

describe('plot titles', () => {
  it('turns plain text into objects on every axis, and keeps objects', () => {
    const y = { title: { text: 'Rate', font: { size: 10 } } };
    const layout = { title: 'Fit', xaxis: { title: 'Residue', tickangle: -45 }, yaxis: y, yaxis2: { title: 'Resid.' }, margin: { l: 60 } };
    expect(layoutTitles(layout)).toEqual({
      title: { text: 'Fit' },
      xaxis: { title: { text: 'Residue' }, tickangle: -45 },
      yaxis: y,
      yaxis2: { title: { text: 'Resid.' } },
      margin: { l: 60 },
    });
    expect(layout.xaxis.title).toBe('Residue'); // the caller's layout is left alone
    expect(layoutTitles(undefined)).toEqual({});
  });

  it('names the nucleus of an offset axis', () => {
    expect(offsetTitle('ppm (¹³C)')).toBe('¹³C offset (ppm)');
    expect(offsetTitle('ppm')).toBe('¹⁵N offset (ppm)');
    expect(offsetTitle()).toBe('¹⁵N offset (ppm)');
  });

  it('does the same for colour bars, and returns other traces unchanged', () => {
    expect(traceTitles([{ type: 'heatmap', colorbar: { title: 'Density' } }, { type: 'scatter' }])).toEqual([
      { type: 'heatmap', colorbar: { title: { text: 'Density' } } },
      { type: 'scatter' },
    ]);
    const data = [{ type: 'scatter', x: [1] }];
    expect(traceTitles(data)).toBe(data);
  });
});
