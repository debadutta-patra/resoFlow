import React from 'react';
import type { ResidueResult } from '../../lib/chemexResults';
import { sortSpinKeys } from '../../lib/parameterConfig';
import Plot, { PLOT_COLORS } from '../Plot';
import { sectionCls } from '../chemex/styles';

interface CestDiagnosticPlotsProps {
  labelOf: (residue: string) => string;
  residues: Record<string, ResidueResult>;
}

/** Fit quality, shifts and shift differences over the sequence. */
export const CestDiagnosticPlots: React.FC<CestDiagnosticPlotsProps> = ({ labelOf, residues }) => {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-6">
      {/* Panel 1: Reduced χ² vs Residue */}
      <div className={sectionCls}>
        <h4 className="text-[10px] font-black text-slate-900 dark:text-slate-200 uppercase tracking-widest mb-4 flex items-center gap-2">
          <span className="w-1.5 h-4 bg-blue-500 rounded-full" /> Reduced χ² vs Residue
        </h4>
        <Plot
          data={[{
            x: sortSpinKeys(Object.keys(residues)).map(res => labelOf(res)),
            y: sortSpinKeys(Object.keys(residues)).map(res => residues[res]?.chi2_red ?? residues[res]?.parameters?.chi2_red),
            type: 'scatter',
            mode: 'markers',
            marker: { size: 9, color: PLOT_COLORS.primary, opacity: 0.8, line: { width: 1.2, color: '#fff' } },
            name: 'Reduced χ²'
          }]}
          layout={{
            xaxis: { title: 'Residue', tickangle: -45 },
            yaxis: { title: 'Reduced χ²', rangemode: 'tozero' },
            margin: { l: 55, r: 25, t: 15, b: 70 },
            height: 320,
            paper_bgcolor: 'transparent',
            plot_bgcolor: 'transparent',
            shapes: [
              { type: 'line', x0: 0, x1: 1, xref: 'paper', y0: 1.0, y1: 1.0, line: { color: '#94a3b8', width: 1.2, dash: 'dash' } }
            ]
          }}
          style={{ width: '100%' }}
          config={{ responsive: true, displayModeBar: false }}
        />
      </div>

      {/* Panel 2: R₂ Values vs Residue */}
      <div className={sectionCls}>
        <h4 className="text-[10px] font-black text-slate-900 dark:text-slate-200 uppercase tracking-widest mb-4 flex items-center gap-2">
          <span className="w-1.5 h-4 bg-emerald-500 rounded-full" /> R₂ (s⁻¹) vs Residue
        </h4>
        <Plot
          data={[
            {
              x: sortSpinKeys(Object.keys(residues)).map(res => labelOf(res)),
              y: sortSpinKeys(Object.keys(residues)).map(res => residues[res]?.r2_a?.value ?? residues[res]?.parameters?.r2_a),
              error_y: {
                type: 'data',
                array: sortSpinKeys(Object.keys(residues)).map(res => residues[res]?.r2_a?.stderr ?? 0),
                visible: true,
                color: PLOT_COLORS.primary,
              },
              type: 'scatter',
              mode: 'markers',
              marker: { size: 9, color: PLOT_COLORS.primary, opacity: 0.85, line: { width: 1, color: '#fff' } },
              name: 'R2A (Ground)'
            },
            {
              x: sortSpinKeys(Object.keys(residues)).map(res => labelOf(res)),
              y: sortSpinKeys(Object.keys(residues)).map(res => residues[res]?.r2_b?.value ?? residues[res]?.parameters?.r2_b),
              error_y: {
                type: 'data',
                array: sortSpinKeys(Object.keys(residues)).map(res => residues[res]?.r2_b?.stderr ?? 0),
                visible: true,
                color: '#ef4444',
              },
              type: 'scatter',
              mode: 'markers',
              marker: { size: 9, color: '#ef4444', opacity: 0.85, symbol: 'diamond-open', line: { width: 1.5, color: '#ef4444' } },
              name: 'R2B (Excited)'
            }
          ]}
          layout={{
            xaxis: { title: 'Residue', tickangle: -45 },
            yaxis: { title: 'R₂ (s⁻¹)', rangemode: 'tozero' },
            margin: { l: 55, r: 25, t: 15, b: 70 },
            height: 320,
            paper_bgcolor: 'transparent',
            plot_bgcolor: 'transparent',
            legend: { orientation: 'h', y: -0.35, x: 0.5, xanchor: 'center' }
          }}
          style={{ width: '100%' }}
          config={{ responsive: true, displayModeBar: false }}
        />
      </div>

      {/* Panel 3: Δω vs Residue (§1.2) */}
      <div className={sectionCls}>
        <h4 className="text-[10px] font-black text-slate-900 dark:text-slate-200 uppercase tracking-widest mb-4 flex items-center gap-2">
          <span className="w-1.5 h-4 bg-purple-500 rounded-full" /> Δω (ppm) vs Residue
        </h4>
        <Plot
          data={[{
            x: sortSpinKeys(Object.keys(residues)).map(res => labelOf(res)),
            y: sortSpinKeys(Object.keys(residues)).map(res => {
              const rObj = residues[res];
              const p = rObj?.parameters || {};
              return rObj?.dw_ab?.value ?? (p?.dw_ab as any)?.value ?? p?.dw_ab ?? (p?.DW_AB as any)?.value ?? p?.DW_AB ?? 0;
            }),
            error_y: {
              type: 'data',
              array: sortSpinKeys(Object.keys(residues)).map(res => {
                const rObj = residues[res];
                const p = rObj?.parameters || {};
                return rObj?.dw_ab?.stderr ?? (p?.dw_ab as any)?.stderr ?? (p?.DW_AB as any)?.stderr ?? 0;
              }),
              visible: true,
              color: '#9333ea',
            },
            type: 'scatter',
            mode: 'markers',
            marker: {
              size: 9,
              color: '#9333ea',
              opacity: 0.85,
              line: { width: 1.2, color: '#fff' }
            },
            name: 'Δω (Signed)'
          }]}
          layout={{
            xaxis: { title: 'Residue', tickangle: -45 },
            yaxis: { title: 'Δω (ppm)', zeroline: true, zerolinecolor: '#94a3b8' },
            margin: { l: 55, r: 25, t: 15, b: 70 },
            height: 320,
            paper_bgcolor: 'transparent',
            plot_bgcolor: 'transparent',
            shapes: [
              { type: 'line', x0: 0, x1: 1, xref: 'paper', y0: 0, y1: 0, line: { color: '#94a3b8', width: 1.2, dash: 'dash' } }
            ]
          }}
          style={{ width: '100%' }}
          config={{ responsive: true, displayModeBar: false }}
        />
      </div>
    </div>
  );
};
