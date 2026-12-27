import React from 'react';
import { useTheme } from '../../context/ThemeContext';
import { nearestResiduals, offsetRange } from '../../lib/chemexResults';
import { type ExchangeExperiment, experimentLabel } from '../../lib/exchangeResults';
import { fieldColorAt, STATE_A_COLOR, STATE_B_COLOR } from '../../lib/fieldColors';
import { offsetTitle } from '../../lib/plotTitles';
import Plot from '../Plot';
import { profileTraces } from './profileTraces';
import { ResidualPlot } from '../analysis/ResidualPlot';

interface CestProfilePlotProps {
  experiments: ExchangeExperiment[];
  fieldColors: Record<string, string>;
  csA?: number | null;
  csB?: number | null;
  csC?: number | null;
  unitLabel?: string;
  /** Narrower margins, for a plot that shares its row with another one. */
  compact?: boolean;
}

const stateLine = (x: number, color: string, dash?: 'dash' | 'dot') => ({
  type: 'line' as const, x0: x, x1: x, y0: 0, y1: 1, yref: 'paper' as const, line: { color, width: 2, dash },
});

/** CEST profiles of a residue with their fit and the shifts of its states, and the residuals below on the same axis. */
export const CestProfilePlot: React.FC<CestProfilePlotProps> = ({ experiments, fieldColors, csA, csB, csC, unitLabel, compact = false }) => {
  const isDark = useTheme().theme === 'dark';
  const margin = compact ? { l: 48, r: 8 } : { l: 60, r: 20 };
  const series = experiments.map((exp, i) => {
    const label = experimentLabel(exp, i);
    return { label, color: fieldColors[label] ?? fieldColorAt(i), measured: exp.exp_points ?? {}, fitted: exp.calc_points ?? exp.fit_curve ?? {} };
  });
  const xRange = offsetRange(series.flatMap(s => [s.measured, s.fitted]));

  /** The labels point away from each other, so that close shifts stay readable. */
  const stateLabel = (name: string, x: number, other: number | null | undefined, text: string, border: string) => ({
    x,
    y: 1.02,
    yref: 'paper' as const,
    text: `${name}: ${x.toFixed(2)}`,
    showarrow: false,
    xanchor: (other == null ? 'center' : other > x ? 'left' : 'right') as 'center' | 'left' | 'right',
    yanchor: 'bottom' as const,
    font: { color: text, size: compact ? 9 : 10, weight: 'bold' as const },
    bgcolor: isDark ? 'rgba(24, 28, 40, 0.92)' : 'rgba(255, 255, 255, 0.92)',
    bordercolor: border,
    borderwidth: 1,
    borderpad: compact ? 2 : 3,
  });

  return (
    <div>
      <div className="w-full" style={{ height: '372px' }}>
        <Plot
          className="w-full h-full"
          data={series.flatMap(s => profileTraces(s, 'Offset: %{x:.2f} ppm<br>I / I₀: %{y:.3f}'))}
          layout={{
            xaxis: { ...(xRange ? { range: xRange } : { autorange: 'reversed' }) },
            yaxis: { title: 'I / I₀', autorange: true },
            margin: { ...margin, t: 38, b: 46 },
            legend: { orientation: 'h', x: 0.5, xanchor: 'center', y: -0.09 },
            shapes: [
              ...(csA != null ? [stateLine(csA, STATE_A_COLOR)] : []),
              ...(csB != null ? [stateLine(csB, STATE_B_COLOR, 'dash')] : []),
              ...(csC != null ? [stateLine(csC, '#10b981', 'dot')] : []),
            ],
            annotations: [
              ...(csA != null ? [stateLabel('CS_A', csA, csB, isDark ? '#93b4ff' : '#1d4ed8', isDark ? '#3b82f6' : '#2563eb')] : []),
              ...(csB != null ? [stateLabel('CS_B', csB, csA, isDark ? '#fca5a5' : '#b91c1c', isDark ? '#f87171' : '#dc2626')] : []),
            ],
          }}
          config={{ responsive: true, displayModeBar: 'hover', displaylogo: false, showTips: false }}
        />
      </div>
      <ResidualPlot
        series={series.map(s => ({ ...s, points: nearestResiduals(s.measured, s.fitted) }))}
        xTitle={offsetTitle(unitLabel)}
        xRange={xRange}
        xHover="Offset: %{x:.2f} ppm"
        margin={margin}
      />
    </div>
  );
};
