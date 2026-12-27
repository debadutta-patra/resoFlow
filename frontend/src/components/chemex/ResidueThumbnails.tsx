import React from 'react';
import type { ResultsView } from '../../hooks/useResultsView';
import { type ResidueResult, residueValue } from '../../lib/chemexResults';
import { cpmgFitted, cpmgMeasured, type ExchangeExperiment, experimentLabel } from '../../lib/exchangeResults';
import { fieldColorAt } from '../../lib/fieldColors';
import Plot from '../Plot';
import { thumbnailTraces } from './profileTraces';

interface ResidueThumbnailsProps {
  onSelectResidue: (residue: string) => void;
  fieldColors: Record<string, string>;
  view: ResultsView;
  labelOf: (residue: string) => string;
  residues: Record<string, ResidueResult>;
  resKeys: string[];
  isCpmg: (exp: ExchangeExperiment) => boolean;
  /** False where only the size of Δω is known. */
  signedShift: boolean;
}

/** Small CEST and CPMG curves of all residues; a click opens one. */
export const ResidueThumbnails: React.FC<ResidueThumbnailsProps> = ({
  onSelectResidue, fieldColors, view, labelOf, residues, resKeys, isCpmg, signedShift,
}) => {
  const open = (residue: string) => {
    onSelectResidue(residue);
    view.setViewMode('single');
  };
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
          const residue = residues[res];
          const dw = residueValue(residue, 'dw_ab').value;
          const redchi = residueValue(residue, 'chi2_red').value;
          const series = (residue?.experiments ?? []).map((exp, i) => {
            const cpmg = isCpmg(exp);
            const label = experimentLabel(exp, i);
            return {
              cpmg,
              color: fieldColors[label] ?? fieldColorAt(i),
              measured: cpmg ? cpmgMeasured(exp) : exp.exp_points ?? {},
              fitted: cpmg ? cpmgFitted(exp) : exp.calc_points ?? exp.fit_curve ?? {},
            };
          });
          const panels = [series.filter(s => !s.cpmg), series.filter(s => s.cpmg)].filter(panel => panel.length > 0);

          return (
            <div
              key={res}
              role="button"
              tabIndex={0}
              onClick={() => open(res)}
              onKeyDown={e => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                open(res);
              }}
              className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-blue-500 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer transition-all bg-slate-50/50 dark:bg-slate-800/40 group"
            >
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-blue-600">{labelOf(res)}</span>
                <div className="flex items-center gap-1">
                  {dw != null && (
                    <span className="text-[9px] font-mono font-semibold px-1.5 rounded bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                      {signedShift ? `Δω: ${dw > 0 ? '+' : ''}${dw.toFixed(2)}` : `|Δω|: ${Math.abs(dw).toFixed(2)}`}
                    </span>
                  )}
                  {redchi != null && (
                    <span className={`text-[9px] font-mono px-1.5 rounded ${redchi > 2.0 ? 'bg-red-50 text-red-600 dark:text-red-500' : 'bg-emerald-50 text-emerald-800 dark:text-emerald-700'}`}>
                      χ²: {redchi.toFixed(2)}
                    </span>
                  )}
                </div>
              </div>
              <div className="space-y-1.5 pointer-events-none">
                {panels.map(panel => (
                  <div key={panel[0].cpmg ? 'cpmg' : 'cest'} className={`w-full ${panels.length > 1 ? 'h-24' : 'h-28'}`}>
                    <Plot
                      data={panel.flatMap(thumbnailTraces)}
                      layout={{
                        xaxis: { visible: false, autorange: panel[0].cpmg ? true : 'reversed' },
                        yaxis: { visible: false },
                        margin: { l: 4, r: 4, t: 4, b: 4 },
                      }}
                      config={{ responsive: true, displayModeBar: false }}
                    />
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
