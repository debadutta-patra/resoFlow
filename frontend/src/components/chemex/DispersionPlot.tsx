import React from 'react';
import { cpmgFitted, cpmgMeasured, cpmgResiduals, type ExchangeExperiment, experimentLabel } from '../../lib/exchangeResults';
import { fieldColorAt } from '../../lib/fieldColors';
import Plot from '../Plot';
import { profileTraces } from './profileTraces';
import { ResidualPlot } from '../analysis/ResidualPlot';

interface DispersionPlotProps {
  experiments: ExchangeExperiment[];
  fieldColors: Record<string, string>;
  /** Narrower margins, for a plot that shares its row with another one. */
  compact?: boolean;
}

/** CPMG dispersion of a residue at every field with its fit, and the residuals below on the same axis. */
export const DispersionPlot: React.FC<DispersionPlotProps> = ({ experiments, fieldColors, compact = false }) => {
  const margin = compact ? { l: 48, r: 8 } : { l: 60, r: 20 };
  const series = experiments.map((exp, i) => {
    const label = experimentLabel(exp, i);
    return { label, color: fieldColors[label] ?? fieldColorAt(i), measured: cpmgMeasured(exp), fitted: cpmgFitted(exp), points: cpmgResiduals(exp) };
  });
  const highest = Math.max(0, ...series.flatMap(s => [...s.measured.x, ...s.fitted.x]).filter(Number.isFinite));
  const xRange: [number, number] | undefined = highest > 0 ? [0, highest * 1.04] : undefined;

  return (
    <div>
      <div className="w-full" style={{ height: '372px' }}>
        <Plot
          className="w-full h-full"
          data={series.flatMap(s => profileTraces(s, 'ν_CPMG: %{x:.1f} Hz<br>R₂,eff: %{y:.2f} s⁻¹'))}
          layout={{
            xaxis: { ...(xRange && { range: xRange }) },
            yaxis: { title: 'R₂,eff (s⁻¹)', autorange: true },
            margin: { ...margin, t: 38, b: 46 },
            legend: { orientation: 'h', x: 0.5, xanchor: 'center', y: -0.09 },
          }}
          config={{ responsive: true, displayModeBar: 'hover', displaylogo: false, showTips: false }}
        />
      </div>
      <ResidualPlot series={series} xTitle="ν_CPMG (Hz)" xRange={xRange} xHover="ν_CPMG: %{x:.1f} Hz" margin={margin} />
    </div>
  );
};
