import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { sectionCls } from '../chemex/styles';
import type { RelaxationSpectrum } from './types';

interface SpectraTabProps {
  available: RelaxationSpectrum[];
  selected: RelaxationSpectrum[];
  onToggleSpectrum: (spectrumId: number) => void;
  /** Whether the planes of a spectrum are the points of a decay. */
  hasDelays: boolean;
  /** Delay of every plane in seconds, by spectrum id. */
  planeTimes: Record<number, number[]>;
  planeTimesError: string;
  excludedPlanes: Record<number, number[]>;
  onTogglePlane: (spectrumId: number, planeIndex: number) => void;
  onDelete?: () => void;
}

const TAG = {
  ok: 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-500',
  info: 'bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-500',
  warn: 'bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-400',
  bad: 'bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-500',
};

/** The delay list that belongs to the experiment, or what is missing. */
function delayTag(s: RelaxationSpectrum): { text: string; tone: keyof typeof TAG } | null {
  const type = (s.experiment_type || '').toUpperCase();
  if (['T1', 'R1'].includes(type)) return s.vdlist_path ? { text: 'VD List', tone: 'info' } : { text: 'No VD List', tone: 'bad' };
  if (!['T2', 'R2'].includes(type)) return null;
  if (s.vclist_path) return Number(s.delay) > 0 ? { text: `VC List (d=${s.delay}s)`, tone: 'info' } : { text: 'VC List (No delay!)', tone: 'bad' };
  return s.vdlist_path ? { text: 'VD List', tone: 'info' } : { text: 'No VC/VD List', tone: 'bad' };
}

const Tag = ({ text, tone }: { text: string; tone: keyof typeof TAG }) => (
  <span className={`px-1.5 rounded font-bold ${TAG[tone]}`}>{text}</span>
);

/** Which spectra are fitted, and which of their planes are left out. */
export const SpectraTab: React.FC<SpectraTabProps> = ({
  available, selected, onToggleSpectrum, hasDelays, planeTimes, planeTimesError, excludedPlanes,
  onTogglePlane, onDelete,
}) => {
  // The spectra in use come first, so a long list does not hide them. The order stays while boxes are ticked.
  const [usedAtFirst] = useState(() => new Set(selected.map(s => s.id)));
  const listed = [...available.filter(s => usedAtFirst.has(s.id)), ...available.filter(s => !usedAtFirst.has(s.id))];
  const withTimes = selected.filter(s => planeTimes[s.id]?.length);
  return (
    <div className="space-y-6">
      <div className={`grid grid-cols-1 gap-6 items-start ${hasDelays ? 'lg:grid-cols-2' : ''}`}>
        <div className={sectionCls}>
          <h4 className="text-sm font-bold text-slate-900 dark:text-slate-200 mb-3">Select Spectra</h4>
          <div className="space-y-2 max-h-[420px] overflow-y-auto">
            {listed.map(s => {
              const isSelected = selected.some(sp => sp.id === s.id);
              const delay = delayTag(s);
              return (
                <label key={s.id} className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all ${isSelected ? 'border-blue-400 bg-blue-50 dark:bg-blue-900/20' : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'}`}>
                  <input type="checkbox" checked={isSelected} onChange={() => onToggleSpectrum(s.id)} className="w-4 h-4 accent-blue-600 rounded" />
                  <div className="flex-1 min-w-0">
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-200 block truncate">{s.name}</span>
                    <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-900 dark:text-slate-200 mt-0.5">
                      <span>{s.experiment_type || 'Unknown type'}</span>
                      {s.b0 != null && <span>B0: {s.b0} MHz</span>}
                      {s.is_fitted ? <Tag text="Fitted" tone="ok" /> : <Tag text="Not fitted" tone="warn" />}
                      {delay && <Tag {...delay} />}
                    </div>
                  </div>
                </label>
              );
            })}
            {available.length === 0 && (
              <p className="text-xs text-slate-900 dark:text-slate-200">This project has no spectra yet. Add them on the project page.</p>
            )}
          </div>
        </div>

        {hasDelays && (
          <div className={sectionCls}>
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-200 mb-1">Planes Excluded From Fitting</h4>
            <p className="text-xs text-slate-700 dark:text-slate-300 mb-3">
              A plane is one delay point of a pseudo-3D spectrum. Click a corrupted or empty plane to leave it out and fit the decay from the rest.
            </p>
            {withTimes.map(s => {
              const excluded = excludedPlanes[s.id] || [];
              return (
                <div key={s.id} className="mb-3 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-200 truncate">{s.name}</span>
                    <span className="text-[10px] font-bold text-slate-900 dark:text-slate-200 whitespace-nowrap">
                      {excluded.length} of {planeTimes[s.id].length} excluded
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {planeTimes[s.id].map((delay, idx) => {
                      const isExcluded = excluded.includes(idx);
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => onTogglePlane(s.id, idx)}
                          aria-pressed={isExcluded}
                          title={isExcluded ? 'Include this plane in the fit' : 'Leave this plane out of the fit'}
                          className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-colors ${
                            isExcluded
                              ? 'bg-red-100 border-red-200 text-red-700 line-through dark:bg-red-900/30 dark:border-red-800 dark:text-red-500'
                              : 'bg-slate-50 border-slate-200 text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-200'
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
            {planeTimesError ? (
              <p className="text-xs text-red-700 dark:text-red-500">Could not read the delay list: {planeTimesError}</p>
            ) : withTimes.length === 0 && (
              <p className="text-xs italic text-slate-700 dark:text-slate-300">
                No delay list found for the selected spectra, so there are no planes to filter.
              </p>
            )}
          </div>
        )}
      </div>

      {onDelete && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onDelete}
            title="Delete Analysis"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg border border-red-200 dark:border-red-900/60 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete analysis
          </button>
        </div>
      )}
    </div>
  );
};
