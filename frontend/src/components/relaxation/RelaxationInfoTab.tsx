import React from 'react';
import { AlertCircle, CheckCircle, Trash2, X } from 'lucide-react';
import { useAnalysisIcons } from '../../hooks/useAnalysisIcons';
import type { RelaxationAnalysis, RelaxationSpectrum } from './types';

interface RelaxationInfoTabProps {
  availableSpectra: RelaxationSpectrum[];
  onDelete?: () => void;
  onClose?: () => void;
  currentAnalysis: RelaxationAnalysis;
  error: string;
  setError: React.Dispatch<React.SetStateAction<string>>;
  excludedPlanes: Record<number, number[]>;
  planeTimes: Record<number, number[]>;
  planeTimesError: string;
  handleToggleSpectrum: (spectrumId: number) => Promise<void>;
  isRelaxation: boolean;
  togglePlane: (spectrumId: number, planeIndex: number) => void;
  handleDelete: () => Promise<void>;
}

/** Which spectra are fitted, and which of their planes are left out. */
export const RelaxationInfoTab: React.FC<RelaxationInfoTabProps> = ({
  availableSpectra, onDelete, onClose, currentAnalysis, error, setError, excludedPlanes,
  planeTimes, planeTimesError, handleToggleSpectrum, isRelaxation, togglePlane, handleDelete,
}) => {
  const { nmrSpectraIcon } = useAnalysisIcons();
  return (
    <div className="space-y-10">
        <section>
            <div className="flex items-center justify-between mb-6">
                <div className="flex items-center space-x-2">
                    <img src={nmrSpectraIcon} className="w-7 h-7 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700" alt="" />
                    <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-widest">Spectra Selection</h4>
                </div>
                <div className="flex items-center space-x-3">
                    {onDelete && (
                        <button
                            onClick={handleDelete}
                            className="p-2 text-slate-900 dark:text-slate-200 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors border border-transparent hover:border-red-100 dark:hover:border-red-900/30"
                            title="Delete Analysis"
                        >
                            <Trash2 className="w-5 h-5" />
                        </button>
                    )}
                    {onClose && (
                        <button
                            onClick={onClose}
                            className="p-2 text-slate-900 dark:text-slate-200 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors"
                            title="Close Analysis"
                        >
                            <X className="w-6 h-6" />
                        </button>
                    )}
                </div>
            </div>
            {error && (
                <div className="mb-6 p-4 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-xl flex items-start justify-between text-red-700 dark:text-red-500 text-sm shadow-sm">
                    <div className="flex items-start space-x-3 flex-1">
                        <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-red-500" />
                        <div className="font-medium leading-relaxed">{error}</div>
                    </div>
                    <button
                        onClick={() => setError('')}
                        className="p-1 -mr-1 -mt-1 text-red-500 dark:text-red-500 hover:text-red-600 dark:hover:text-red-300 rounded-lg transition-colors"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {availableSpectra.map(s => {
                    const isSelected = currentAnalysis.spectra.some(sp => sp.id === s.id);
                    return (
                        <div
                            key={s.id}
                            onClick={() => handleToggleSpectrum(s.id)}
                            className={`flex items-center p-4 rounded-2xl border-2 transition-all cursor-pointer ${isSelected ? 'border-blue-500 bg-blue-50/50 dark:bg-indigo-900/10' : 'border-slate-100 dark:border-slate-800 hover:border-slate-200 dark:hover:border-slate-700'}`}
                        >
                            <div className={`p-1.5 rounded-xl mr-4 ${isSelected ? 'bg-blue-100 text-blue-700 dark:text-blue-500' : 'bg-slate-100 dark:bg-slate-900 text-slate-900 dark:text-slate-200'}`}>
                                <img src={nmrSpectraIcon} className="w-10 h-10 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700" alt="" />
                            </div>
                            <div className="flex-1">
                                <p className="text-sm font-bold dark:text-white">{s.name}</p>
                                <div className="flex items-center space-x-2 flex-wrap gap-y-1 mt-0.5">
                                    <p className="text-[10px] text-blue-500/70 font-black uppercase tracking-tighter">{s.experiment_type || 'Unknown Type'}</p>
                                    {s.is_fitted ? (
                                        <span className="text-[9px] bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-700 px-1 rounded uppercase font-bold">Fitted</span>
                                    ) : (
                                        <span className="text-[9px] bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-700 px-1 rounded uppercase font-bold">Not Fitted</span>
                                    )}
                                    {['T1', 'R1'].includes((s.experiment_type || '').toUpperCase()) && (
                                        s.vdlist_path ? (
                                            <span className="text-[9px] bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-500 px-1 rounded uppercase font-bold">VD List</span>
                                        ) : (
                                            <span className="text-[9px] bg-rose-100 dark:bg-rose-900/40 text-rose-600 px-1 rounded uppercase font-bold">No VD List</span>
                                        )
                                    )}
                                    {['T2', 'R2'].includes((s.experiment_type || '').toUpperCase()) && (
                                        (s.vclist_path || s.vdlist_path) ? (
                                            <span className="text-[9px] bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-500 px-1 rounded uppercase font-bold">
                                                {s.vclist_path ? (s.delay && Number(s.delay) > 0 ? `VC List (d=${s.delay}s)` : 'VC List (No delay!)') : 'VD List'}
                                            </span>
                                        ) : (
                                            <span className="text-[9px] bg-rose-100 dark:bg-rose-900/40 text-rose-600 px-1 rounded uppercase font-bold">No VC/VD List</span>
                                        )
                                    )}
                                </div>
                            </div>
                            <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${isSelected ? 'bg-blue-600 border-blue-600' : 'border-slate-200'}`}>
                                {isSelected && <CheckCircle className="w-4 h-4 text-white" />}
                            </div>
                        </div>
                    );
                })}
            </div>
        </section>

        {isRelaxation && (
            <section>
                <div className="flex items-center space-x-2 mb-2">
                    <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-widest">Planes Excluded From Fitting</h4>
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-300 mb-4">
                    A plane is one delay point of a pseudo-3D spectrum. Exclude a corrupted or empty plane and the decay is fitted from the rest; plane 0 stays a point unless you exclude it.
                </p>
                {currentAnalysis.spectra.map(s => {
                    const times = planeTimes[s.id] || [];
                    if (!times.length) return null;
                    const excluded = excludedPlanes[s.id] || [];
                    return (
                        <div key={s.id} className="mb-4 p-4 rounded-2xl border border-slate-100 dark:border-slate-800">
                            <div className="flex items-center justify-between mb-2">
                                <p className="text-sm font-bold dark:text-white">{s.name}</p>
                                <span className="text-[10px] font-bold uppercase text-slate-900 dark:text-slate-200">
                                    {excluded.length} of {times.length} excluded
                                </span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                                {times.map((delay, idx) => {
                                    const isExcluded = excluded.includes(idx);
                                    return (
                                        <button
                                            key={idx}
                                            onClick={() => togglePlane(s.id, idx)}
                                            title={isExcluded ? 'Include this plane in the fit' : 'Leave this plane out of the fit'}
                                            className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-colors ${
                                                isExcluded
                                                    ? 'bg-rose-100 border-rose-200 text-rose-700 line-through dark:bg-rose-900/30 dark:border-rose-800 dark:text-rose-400'
                                                    : 'bg-slate-50 border-slate-200 text-slate-900 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-200'
                                            }`}
                                        >
                                            {idx} · {Number(delay).toPrecision(3)}s
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    );
                })}
                {planeTimesError && (
                    <p className="text-xs text-rose-600 dark:text-rose-400 mb-2">
                        Could not read the delay list: {planeTimesError}
                    </p>
                )}
                {!planeTimesError && Object.values(planeTimes).every(v => v.length === 0) && (
                    <p className="text-xs italic text-slate-700 dark:text-slate-300">
                        No delay list found for the selected spectra, so there are no planes to filter.
                    </p>
                )}
            </section>
        )}

    </div>
  );
};
