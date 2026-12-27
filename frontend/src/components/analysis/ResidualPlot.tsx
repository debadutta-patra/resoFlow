import React from 'react';
import { residualRange } from '../../lib/chemexResults';
import { fieldLabel } from '../../lib/fieldColors';
import Plot from '../Plot';

export interface ResidualSeries {
  label: string;
  color: string;
  points: Array<{ x: number; residual: number }>;
}

interface ResidualPlotProps {
  series: ResidualSeries[];
  xTitle: string;
  /** Range of the profile above, so that both share one axis. */
  xRange?: [number, number];
  /** Name and unit of x in the tooltips. */
  xHover: string;
  margin: { l: number; r: number };
}

const LEVELS = [
  { y: 0, color: 'rgba(148, 163, 184, 0.9)', width: 1.2 },
  ...[1, -1].map(y => ({ y, color: 'rgba(148, 163, 184, 0.65)', width: 1, dash: 'dash' as const })),
  ...[2, -2].map(y => ({ y, color: 'rgba(148, 163, 184, 0.65)', width: 1, dash: 'dot' as const })),
];

/** Normalised residuals under a fitted profile. */
export const ResidualPlot: React.FC<ResidualPlotProps> = ({ series, xTitle, xRange, xHover, margin }) => (
  <div className="w-full pt-1 border-t border-slate-100 dark:border-slate-800" style={{ height: '160px' }}>
    <Plot
      className="w-full h-full"
      data={series.map(({ label, color, points }) => ({
        x: points.map(p => p.x),
        y: points.map(p => p.residual),
        type: 'scatter',
        mode: 'markers',
        name: `${fieldLabel(label)} Residuals`,
        marker: { color, size: 5, opacity: 0.8 },
        showlegend: false,
        hovertemplate: `${xHover}<br>Residual: %{y:.2f} σ<extra>${fieldLabel(label)}</extra>`,
      }))}
      layout={{
        xaxis: { title: xTitle, ...(xRange && { range: xRange }) },
        yaxis: { title: 'Residual (σ)', range: residualRange(series.flatMap(s => s.points)), zeroline: false },
        margin: { ...margin, t: 8, b: 40 },
        shapes: LEVELS.map(({ y, ...line }) => ({ type: 'line' as const, x0: 0, x1: 1, xref: 'paper' as const, y0: y, y1: y, line })),
      }}
      config={{ responsive: true, displayModeBar: false }}
    />
  </div>
);
