import React from 'react';
import { Eye, EyeOff } from 'lucide-react';
import type { PeakResult, RatePlotErrorType, RelaxationAnalysis, RelaxationResults } from './types';

interface RateTableProps {
  currentAnalysis: RelaxationAnalysis;
  results: RelaxationResults;
  selectedPeak: PeakResult | null;
  setSelectedPeak: React.Dispatch<React.SetStateAction<PeakResult | null>>;
  ratePlotErrorType: RatePlotErrorType;
  excludedResidues: string[];
  handleToggleResidueExclusion: (assignment: string) => Promise<void>;
}

/** The rate of every residue; a click shows its decay, the eye leaves it out of plots and exports. */
export const RateTable: React.FC<RateTableProps> = ({
  currentAnalysis, results, selectedPeak, setSelectedPeak, ratePlotErrorType, excludedResidues,
  handleToggleResidueExclusion,
}) => {
  return (
    <section>
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800 overflow-hidden shadow-inner">
            <div className="max-h-[600px] overflow-y-auto custom-scrollbar">
                <table className="w-full text-left text-sm border-collapse">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 border-b border-slate-100 dark:border-slate-700 z-10">
                        <tr>
                            <th scope="col" className="px-6 py-4 font-black uppercase tracking-tighter text-[10px] text-slate-900 dark:text-slate-200 w-12 text-center"><span className="sr-only">Included</span></th>
                            <th scope="col" className="px-6 py-4 font-black uppercase tracking-tighter text-[10px] text-slate-900 dark:text-slate-200">Res #</th>
                            <th scope="col" className="px-6 py-4 font-black uppercase tracking-tighter text-[10px] text-slate-900 dark:text-slate-200">Assignment</th>
                            <th scope="col" className="px-6 py-4 font-black uppercase tracking-tighter text-[10px] text-slate-900 dark:text-slate-200">{currentAnalysis.analysis_type === 'hetNOE' ? 'Ratio' : 'Rate (s⁻¹)'}</th>
                            <th scope="col" className="px-6 py-4 font-black uppercase tracking-tighter text-[10px] text-slate-900 dark:text-slate-200 text-right">
                                Error {ratePlotErrorType === 'covariance' ? '(Cov)' : ratePlotErrorType === 'interval_95' ? '(95% CI)' : ratePlotErrorType === 'interval_68' ? '(68% CI)' : ratePlotErrorType === 'none' ? '' : '(SD)'}
                            </th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50 dark:divide-slate-800">
                        {[...results.peak_results].sort((a, b) => (a.res_num || 0) - (b.res_num || 0)).map((peak) => (
                            <tr
                                key={peak.assignment}
                                className={`cursor-pointer transition-all ${selectedPeak?.assignment === peak.assignment ? 'bg-emerald-50/50 dark:bg-emerald-900/10 border-l-4 border-emerald-500' : 'hover:bg-slate-50/50 dark:hover:bg-slate-800/40 border-l-4 border-transparent'} ${excludedResidues.includes(peak.assignment) ? 'opacity-40' : ''}`}
                            >
                                <td className="px-6 py-4" onClick={(e) => { e.stopPropagation(); handleToggleResidueExclusion(peak.assignment); }}>
                                    {excludedResidues.includes(peak.assignment) ?
                                        <EyeOff className="w-4 h-4 text-slate-900 dark:text-slate-200" /> :
                                        <Eye className="w-4 h-4 text-emerald-800 dark:text-emerald-700" />
                                    }
                                </td>
                                <td className="px-6 py-4 font-bold text-slate-900 dark:text-slate-200" onClick={() => setSelectedPeak(peak)}>{peak.res_num ?? '—'}</td>
                                <td className="px-6 py-4 font-bold text-slate-900 dark:text-slate-200" onClick={() => setSelectedPeak(peak)}>{peak.assignment}</td>
                                <td className="px-6 py-4 font-mono text-emerald-800 dark:text-emerald-500 font-bold" onClick={() => setSelectedPeak(peak)}>{peak.rate.toFixed(3)}</td>
                                <td className="px-6 py-4 font-mono text-slate-900 dark:text-slate-200 text-right text-xs" onClick={() => setSelectedPeak(peak)}>
                                    {ratePlotErrorType === 'covariance' ? (
                                        `±${(peak.rate_err_cov ?? peak.rate_err).toFixed(4)}`
                                    ) : ratePlotErrorType === 'interval_95' ? (
                                        peak.interval_95 && peak.interval_95.length === 2 ? (
                                            `[${peak.interval_95[0].toFixed(3)}, ${peak.interval_95[1].toFixed(3)}]`
                                        ) : (
                                            `±${(1.95996 * peak.rate_err).toFixed(4)}`
                                        )
                                    ) : ratePlotErrorType === 'interval_68' ? (
                                        peak.interval_68 && peak.interval_68.length === 2 ? (
                                            `[${peak.interval_68[0].toFixed(3)}, ${peak.interval_68[1].toFixed(3)}]`
                                        ) : (
                                            `±${peak.rate_err.toFixed(4)}`
                                        )
                                    ) : (
                                        `±${(peak.rate_err_resampled ?? peak.rate_err).toFixed(4)}`
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    </section>
  );
};
