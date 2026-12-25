/** Small pieces shared by the spectral density views. */

import React from 'react';
import { FlaskConical } from 'lucide-react';

/** Shown wherever numbers from an experimental analysis are rendered. */
export const ExperimentalBadge: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span
    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-400 text-[10px] font-black uppercase tracking-wider border border-amber-300 dark:border-amber-700 ${className}`}
  >
    <FlaskConical className="w-3 h-3" />
    Experimental
  </span>
);

export const Stat: React.FC<{ label: string; value: string; hint?: string }> = ({ label, value, hint }) => (
  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
    <p className="text-[10px] text-slate-900 dark:text-slate-200 font-bold uppercase tracking-widest leading-none">
      {label}
    </p>
    <p className="text-lg font-mono font-bold text-slate-900 dark:text-white mt-1.5">{value}</p>
    {hint && <p className="text-[10px] text-slate-900 dark:text-slate-200 mt-0.5">{hint}</p>}
  </div>
);

export const NoResiduesNotice: React.FC = () => (
  <div className="py-12 text-center text-sm text-slate-900 dark:text-slate-200">
    Every residue is excluded — nothing to plot. Re-include one from the table
    below.
  </div>
);
