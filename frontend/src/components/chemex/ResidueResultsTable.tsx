import React from 'react';
import { ArrowUpDown, RotateCcw, Search } from 'lucide-react';
import type { ResultsView } from '../../hooks/useResultsView';
import type { ResidueResult } from '../../lib/chemexResults';
import { formatUncertainty } from '../../lib/uncertaintyFormatter';

interface ResidueResultsTableProps {
  selectedResidue: string;
  onSelectResidue: (residue: string) => void;
  fieldColors: Record<string, string>;
  setFieldColors: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  view: ResultsView;
  labelOf: (residue: string) => string;
  /** The ones that match the search, in table order. */
  resKeys: string[];
  colorsTitle: string;
  /** Every residue of the step. */
  residues: Record<string, ResidueResult>;
}

/** Fitted shift difference, fit quality and R₂ of every residue, with search, sorting and the plot colours. */
export const ResidueResultsTable: React.FC<ResidueResultsTableProps> = ({
  selectedResidue, onSelectResidue, fieldColors, setFieldColors, view, labelOf, resKeys,
  colorsTitle, residues,
}) => {
  return (
    <div className="lg:col-span-4 border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 overflow-hidden flex flex-col shadow-sm">
      {/* Table Header & Search */}
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
        <div className="flex items-center justify-between">
          <h5 className="text-xs font-bold text-slate-900 dark:text-slate-200 flex items-center gap-1.5">
            <span>Residues</span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-slate-200">
              {resKeys.length} / {Object.keys(residues).length}
            </span>
          </h5>
        </div>
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-900 dark:text-slate-200" />
          <input
            type="text"
            value={view.searchQuery}
            onChange={(e) => view.setSearchQuery(e.target.value)}
            placeholder="Filter residues (e.g. 13N)..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-200 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>
      </div>

      {/* Residues Table */}
      <div className="overflow-y-auto max-h-[480px]">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-900 dark:text-slate-200 uppercase tracking-wider border-b border-slate-200 dark:border-slate-700 z-10">
            <tr>
              <th
                onClick={() => view.toggleSort('res')}
                className="px-3 py-2 cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 select-none"
              >
                <div className="flex items-center gap-1">
                  <span>Res</span>
                  {view.sortColumn === 'res' && <ArrowUpDown className="w-2.5 h-2.5" />}
                </div>
              </th>
              <th
                onClick={() => view.toggleSort('dw')}
                className="px-2 py-2 cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 select-none"
                title="Chemical shift difference (DW_AB in ppm) with uncertainty"
              >
                <div className="flex items-center gap-1">
                  <span>Δω (ppm)</span>
                  {view.sortColumn === 'dw' && <ArrowUpDown className="w-2.5 h-2.5" />}
                </div>
              </th>
              <th
                onClick={() => view.toggleSort('redchi')}
                className="px-2 py-2 cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 select-none"
                title="Reduced χ² fit quality"
              >
                <div className="flex items-center gap-1">
                  <span>Red. χ²</span>
                  {view.sortColumn === 'redchi' && <ArrowUpDown className="w-2.5 h-2.5" />}
                </div>
              </th>
              <th
                onClick={() => view.toggleSort('r2')}
                className="px-2 py-2 cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 select-none"
                title="Transverse relaxation rate R₂ (s⁻¹)"
              >
                <div className="flex items-center gap-1">
                  <span>R₂ (s⁻¹)</span>
                  {view.sortColumn === 'r2' && <ArrowUpDown className="w-2.5 h-2.5" />}
                </div>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
            {resKeys.map(res => {
              const isSelected = (selectedResidue || resKeys[0]) === res;
              const resObj = residues[res];
              const p = resObj?.parameters || {};

              const dwVal = resObj?.dw_ab?.value ?? (p?.dw_ab as any)?.value ?? p?.dw_ab ?? (p?.DW_AB as any)?.value ?? p?.DW_AB;
              const dwErr = resObj?.dw_ab?.stderr ?? (p?.dw_ab as any)?.stderr ?? (p?.DW_AB as any)?.stderr;
              const formattedDw = formatUncertainty(dwVal, dwErr, { unit: '', forceSign: true });

              const rChi2Red = resObj?.chi2_red ?? (p?.chi2_red as any)?.value ?? p?.chi2_red;
              const rChi2Raw = resObj?.chi2 ?? (p?.chi2 as any)?.value ?? p?.chi2;

              const r2Val = resObj?.r2_a?.value ?? (p?.r2_a as any)?.value ?? p?.r2_a ?? p?.r2_b;
              const r2Err = resObj?.r2_a?.stderr ?? (p?.r2_a as any)?.stderr;
              const formattedR2 = formatUncertainty(r2Val, r2Err, { unit: '' });

              let redChiBadgeCls = 'text-emerald-800 dark:text-emerald-500';
              if (rChi2Red != null && rChi2Red > 2.0) {
                redChiBadgeCls = 'text-red-600 dark:text-red-500 font-bold';
              } else if (rChi2Red != null && rChi2Red > 1.2) {
                redChiBadgeCls = 'text-amber-800 dark:text-amber-400';
              }

              return (
                <tr
                  key={res}
                  onClick={() => onSelectResidue(res)}
                  title={rChi2Raw != null ? `resoFlow-derived raw χ²*: ${rChi2Raw.toFixed(1)} (DOF = Ndata - Nvarys)` : undefined}
                  className={`cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-blue-50 dark:bg-indigo-900/50 text-slate-900 dark:text-white font-semibold border-l-2 border-l-blue-600 dark:border-l-indigo-400'
                      : 'hover:bg-blue-50/60 dark:hover:bg-slate-800/80 text-slate-900 dark:text-slate-200'
                  }`}
                >
                  <td className="px-3 py-2 font-sans font-semibold">
                    {labelOf(res)}
                  </td>
                  <td className="px-2 py-2">
                    {formattedDw.formatted}
                  </td>
                  <td className={`px-2 py-2 ${redChiBadgeCls}`}>
                    {rChi2Red != null ? rChi2Red.toFixed(2) : '—'}
                  </td>
                  <td className="px-2 py-2">
                    {formattedR2.formatted}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Footnote (§3.7) */}
      <div className="p-2.5 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 text-[10px] text-slate-900 dark:text-slate-200 italic">
        Δω from DW_AB; Reduced χ² and R₂ with covariance error bars. τ_B = 1/K_BA is resoFlow-derived.
      </div>

      {/* Colors Customization */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
        <h5 className="text-[10px] font-bold text-slate-900 dark:text-slate-200 uppercase tracking-widest mb-2 flex items-center justify-between">
          <span>{colorsTitle}</span>
          <RotateCcw className="w-3 h-3 cursor-pointer hover:rotate-180 transition-transform text-slate-900 dark:text-slate-200 hover:text-slate-600" onClick={() => setFieldColors({})} />
        </h5>
        <div className="flex flex-wrap gap-2">
          {Object.keys(fieldColors).map(label => (
            <div key={label} className="flex items-center gap-1.5 px-2 py-1 bg-white dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700 shadow-2xs">
              <input
                type="color"
                value={fieldColors[label]}
                onChange={(e) => setFieldColors({ ...fieldColors, [label]: e.target.value })}
                className="w-3.5 h-3.5 rounded cursor-pointer border-none bg-transparent p-0"
              />
              <span className="text-[9px] font-bold text-slate-900 dark:text-slate-200 font-mono">{label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
