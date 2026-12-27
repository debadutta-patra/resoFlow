import React from 'react';
import type { ResultsView } from '../../hooks/useResultsView';
import type { ResidueResult } from '../../lib/chemexResults';
import { cpmgFitted, cpmgLabel, cpmgMeasured, isCpmgExperiment } from '../../lib/exchangeResults';
import Plot, { PLOT_COLORS } from '../Plot';

interface ExchangeThumbnailsProps {
  onSelectResidue: (residue: string) => void;
  fieldColors: Record<string, string>;
  view: ResultsView;
  labelOf: (residue: string) => string;
  residues: Record<string, ResidueResult>;
  resKeys: string[];
}

/** Small CEST and CPMG curves of all residues; a click opens one. */
export const ExchangeThumbnails: React.FC<ExchangeThumbnailsProps> = ({
  onSelectResidue, fieldColors, view, labelOf, residues, resKeys,
}) => {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
        <h4 className="text-xs font-bold text-slate-900 dark:text-slate-200 uppercase tracking-wider">
          All Residues Thumbnail Grid ({resKeys.length} items)
        </h4>
        <p className="text-[10px] text-slate-900 dark:text-slate-200">Click any thumbnail to promote to single view</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5 max-h-[640px] overflow-y-auto pr-1">
        {resKeys.map(res => {
          const rObj = residues[res];
          const rExps = rObj?.experiments || [];
          const p = rObj?.parameters || {};
          const dwVal = rObj?.dw_ab?.value ?? (p?.dw_ab as any)?.value ?? p?.dw_ab ?? (p?.DW_AB as any)?.value ?? p?.DW_AB;
          const rChi2Red = rObj?.chi2_red ?? (p?.chi2_red as any)?.value ?? p?.chi2_red;
          const rCest = rExps.filter((e: any) => !isCpmgExperiment(e));
          const rCpmg = rExps.filter((e: any) => isCpmgExperiment(e));

          return (
            <div
              key={res}
              onClick={() => {
                onSelectResidue(res);
                view.setViewMode('single');
              }}
              className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-blue-500 hover:shadow-md cursor-pointer transition-all bg-slate-50/50 dark:bg-slate-800/40 group"
            >
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-blue-600">
                  {labelOf(res)}
                </span>
                <div className="flex items-center gap-1">
                  {dwVal != null && (
                    <span className="text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                      Δω: {dwVal > 0 ? `+${dwVal.toFixed(2)}` : dwVal.toFixed(2)}
                    </span>
                  )}
                  {rChi2Red != null && (
                    <span className={`text-[9px] font-mono px-1.5 py-0.2 rounded ${rChi2Red > 2.0 ? 'bg-red-50 text-red-600 dark:text-red-500' : 'bg-emerald-50 text-emerald-800 dark:text-emerald-700'}`}>
                      χ²: {rChi2Red.toFixed(2)}
                    </span>
                  )}
                </div>
              </div>
              <div className="space-y-1.5 pointer-events-none">
                {rCest.length > 0 && (
                  <div className="w-full h-24">
                    <Plot
                      data={rCest.flatMap((exp: any) => {
                        const color = fieldColors[exp.b1_label || exp.exp_name] || PLOT_COLORS.primary;
                        const expPoints = exp.exp_points || { x: [], y: [] };
                        const calcPoints = exp.calc_points || exp.fit_curve || { x: [], y: [] };
                        return [
                          {
                            x: expPoints.x || [],
                            y: expPoints.y || [],
                            type: 'scatter',
                            mode: 'markers',
                            marker: { color, size: 3.5 },
                            showlegend: false,
                          },
                          {
                            x: calcPoints.x || [],
                            y: calcPoints.y || [],
                            type: 'scatter',
                            mode: 'lines',
                            line: { color, width: 1.5, shape: 'spline' },
                            showlegend: false,
                          }
                        ];
                      })}
                      layout={{
                        xaxis: { visible: false, autorange: 'reversed' },
                        yaxis: { visible: false },
                        margin: { l: 2, r: 2, t: 2, b: 2 },
                        paper_bgcolor: 'transparent',
                        plot_bgcolor: 'transparent',
                      }}
                      style={{ width: '100%', height: '100%' }}
                      config={{ responsive: true, displayModeBar: false }}
                    />
                  </div>
                )}
                {rCpmg.length > 0 && (
                  <div className="w-full h-24">
                    <Plot
                      data={rCpmg.flatMap((exp: any, expIdx: number) => {
                        const expLabel = cpmgLabel(exp, expIdx);
                        const color = fieldColors[expLabel] || PLOT_COLORS.primary;
                        const { x: expX, y: expY } = cpmgMeasured(exp);
                        const { x: fitX, y: fitY } = cpmgFitted(exp);

                        const sortedExp = expX.map((nu: number, i: number) => ({ nu, y: expY[i] ?? 0 })).sort((a: any, b: any) => a.nu - b.nu);
                        const sortedFit = Array.isArray(fitX) ? fitX.map((nu: number, i: number) => ({ nu, y: fitY[i] ?? 0 })).sort((a: any, b: any) => a.nu - b.nu) : [];

                        return [
                          {
                            x: sortedExp.map((p: any) => p.nu),
                            y: sortedExp.map((p: any) => p.y),
                            type: 'scatter',
                            mode: 'markers',
                            marker: { color, size: 3.5 },
                            showlegend: false,
                          },
                          ...(sortedFit.length > 0 ? [{
                            x: sortedFit.map((p: any) => p.nu),
                            y: sortedFit.map((p: any) => p.y),
                            type: 'scatter',
                            mode: 'lines',
                            line: { color, width: 1.5, shape: 'spline' },
                            showlegend: false,
                          }] : [])
                        ];
                      })}
                      layout={{
                        xaxis: { visible: false, autorange: true },
                        yaxis: { visible: false },
                        margin: { l: 2, r: 2, t: 2, b: 2 },
                        paper_bgcolor: 'transparent',
                        plot_bgcolor: 'transparent',
                      }}
                      style={{ width: '100%', height: '100%' }}
                      config={{ responsive: true, displayModeBar: false }}
                    />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
