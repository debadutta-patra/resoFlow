import React from 'react';
import { useTheme } from '../../context/ThemeContext';
import { cpmgFitted, cpmgLabel, cpmgMeasured, cpmgResiduals, type ExchangeExperiment } from '../../lib/exchangeResults';
import Plot, { PLOT_COLORS } from '../Plot';

interface DispersionCurvesProps {
  fieldColors: Record<string, string>;
  cpmgExps: ExchangeExperiment[];
}

/** CPMG dispersion of a residue with its fit, and the residuals below. */
export const DispersionCurves: React.FC<DispersionCurvesProps> = ({ fieldColors, cpmgExps }) => {
  const isDarkTheme = useTheme().theme === 'dark';
  return (
    <div className="space-y-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/20">
      <h5 className="text-xs font-bold text-slate-900 dark:text-slate-200 uppercase tracking-wider flex items-center gap-2">
        <span>CPMG Relaxation Dispersion (R₂,eff vs ν_CPMG)</span>
        <span className="text-[10px] text-slate-900 dark:text-slate-200 font-normal">({cpmgExps.length} experiments)</span>
      </h5>

      {/* Main CPMG Profile Plot */}
      <div className="w-full" style={{ height: '320px' }}>
        <Plot
          className="w-full h-full"
          useResizeHandler={true}
          style={{ width: '100%', height: '100%' }}
          data={cpmgExps.flatMap((exp: any, expIdx: number) => {
            const expLabel = cpmgLabel(exp, expIdx);
            const color = fieldColors[expLabel] || PLOT_COLORS.primary;

            const { x: expX, y: expY, y_err: expErr } = cpmgMeasured(exp);

            const points = expX
              .map((nu: number, i: number) => ({
                nu,
                r2eff: expY[i] ?? 0,
                err: expErr[i] ?? 0,
              }))
              .sort((a: any, b: any) => a.nu - b.nu);

            const traces: any[] = [
              {
                x: points.map((p: any) => p.nu),
                y: points.map((p: any) => p.r2eff),
                error_y: {
                  type: 'data',
                  array: points.map((p: any) => p.err),
                  visible: true,
                  color: color,
                  thickness: 1.5,
                  width: 3.5,
                },
                type: 'scatter',
                mode: 'markers',
                name: `${expLabel} (Obs)`,
                marker: {
                  color,
                  size: 7,
                  line: { width: 1.2, color: '#ffffff' },
                },
                hovertemplate: `ν_CPMG: %{x:.1f} Hz<br>R₂,eff: %{y:.2f} s⁻¹<extra>${expLabel}</extra>`,
              },
            ];

            const { x: fitX, y: fitY } = cpmgFitted(exp);
            if (Array.isArray(fitX) && fitX.length > 0) {
              const fitPoints = fitX
                .map((nu: number, i: number) => ({
                  nu,
                  r2eff: fitY[i] ?? 0,
                }))
                .sort((a: any, b: any) => a.nu - b.nu);

              traces.push({
                x: fitPoints.map((p: any) => p.nu),
                y: fitPoints.map((p: any) => p.r2eff),
                type: 'scatter',
                mode: 'lines',
                name: `${expLabel} (Fit)`,
                line: { color, width: 2.2, shape: 'spline' },
                showlegend: false,
                hoverinfo: 'skip',
              });
            }

            return traces;
          })}
          layout={{
            xaxis: {
              title: 'ν_CPMG (Hz)',
              autorange: true,
              gridcolor: isDarkTheme ? '#1e293b' : '#f1f5f9',
              zeroline: false,
            },
            yaxis: {
              title: 'R₂,eff (s⁻¹)',
              autorange: true,
              gridcolor: isDarkTheme ? '#1e293b' : '#f1f5f9',
              zeroline: false,
            },
            margin: { l: 60, r: 30, t: 25, b: 45 },
            legend: { orientation: 'h', x: 0.5, xanchor: 'center', y: -0.25 },
            paper_bgcolor: 'transparent',
            plot_bgcolor: 'transparent',
          }}
          config={{ responsive: true, displayModeBar: true, showTips: false }}
        />
      </div>

      {/* CPMG Residuals Strip Plot */}
      <div className="w-full pt-1 border-t border-slate-100 dark:border-slate-800" style={{ height: '140px' }}>
        <Plot
          className="w-full h-full"
          useResizeHandler={true}
          style={{ width: '100%', height: '100%' }}
          data={cpmgExps.map((exp: any, expIdx: number) => {
            const label = cpmgLabel(exp, expIdx);
            const residuals = cpmgResiduals(exp);
            const color = fieldColors[label] || PLOT_COLORS.primary;
            return {
              x: residuals.map(r => r.x),
              y: residuals.map(r => r.residual),
              type: 'scatter',
              mode: 'markers',
              name: `${label} Residuals`,
              marker: { color, size: 5, opacity: 0.8 },
              showlegend: false,
              hovertemplate: `ν_CPMG: %{x:.1f} Hz<br>Residual: %{y:.2f} σ<extra>${label}</extra>`,
            };
          })}
          layout={{
            xaxis: {
              title: 'ν_CPMG (Hz)',
              autorange: true,
              gridcolor: isDarkTheme ? '#1e293b' : '#f1f5f9',
            },
            yaxis: {
              title: 'Res. (σ)',
              autorange: true,
              range: [-3.5, 3.5],
              gridcolor: isDarkTheme ? '#1e293b' : '#f1f5f9',
              zeroline: true,
              zerolinecolor: '#94a3b8',
            },
            margin: { l: 60, r: 30, t: 10, b: 35 },
            paper_bgcolor: 'transparent',
            plot_bgcolor: 'transparent',
            shapes: [
              { type: 'line', x0: 0, x1: 1, xref: 'paper', y0: 1, y1: 1, line: { color: '#94a3b8', width: 1, dash: 'dot' } },
              { type: 'line', x0: 0, x1: 1, xref: 'paper', y0: -1, y1: -1, line: { color: '#94a3b8', width: 1, dash: 'dot' } },
              { type: 'line', x0: 0, x1: 1, xref: 'paper', y0: 2, y1: 2, line: { color: '#ef4444', width: 1, dash: 'dash' } },
              { type: 'line', x0: 0, x1: 1, xref: 'paper', y0: -2, y1: -2, line: { color: '#ef4444', width: 1, dash: 'dash' } },
            ],
          }}
          config={{ responsive: true, displayModeBar: false }}
        />
      </div>
    </div>
  );
};
