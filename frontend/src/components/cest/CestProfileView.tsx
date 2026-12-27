import React from 'react';
import { useTheme } from '../../context/ThemeContext';
import { nearestResiduals, type ResidueResult, residueShifts } from '../../lib/chemexResults';
import type { NucleusInfo } from '../../lib/experimentPlugin';
import type { ParameterConfig } from '../../lib/parameterConfig';
import Plot, { PLOT_COLORS } from '../Plot';
import type { CestPick, CestProfile } from './types';
import { offsetTitle } from '../../lib/plotTitles';

interface CestProfileViewProps {
  picks: Record<string, CestPick>;
  parameterConfig: ParameterConfig;
  selectedResidue: string;
  fieldColors: Record<string, string>;
  nucleusInfo: NucleusInfo;
  currentProfile: CestProfile;
  labelOf: (residue: string) => string;
  resKeys: string[];
  residues: Record<string, ResidueResult>;
}

/** Fitted profile and residuals of one residue. */
export const CestProfileView: React.FC<CestProfileViewProps> = ({
  picks, parameterConfig, selectedResidue, fieldColors, nucleusInfo, currentProfile, labelOf,
  resKeys, residues,
}) => {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const resToUse = selectedResidue || (resKeys.length > 0 ? resKeys[0] : '');
  const residue = residues[resToUse];
  const pick = picks[resToUse] || (currentProfile ? picks[currentProfile.residue] : null);
  const { csA, csB, csC, dw } = residueShifts(residue, pick, parameterConfig.residues?.[resToUse]?.cs_a?.value);
  const experiments = residue?.experiments || [];
  const residualsData = experiments.map(exp => ({
    label: exp.b1_label,
    points: nearestResiduals(exp.exp_points || {}, exp.calc_points || exp.fit_curve || {}),
  }));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h4 className="text-lg font-bold text-slate-900 dark:text-white leading-none mb-1">
            {labelOf(resToUse) || 'Select a Residue'}
          </h4>
          <p className="text-[10px] font-medium text-slate-900 dark:text-slate-200 italic">
            Ground state CS_A (solid blue), excited state CS_B (dashed red), and normalized I/I₀ profiles
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-mono flex-wrap">
          {csA != null && (
            <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-500 border border-blue-200 dark:border-blue-800 font-semibold flex items-center gap-1">
              <span className="w-2 h-0.5 bg-blue-600 inline-block" />
              CS_A: {typeof csA === 'number' ? csA.toFixed(2) : csA} ppm
            </span>
          )}
          {csB != null && (
            <span className="px-2 py-0.5 rounded bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-500 border border-red-200 dark:border-red-800 font-semibold flex items-center gap-1">
              <span className="w-2 h-0.5 border-t-2 border-dashed border-red-600 inline-block" />
              CS_B: {typeof csB === 'number' ? csB.toFixed(2) : csB} ppm
            </span>
          )}
          {dw != null && (
            <span className="px-2 py-0.5 rounded bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 font-semibold">
              Δω: {dw > 0 ? `+${dw.toFixed(2)}` : dw.toFixed(2)} ppm
            </span>
          )}
        </div>
      </div>

      {/* Main CEST Profile Plot */}
      <div className="w-full" style={{ height: '360px' }}>
        <Plot
          className="w-full h-full"
          useResizeHandler={true}
          style={{ width: '100%', height: '100%' }}
          data={experiments.flatMap((exp: any) => {
            const color = fieldColors[exp.b1_label] || PLOT_COLORS.primary;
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
                name: exp.b1_label,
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
                name: `${exp.b1_label} (Fit)`,
                line: { color, width: 2.2, shape: 'spline' },
                showlegend: false,
              }
            ];
          })}
          layout={{
            xaxis: { title: offsetTitle(nucleusInfo?.unitLabel), autorange: 'reversed' },
            yaxis: { title: 'I / I₀', autorange: true },
            margin: { l: 60, r: 30, t: 38, b: 45 },
            legend: { orientation: 'h', x: 0.5, xanchor: 'center', y: -0.2 },
            shapes: [
              ...(csA != null ? [{
                type: 'line' as const,
                x0: csA,
                x1: csA,
                y0: 0,
                y1: 1,
                yref: 'paper' as const,
                line: { color: '#3b82f6', width: 2 }
              }] : []),
              ...(csB != null ? [{
                type: 'line' as const,
                x0: csB,
                x1: csB,
                y0: 0,
                y1: 1,
                yref: 'paper' as const,
                line: { color: '#ef4444', width: 2, dash: 'dash' as const }
              }] : []),
              ...(csC != null ? [{
                type: 'line' as const,
                x0: csC,
                x1: csC,
                y0: 0,
                y1: 1,
                yref: 'paper' as const,
                line: { color: '#10b981', width: 2, dash: 'dot' as const }
              }] : []),
            ],
            annotations: [
              ...(csA != null ? [{
                x: csA,
                y: 1.04,
                yref: 'paper' as const,
                text: `CS_A: ${typeof csA === 'number' ? csA.toFixed(2) : csA}`,
                showarrow: false,
                font: { color: isDark ? '#93b4ff' : '#1d4ed8', size: 10, weight: 'bold' as const },
                yanchor: 'bottom' as const,
                bgcolor: isDark ? 'rgba(24, 28, 40, 0.92)' : 'rgba(255, 255, 255, 0.92)',
                bordercolor: isDark ? '#3b82f6' : '#2563eb',
                borderwidth: 1,
                borderpad: 3,
              }] : []),
              ...(csB != null ? [{
                x: csB,
                y: 1.04,
                yref: 'paper' as const,
                text: `CS_B: ${typeof csB === 'number' ? csB.toFixed(2) : csB}`,
                showarrow: false,
                font: { color: isDark ? '#fca5a5' : '#b91c1c', size: 10, weight: 'bold' as const },
                yanchor: 'bottom' as const,
                bgcolor: isDark ? 'rgba(24, 28, 40, 0.92)' : 'rgba(255, 255, 255, 0.92)',
                bordercolor: isDark ? '#f87171' : '#dc2626',
                borderwidth: 1,
                borderpad: 3,
              }] : []),
            ]
          }}
          config={{ responsive: true, displayModeBar: 'hover', displaylogo: false, showTips: false }}
        />
      </div>

      {/* Shared-x Residuals Strip Plot (§3.5) */}
      <div className="w-full pt-1 border-t border-slate-100 dark:border-slate-800" style={{ height: '150px' }}>
        <Plot
          className="w-full h-full"
          useResizeHandler={true}
          style={{ width: '100%', height: '100%' }}
          data={residualsData.map(({ label, points }) => {
            const color = fieldColors[label] || PLOT_COLORS.primary;
            return {
              x: points.map(p => p.x),
              y: points.map(p => p.residual),
              type: 'scatter',
              mode: 'markers',
              name: `${label} Residuals`,
              marker: { color, size: 5, opacity: 0.8 },
              showlegend: false,
            };
          })}
          layout={{
            xaxis: { title: offsetTitle(nucleusInfo?.unitLabel), autorange: 'reversed' },
            yaxis: { title: 'Residual (σ)', range: [-3.5, 3.5], zeroline: true, zerolinecolor: '#94a3b8' },
            margin: { l: 60, r: 30, t: 10, b: 40 },
            shapes: [
              { type: 'line', x0: 0, x1: 1, xref: 'paper', y0: 0, y1: 0, line: { color: '#94a3b8', width: 1.2 } },
              { type: 'line', x0: 0, x1: 1, xref: 'paper', y0: 1, y1: 1, line: { color: '#cbd5e1', width: 1, dash: 'dash' } },
              { type: 'line', x0: 0, x1: 1, xref: 'paper', y0: -1, y1: -1, line: { color: '#cbd5e1', width: 1, dash: 'dash' } },
              { type: 'line', x0: 0, x1: 1, xref: 'paper', y0: 2, y1: 2, line: { color: '#e2e8f0', width: 1, dash: 'dot' } },
              { type: 'line', x0: 0, x1: 1, xref: 'paper', y0: -2, y1: -2, line: { color: '#e2e8f0', width: 1, dash: 'dot' } },
            ]
          }}
          config={{ responsive: true, displayModeBar: false }}
        />
      </div>
    </div>
  );
};
