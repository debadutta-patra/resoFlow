/** Plotly traces of measured points and their fitted curve, the same in every profile and thumbnail. */

import type { Trace } from '../../lib/chemexResults';
import { fieldLabel } from '../../lib/fieldColors';

interface Series {
  label: string;
  color: string;
  measured: Trace;
  fitted: Trace;
}

const byX = ({ x = [], y = [], y_err = [] }: Trace) => {
  const points = x.map((v, i) => ({ x: v, y: y[i] ?? null, err: y_err[i] ?? 0 })).sort((a, b) => a.x - b.x);
  return { x: points.map(p => p.x), y: points.map(p => p.y), err: points.map(p => p.err) };
};

/** Points with error bars, and the curve; the legend shows the points only. */
export function profileTraces({ label, color, measured, fitted }: Series, hover: string) {
  const points = byX(measured);
  const curve = byX(fitted);
  const name = fieldLabel(label);
  return [
    {
      x: points.x,
      y: points.y,
      error_y: { type: 'data', array: points.err, visible: true, color, thickness: 1.5, width: 3.5 },
      type: 'scatter',
      mode: 'markers',
      name,
      marker: { color, size: 7, line: { width: 1.2, color: '#ffffff' } },
      hovertemplate: `${hover}<extra>${name}</extra>`,
    },
    ...(curve.x.length
      ? [{ x: curve.x, y: curve.y, type: 'scatter', mode: 'lines', name: `${name} (Fit)`, line: { color, width: 2.2, shape: 'spline' }, showlegend: false, hoverinfo: 'skip' }]
      : []),
  ];
}

/** The same without names and error bars, for the small plots. */
export function thumbnailTraces({ color, measured, fitted }: Omit<Series, 'label'>) {
  const points = byX(measured);
  const curve = byX(fitted);
  return [
    { x: points.x, y: points.y, type: 'scatter', mode: 'markers', marker: { color, size: 4 }, showlegend: false },
    { x: curve.x, y: curve.y, type: 'scatter', mode: 'lines', line: { color, width: 1.5, shape: 'spline' }, showlegend: false },
  ];
}
