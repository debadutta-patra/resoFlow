import React from 'react';
import { nearestResiduals } from '../../lib/chemexResults';
import type { ExchangeExperiment } from '../../lib/exchangeResults';
import type { NucleusInfo } from '../../lib/experimentPlugin';
import Plot, { PLOT_COLORS } from '../Plot';
import { offsetTitle } from '../../lib/plotTitles';

interface CestCurvesProps {
  fieldColors: Record<string, string>;
  nucleusInfo: NucleusInfo;
  csA: any;
  csB: any;
  cestExps: ExchangeExperiment[];
}

/** CEST profiles of a residue with their fit, and the residuals below. */
export const CestCurves: React.FC<CestCurvesProps> = ({ fieldColors, nucleusInfo, csA, csB, cestExps }) => {
  return (
    <div className="space-y-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/20">
      <h5 className="text-xs font-bold text-slate-900 dark:text-slate-200 uppercase tracking-wider flex items-center gap-2">
        <span>CEST Profiles (I/I₀ vs Offset)</span>
        <span className="text-[10px] text-slate-900 dark:text-slate-200 font-normal">({cestExps.length} experiments)</span>
      </h5>

      {/* Main CEST Plot */}
      <div className="w-full" style={{ height: '320px' }}>
        <Plot
          className="w-full h-full"
          useResizeHandler={true}
          style={{ width: '100%', height: '100%' }}
          data={cestExps.flatMap((exp: any) => {
            const color = fieldColors[exp.b1_label || exp.exp_name] || PLOT_COLORS.primary;
            const expPoints = exp.exp_points || { x: [], y: [], y_err: [] };
            const calcPoints = exp.calc_points || exp.fit_curve || { x: [], y: [] };
            const x = expPoints.x || [];
            const y = expPoints.y || [];
            const y_err = expPoints.y_err || [];

            return [
              {
                x,
                y,
                error_y: {
                  type: 'data',
                  array: y_err,
                  visible: true,
                  color: color,
                  thickness: 1.5,
                  width: 3.5,
                },
                type: 'scatter',
                mode: 'markers',
                name: exp.b1_label || exp.exp_name,
                marker: {
                  color,
                  size: 7,
                  line: { width: 1.2, color: '#ffffff' },
                },
              },
              {
                x: calcPoints.x || [],
                y: calcPoints.y || [],
                type: 'scatter',
                mode: 'lines',
                name: `${exp.b1_label || exp.exp_name} (Fit)`,
                line: { color, width: 2.2, shape: 'spline' },
                showlegend: false,
              }
            ];
          })}
          layout={{
            xaxis: { title: offsetTitle(nucleusInfo?.unitLabel), autorange: 'reversed' },
            yaxis: { title: 'I / I₀', autorange: true },
            margin: { l: 60, r: 30, t: 25, b: 45 },
            legend: { orientation: 'h', x: 0.5, xanchor: 'center', y: -0.25 },
            shapes: [
              ...(csA != null ? [{
                type: 'line' as const,
                x0: csA,
                x1: csA,
                y0: 0,
                y1: 1,
                yref: 'paper' as const,
                line: { color: '#2563eb', width: 2 }
              }] : []),
              ...(csB != null ? [{
                type: 'line' as const,
                x0: csB,
                x1: csB,
                y0: 0,
                y1: 1,
                yref: 'paper' as const,
                line: { color: '#dc2626', width: 2, dash: 'dash' as const }
              }] : []),
            ],
            annotations: [
              ...(csA != null ? [{
                x: csA,
                y: 1.02,
                yref: 'paper' as const,
                text: `CS_A: ${typeof csA === 'number' ? csA.toFixed(2) : csA}`,
                showarrow: false,
                font: { color: '#2563eb', size: 9, weight: 'bold' as const },
                yanchor: 'bottom' as const,
                bgcolor: 'rgba(255, 255, 255, 0.9)',
                bordercolor: '#2563eb',
                borderwidth: 1,
                borderpad: 2,
              }] : []),
              ...(csB != null ? [{
                x: csB,
                y: 1.02,
                yref: 'paper' as const,
                text: `CS_B: ${typeof csB === 'number' ? csB.toFixed(2) : csB}`,
                showarrow: false,
                font: { color: '#dc2626', size: 9, weight: 'bold' as const },
                yanchor: 'bottom' as const,
                bgcolor: 'rgba(255, 255, 255, 0.9)',
                bordercolor: '#dc2626',
                borderwidth: 1,
                borderpad: 2,
              }] : []),
            ]
          }}
          config={{ responsive: true, displayModeBar: true, showTips: false }}
        />
      </div>

      {/* CEST Residuals Strip Plot */}
      <div className="w-full pt-1 border-t border-slate-100 dark:border-slate-800" style={{ height: '140px' }}>
        <Plot
          className="w-full h-full"
          useResizeHandler={true}
          style={{ width: '100%', height: '100%' }}
          data={cestExps.map((exp: any) => {
            const label = exp.b1_label || exp.exp_name || 'CEST';
            const residuals = nearestResiduals(exp.exp_points || {}, exp.calc_points || exp.fit_curve || {});
            const color = fieldColors[label] || PLOT_COLORS.primary;
            return {
              x: residuals.map(r => r.x),
              y: residuals.map(r => r.residual),
              type: 'scatter',
              mode: 'markers',
              name: `${label} Residuals`,
              marker: { color, size: 5, opacity: 0.8 },
              showlegend: false,
              hovertemplate: `Offset: %{x:.2f} ppm<br>Residual: %{y:.2f} σ<extra>${label}</extra>`,
            };
          })}
          layout={{
            xaxis: { title: offsetTitle(nucleusInfo?.unitLabel), autorange: 'reversed' },
            yaxis: { title: 'Res. (σ)', autorange: true, range: [-3.5, 3.5], zeroline: true, zerolinecolor: '#94a3b8' },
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
