import React from 'react';
import { decayCurve, decayResiduals } from '../../lib/relaxationResults';
import { ResidualPlot } from '../analysis/ResidualPlot';
import Plot from '../Plot';
import type { PeakResult } from './types';

interface DecayPlotProps {
  peak: PeakResult;
  fitColor: string;
  observedColor: string;
}

const MARGIN = { l: 60, r: 20 };

/** Intensities of one residue over the delay with the fitted decay, and the residuals below on the same axis. */
export const DecayPlot: React.FC<DecayPlotProps> = ({ peak, fitColor, observedColor }) => {
  const curve = decayCurve(peak);
  const residuals = decayResiduals(peak);
  const last = Math.max(0, ...curve.x, ...peak.times.map(t => t * 1000));
  const xRange: [number, number] | undefined = last > 0 ? [0, last * 1.04] : undefined;
  const xTitle = 'Relaxation delay (ms)';
  return (
    <div>
      <div className="w-full" style={{ height: '260px' }}>
        <Plot
          className="w-full h-full"
          data={[
            ...(curve.low && curve.high
              ? [{
                  x: [...curve.x, ...[...curve.x].reverse()],
                  y: [...curve.high, ...[...curve.low].reverse()],
                  type: 'scatter', mode: 'lines', fill: 'toself', fillcolor: `${fitColor}33`,
                  line: { color: 'transparent' }, hoverinfo: 'skip',
                }]
              : []),
            { x: curve.x, y: curve.y, type: 'scatter', mode: 'lines', line: { color: fitColor, width: 2.2 }, hoverinfo: 'skip' },
            {
              x: peak.times.map(t => t * 1000),
              y: peak.intensities,
              error_y: { type: 'data', array: peak.intensities_err ?? [], visible: true, color: observedColor, thickness: 1.5, width: 3.5 },
              type: 'scatter',
              mode: 'markers',
              marker: { color: observedColor, size: 7, line: { width: 1.2, color: '#ffffff' } },
              hovertemplate: 'Delay: %{x:.1f} ms<br>Intensity: %{y:.4s}<extra></extra>',
            },
          ]}
          layout={{
            xaxis: { ...(residuals.length === 0 && { title: xTitle }), ...(xRange && { range: xRange }) },
            yaxis: { title: 'Peak intensity', rangemode: 'tozero' },
            margin: { ...MARGIN, t: 12, b: residuals.length === 0 ? 42 : 24 },
            showlegend: false,
          }}
          config={{ responsive: true, displayModeBar: 'hover', displaylogo: false, showTips: false }}
        />
      </div>
      {residuals.length > 0 && (
        <ResidualPlot
          series={[{ label: peak.assignment, color: observedColor, points: residuals }]}
          xTitle={xTitle}
          xRange={xRange}
          xHover="Delay: %{x:.1f} ms"
          margin={MARGIN}
        />
      )}
    </div>
  );
};
